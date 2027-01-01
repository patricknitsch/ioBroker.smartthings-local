'use strict';

/*
 * CoAP over datagrams (RFC 7252) for the local OCF interface: message codec,
 * acknowledgements, retransmission, Block2 reassembly (RFC 7959) and OBSERVE
 * (RFC 7641). The datagrams are sent by the caller, so the same code serves
 * the DTLS connection and the unencrypted discovery (lib/ocfDtlsClient.js).
 *
 * What the appliances need:
 *  - one request at a time and not more than a few per second,
 *  - the same token for all blocks of one response,
 *  - large responses arrive separately, after an empty acknowledgement.
 */

const { randomBytes, randomInt } = require('node:crypto');
const cbor = require('cbor');
const {
	encodeOptionsAndPayload,
	parseOptionsAndPayload,
	getOption,
	pathToOptions,
	codeToString,
	RESPONSE_2_05,
	CF_CBOR,
} = require('./ocfTcpClient');

const TYPE_CON = 0;
const TYPE_NON = 1;
const TYPE_ACK = 2;
const TYPE_RST = 3;

const CODE_EMPTY = 0x00;
const CODE_GET = 0x01;
const CODE_POST = 0x02;

const OPT_ETAG = 4;
const OPT_OBSERVE = 6;
const OPT_CONTENT_FORMAT = 12;
const OPT_URI_QUERY = 15;
const OPT_ACCEPT = 17;
const OPT_BLOCK2 = 23;

/** Time between two requests (ms): some appliances drop requests that come faster. */
const PACE_MS = 200;

/** Time to wait for one response (ms). */
const RESPONSE_TIMEOUT_MS = 10000;

/** A read without any answer is sent again after this time (ms). */
const RETRANSMIT_MS = 4000;

const MAX_BLOCKS = 256;

/** RFC 7641 section 3.4: after this time the order of the notifications starts anew (ms). */
const OBSERVE_ORDER_MS = 128000;

/**
 * @typedef {object} UdpMessage
 * @property {number} type - CON, NON, ACK or RST.
 * @property {number} code - CoAP code byte.
 * @property {number} mid - Message id.
 * @property {Buffer} token - CoAP token.
 * @property {{ number: number, value: Buffer }[]} options - Parsed options.
 * @property {Buffer} payload - Raw payload bytes (may be empty).
 */

/** @typedef {{ code: number, data: unknown, payload: Buffer }} CoapResult */

/**
 * Encode a CoAP message for a datagram.
 *
 * @param {object} msg - Message parts.
 * @param {number} msg.type - CON, NON, ACK or RST.
 * @param {number} msg.code - CoAP code byte.
 * @param {number} msg.mid - Message id.
 * @param {Buffer} [msg.token] - Token (0-8 bytes).
 * @param {{ number: number, value: Buffer }[]} [msg.options] - Options.
 * @param {Buffer | null} [msg.payload] - Payload bytes or null.
 * @returns {Buffer} The datagram.
 */
function encodeUdp({ type, code, mid, token = Buffer.alloc(0), options = [], payload = null }) {
	const head = Buffer.from([0x40 | (type << 4) | token.length, code, mid >> 8, mid & 0xff]);
	return Buffer.concat([head, token, encodeOptionsAndPayload(options, payload)]);
}

/**
 * Parse one datagram.
 *
 * @param {Buffer} buf - The datagram.
 * @returns {UdpMessage | null} The message, null when it is not valid CoAP.
 */
function parseUdp(buf) {
	if (buf.length < 4 || buf[0] >> 6 !== 1) {
		return null;
	}
	const tkl = buf[0] & 0x0f;
	if (tkl > 8 || buf.length < 4 + tkl) {
		return null;
	}
	try {
		return {
			type: (buf[0] >> 4) & 3,
			code: buf[1],
			mid: buf.readUInt16BE(2),
			token: buf.subarray(4, 4 + tkl),
			...parseOptionsAndPayload(buf.subarray(4 + tkl)),
		};
	} catch {
		return null; // cut off in the middle of an option
	}
}

/**
 * Read an option with an unsigned integer value.
 *
 * @param {UdpMessage} msg - The message.
 * @param {number} number - Option number.
 * @returns {number | undefined} The value, undefined without (a valid) option.
 */
function uintOption(msg, number) {
	const option = getOption(msg.options, number);
	if (!option || option.value.length > 4) {
		return undefined;
	}
	return option.value.length ? option.value.readUIntBE(0, option.value.length) : 0;
}

/**
 * Encode an unsigned integer in as few bytes as possible (RFC 7252 section 3.2).
 *
 * @param {number} value - The value (up to 24 bits).
 * @returns {Buffer} The option value.
 */
function encodeUint(value) {
	const bytes = Buffer.from([value >> 16, (value >> 8) & 0xff, value & 0xff]);
	return bytes.subarray(value > 0xffff ? 0 : value > 0xff ? 1 : value ? 2 : 3);
}

/**
 * Decode a CBOR payload.
 *
 * @param {Buffer} payload - The payload.
 * @returns {unknown} The representation, null when there is none.
 */
function decode(payload) {
	try {
		return payload.length ? cbor.decodeFirstSync(payload) : null;
	} catch {
		return null;
	}
}

/** One CoAP peer: requests, responses and notifications over datagrams. */
class CoapUdpSession {
	/**
	 * @param {object} opts - Options.
	 * @param {(datagram: Buffer) => void} opts.send - Sends one datagram to the peer.
	 * @param {(path: string, data: unknown, code: number) => void} [opts.onNotify] - Called for every notification.
	 * @param {(cb: () => void, ms: number) => any} [opts.setTimeout] - Timer factory.
	 * @param {(handle: any) => void} [opts.clearTimeout] - Matching clear function.
	 * @param {number} [opts.paceMs] - Time between two requests.
	 */
	constructor(opts) {
		this._send = opts.send;
		this._onNotify = opts.onNotify || (() => {});
		this._setTimeout = opts.setTimeout || globalThis.setTimeout;
		this._clearTimeout = opts.clearTimeout || globalThis.clearTimeout;
		this._paceMs = opts.paceMs ?? PACE_MS;
		this._mid = randomInt(0x10000);
		this._lastRequest = 0;
		/** @type {Promise<unknown>} end of the queue: one request at a time */
		this._queue = Promise.resolve();
		/** @type {{ mid: number, token: string, onMessage: (msg: UdpMessage) => void, fail: (error: Error) => void } | null} */
		this._active = null;
		/** @type {(() => void) | null} */
		this._wake = null;
		/** @type {Map<string, { path: string, mid: number, seq?: number, at: number }>} observations by token */
		this._observers = new Map();
		/** Time of the last message of the peer */
		this.lastReceived = 0;
		this.stopped = false;
	}

	/** Stop: open requests fail, nothing is sent any more. */
	stop() {
		this.stopped = true;
		this._observers.clear();
		this._wake?.();
		this._active?.fail(new Error('connection closed'));
	}

	/**
	 * Process one received datagram.
	 *
	 * @param {Buffer} datagram - The datagram.
	 */
	receive(datagram) {
		const msg = this.stopped ? null : parseUdp(datagram);
		if (!msg) {
			return;
		}
		this.lastReceived = Date.now();
		const active = this._active;
		if (msg.type === TYPE_RST) {
			if (active && msg.mid === active.mid) {
				active.fail(new Error('request rejected (reset)'));
			}
			return;
		}
		if (msg.type === TYPE_CON) {
			this._send(encodeUdp({ type: TYPE_ACK, code: CODE_EMPTY, mid: msg.mid }));
		}
		const token = msg.token.toString('hex');
		const isAckOfActive = msg.type === TYPE_ACK && active?.mid === msg.mid;
		if (msg.code === CODE_EMPTY) {
			if (isAckOfActive) {
				active.onMessage(msg);
			}
			return;
		}
		if (active && active.token === token && (msg.type !== TYPE_ACK || isAckOfActive)) {
			active.onMessage(msg);
			return;
		}
		if (this._observers.has(token)) {
			this._onNotification(token, msg);
		}
	}

	/**
	 * Process a notification of an observed resource.
	 *
	 * @param {string} token - Token of the observation.
	 * @param {UdpMessage} msg - The message.
	 */
	_onNotification(token, msg) {
		const observer = this._observers.get(token);
		if (!observer || observer.mid === msg.mid) {
			return; // sent again by the appliance
		}
		if (msg.code !== RESPONSE_2_05) {
			this._observers.delete(token); // RFC 7641 section 3.2: the observation has ended
			return;
		}
		const seq = uintOption(msg, OPT_OBSERVE);
		const now = Date.now();
		if (seq !== undefined && observer.seq !== undefined && now - observer.at < OBSERVE_ORDER_MS) {
			const ahead = (seq - observer.seq) & 0xffffff;
			if (ahead === 0 || ahead >= 0x800000) {
				return; // overtaken by a newer notification
			}
		}
		observer.mid = msg.mid;
		observer.seq = seq;
		observer.at = now;
		this._deliver(observer.path, msg);
	}

	/**
	 * Hand over a notification. It holds only the first block of a large
	 * representation; such a resource is read again as a whole.
	 *
	 * @param {string} path - Resource path.
	 * @param {UdpMessage} msg - The message.
	 */
	_deliver(path, msg) {
		if (!((uintOption(msg, OPT_BLOCK2) || 0) & 8)) {
			this._onNotify(path, decode(msg.payload), msg.code);
			return;
		}
		this.get(path).then(
			r => !this.stopped && this._onNotify(path, r.data, r.code),
			() => {}, // the next notification or the liveness check of the connection follows
		);
	}

	/**
	 * Run a job after all earlier ones.
	 *
	 * @template T
	 * @param {() => Promise<T>} job - The job.
	 * @returns {Promise<T>} Result of the job.
	 */
	_enqueue(job) {
		const result = this._queue.then(job);
		this._queue = result.catch(() => {});
		return result;
	}

	/**
	 * Send one request and wait for its response.
	 *
	 * @param {object} req - The request.
	 * @param {number} req.code - CoAP method code.
	 * @param {string} req.path - Resource path (for messages).
	 * @param {Buffer} req.token - Token.
	 * @param {{ number: number, value: Buffer }[]} req.options - Options.
	 * @param {Buffer | null} [req.payload] - Payload.
	 * @param {number} [req.timeoutMs] - Response timeout.
	 * @param {(msg: UdpMessage) => boolean} [req.accept] - Whether this is the expected response.
	 * @returns {Promise<UdpMessage>} The response.
	 */
	async _exchange(req) {
		const wait = this._lastRequest + this._paceMs - Date.now();
		if (wait > 0 && !this.stopped) {
			await new Promise(resolve => {
				const timer = this._setTimeout(() => resolve(undefined), wait);
				this._wake = () => {
					this._clearTimeout(timer);
					resolve(undefined);
				};
			});
			this._wake = null;
		}
		if (this.stopped) {
			throw new Error('not connected');
		}
		const mid = this._mid;
		this._mid = (this._mid + 1) & 0xffff;
		const datagram = encodeUdp({ ...req, type: TYPE_CON, mid });
		const timeoutMs = req.timeoutMs || RESPONSE_TIMEOUT_MS;

		return new Promise((resolve, reject) => {
			/** @type {any} */
			let repeat;
			const done = () => {
				this._clearTimeout(timer);
				this._clearTimeout(repeat);
				this._active = null;
			};
			const fail = (/** @type {Error} */ error) => {
				done();
				reject(error);
			};
			const timer = this._setTimeout(
				() => fail(new Error(`timeout on ${codeToString(req.code)} /${req.path}`)),
				timeoutMs,
			);
			const send = () => {
				this._lastRequest = Date.now();
				this._send(datagram);
				// A lost write is not sent again: the appliance could run it twice.
				if (req.code === CODE_GET) {
					repeat = this._setTimeout(send, RETRANSMIT_MS);
				}
			};
			this._active = {
				mid,
				token: req.token.toString('hex'),
				fail,
				onMessage: msg => {
					if (msg.code === CODE_EMPTY) {
						this._clearTimeout(repeat); // received, the response follows separately
					} else if (!req.accept || req.accept(msg)) {
						done();
						resolve(msg);
					}
				},
			};
			send();
		});
	}

	/**
	 * Read all blocks of a resource.
	 *
	 * @param {string} path - Resource path.
	 * @param {{ queries?: string[], timeoutMs?: number }} opt - Extra options of the request.
	 * @returns {Promise<CoapResult>} Result.
	 */
	async _readBlocks(path, opt) {
		const token = randomBytes(4);
		const base = [
			...pathToOptions(path),
			{ number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) },
			...(opt.queries || []).map(q => ({ number: OPT_URI_QUERY, value: Buffer.from(q, 'utf8') })),
		];
		/** @type {Buffer[]} */
		const parts = [];
		let etag;
		let size = 6; // 1024 bytes
		for (let num = 0; num < MAX_BLOCKS; num++) {
			const msg = await this._exchange({
				code: CODE_GET,
				path,
				token,
				options: num ? [...base, { number: OPT_BLOCK2, value: encodeUint((num << 4) | size) }] : base,
				timeoutMs: opt.timeoutMs,
				// an earlier block that was sent again is not the next one
				accept: m => m.code !== RESPONSE_2_05 || (uintOption(m, OPT_BLOCK2) || 0) >> 4 === num,
			});
			if (msg.code !== RESPONSE_2_05) {
				return { code: msg.code, data: decode(msg.payload), payload: msg.payload };
			}
			const tag = getOption(msg.options, OPT_ETAG)?.value.toString('hex');
			if (num && tag !== etag) {
				throw new Error(`/${path} changed while it was read`);
			}
			etag = tag;
			parts.push(msg.payload);
			const block = uintOption(msg, OPT_BLOCK2) || 0;
			size = block & 7;
			if (!(block & 8)) {
				const payload = Buffer.concat(parts);
				return { code: msg.code, data: decode(payload), payload };
			}
		}
		throw new Error(`/${path} is too large`);
	}

	/**
	 * GET a resource.
	 *
	 * @param {string} path - Resource path.
	 * @param {{ queries?: string[], timeoutMs?: number }} [opt] - Extra options of the request.
	 * @returns {Promise<CoapResult>} Result.
	 */
	get(path, opt = {}) {
		return this._enqueue(() => this._readBlocks(path, opt));
	}

	/**
	 * POST a CBOR object to a resource (write).
	 *
	 * @param {string} path - Resource path.
	 * @param {Record<string, unknown> | Record<string, unknown>[]} obj - Object to encode as CBOR.
	 * @returns {Promise<CoapResult>} Result.
	 */
	post(path, obj) {
		return this._enqueue(async () => {
			const msg = await this._exchange({
				code: CODE_POST,
				path,
				token: randomBytes(4),
				options: [
					...pathToOptions(path),
					{ number: OPT_CONTENT_FORMAT, value: Buffer.from([CF_CBOR]) },
					{ number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) },
				],
				payload: cbor.encode(obj),
			});
			return { code: msg.code, data: decode(msg.payload), payload: msg.payload };
		});
	}

	/**
	 * Register an OBSERVE on a resource. Returns the initial response, which
	 * holds only the first block of a large representation.
	 *
	 * @param {string} path - Resource path.
	 * @param {number} [timeoutMs] - Timeout for the initial response.
	 * @returns {Promise<CoapResult>} Result.
	 */
	observe(path, timeoutMs) {
		return this._enqueue(async () => {
			const token = randomBytes(8);
			const msg = await this._exchange({
				code: CODE_GET,
				path,
				token,
				options: [
					...pathToOptions(path),
					{ number: OPT_OBSERVE, value: Buffer.alloc(0) },
					{ number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) },
				],
				timeoutMs,
			});
			if (msg.code === RESPONSE_2_05 && !this.stopped) {
				this._observers.set(token.toString('hex'), {
					path,
					mid: msg.mid,
					seq: uintOption(msg, OPT_OBSERVE),
					at: Date.now(),
				});
			}
			return { code: msg.code, data: decode(msg.payload), payload: msg.payload };
		});
	}
}

module.exports = { CoapUdpSession, encodeUdp, parseUdp, encodeUint, TYPE_CON, TYPE_NON, TYPE_ACK, TYPE_RST };
