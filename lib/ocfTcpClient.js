'use strict';

/*
 * OCF-over-TCP client for Samsung SmartThings home appliances (local interface).
 *
 * The appliances speak OCF (Open Connectivity Foundation) resources over CoAP,
 * framed per RFC 8323 (CoAP over TCP), inside a TLS 1.2 connection that is
 * authenticated with a client certificate. Representations are CBOR
 * (application/cbor, content-format 60).
 *
 * This module implements just enough of that stack for an ioBroker adapter:
 * TLS connect, the CoAP-over-TCP codec, CSM signaling, GET, POST and OBSERVE
 * with Block2 reassembly. It has no ioBroker dependency so it can be unit
 * tested on its own.
 */

const crypto = require('node:crypto');
const tls = require('node:tls');
const { EventEmitter } = require('node:events');
const cbor = require('cbor');
const { handshakeStage } = require('./handshakeVariants');

// CoAP codes (c.dd encoded as (c << 5) | dd)
const CODE_GET = 0x01;
const CODE_POST = 0x02;
const CODE_CSM = 0xe1; // 7.01 Capabilities and Settings Message

// CoAP option numbers
const OPT_OBSERVE = 6;
const OPT_URI_PATH = 11;
const OPT_CONTENT_FORMAT = 12;
const OPT_URI_QUERY = 15;
const OPT_ACCEPT = 17;
const OPT_BLOCK2 = 23;

const CF_CBOR = 60; // application/cbor

/**
 * @typedef {object} CoapFrame
 * @property {number} code - CoAP code byte.
 * @property {Buffer} token - CoAP token.
 * @property {{ number: number, value: Buffer }[]} options - Parsed options.
 * @property {Buffer} payload - Raw payload bytes (may be empty).
 */

/**
 * Encode a CoAP option delta or length nibble with its extended bytes.
 *
 * @param {number} v - The delta or length value.
 * @returns {{ nib: number, ext: Buffer }} Nibble and extended bytes.
 */
function optExtend(v) {
	if (v < 13) {
		return { nib: v, ext: Buffer.alloc(0) };
	}
	if (v < 269) {
		return { nib: 13, ext: Buffer.from([v - 13]) };
	}
	const ext = Buffer.alloc(2);
	ext.writeUInt16BE(v - 269, 0);
	return { nib: 14, ext };
}

/**
 * Encode CoAP options and the optional payload into one buffer.
 *
 * @param {{ number: number, value: Buffer }[]} options - Options to encode.
 * @param {Buffer | null} payload - Payload bytes or null.
 * @returns {Buffer} The encoded options-and-payload block.
 */
function encodeOptionsAndPayload(options, payload) {
	/** @type {Buffer[]} */
	const parts = [];
	const sorted = options.slice().sort((a, b) => a.number - b.number);
	let last = 0;
	for (const opt of sorted) {
		const value = opt.value || Buffer.alloc(0);
		const d = optExtend(opt.number - last);
		const l = optExtend(value.length);
		last = opt.number;
		parts.push(Buffer.from([(d.nib << 4) | l.nib]), d.ext, l.ext, value);
	}
	if (payload && payload.length) {
		parts.push(Buffer.from([0xff]), payload);
	}
	return Buffer.concat(parts);
}

/**
 * Encode the RFC 8323 "Len" field (length of options + payload only).
 *
 * @param {number} n - Length of options and payload in bytes.
 * @returns {{ nib: number, ext: Buffer }} Nibble and extended length bytes.
 */
function lenField(n) {
	if (n < 13) {
		return { nib: n, ext: Buffer.alloc(0) };
	}
	if (n < 269) {
		return { nib: 13, ext: Buffer.from([n - 13]) };
	}
	if (n < 65805) {
		const b = Buffer.alloc(2);
		b.writeUInt16BE(n - 269, 0);
		return { nib: 14, ext: b };
	}
	const b = Buffer.alloc(4);
	b.writeUInt32BE(n - 65805, 0);
	return { nib: 15, ext: b };
}

/**
 * Encode a complete CoAP-over-TCP message (RFC 8323).
 *
 * @param {object} msg - Message parts.
 * @param {number} msg.code - CoAP code byte.
 * @param {Buffer} [msg.token] - Token (0-8 bytes).
 * @param {{ number: number, value: Buffer }[]} [msg.options] - Options.
 * @param {Buffer | null} [msg.payload] - Payload bytes or null.
 * @returns {Buffer} The framed message.
 */
function encodeTcp({ code, token = Buffer.alloc(0), options = [], payload = null }) {
	const body = encodeOptionsAndPayload(options, payload);
	const lf = lenField(body.length);
	const first = Buffer.from([(lf.nib << 4) | (token.length & 0x0f)]);
	return Buffer.concat([first, lf.ext, Buffer.from([code]), token, body]);
}

/**
 * Parse the CoAP options and the payload behind them.
 *
 * @param {Buffer} body - The options-and-payload block of a message.
 * @returns {{ options: { number: number, value: Buffer }[], payload: Buffer }} Options and payload.
 */
function parseOptionsAndPayload(body) {
	/** @type {{ number: number, value: Buffer }[]} */
	const options = [];
	/** @type {Buffer} */
	let payload = Buffer.alloc(0);
	let last = 0;
	let j = 0;
	while (j < body.length) {
		if (body[j] === 0xff) {
			payload = body.subarray(j + 1);
			break;
		}
		let delta = body[j] >> 4;
		let len = body[j] & 0x0f;
		j++;
		if (delta === 13) {
			delta = body[j] + 13;
			j++;
		} else if (delta === 14) {
			delta = body.readUInt16BE(j) + 269;
			j += 2;
		}
		if (len === 13) {
			len = body[j] + 13;
			j++;
		} else if (len === 14) {
			len = body.readUInt16BE(j) + 269;
			j += 2;
		}
		last += delta;
		options.push({ number: last, value: body.subarray(j, j + len) });
		j += len;
	}
	return { options, payload };
}

/**
 * Try to parse exactly one CoAP-over-TCP frame from the head of a buffer.
 *
 * @param {Buffer} buf - Receive buffer, possibly holding a partial frame.
 * @returns {{ frame: CoapFrame, consumed: number } | null} Parsed frame and
 *   byte count, or null when more bytes are needed.
 */
function tryParseTcp(buf) {
	if (buf.length < 1) {
		return null;
	}
	const lenNib = buf[0] >> 4;
	const tkl = buf[0] & 0x0f;
	let i = 1;
	let bodyLen;
	if (lenNib < 13) {
		bodyLen = lenNib;
	} else if (lenNib === 13) {
		if (buf.length < i + 1) {
			return null;
		}
		bodyLen = buf[i] + 13;
		i += 1;
	} else if (lenNib === 14) {
		if (buf.length < i + 2) {
			return null;
		}
		bodyLen = buf.readUInt16BE(i) + 269;
		i += 2;
	} else {
		if (buf.length < i + 4) {
			return null;
		}
		bodyLen = buf.readUInt32BE(i) + 65805;
		i += 4;
	}
	if (buf.length < i + 1 + tkl + bodyLen) {
		return null;
	}
	const code = buf[i];
	i += 1;
	const token = buf.subarray(i, i + tkl);
	i += tkl;
	const body = buf.subarray(i, i + bodyLen);
	i += bodyLen;
	return { frame: { code, token, ...parseOptionsAndPayload(body) }, consumed: i };
}

/**
 * Format a CoAP code byte as "c.dd" (e.g. 0x45 -> "2.05").
 *
 * @param {number} code - CoAP code byte.
 * @returns {string} Human readable code.
 */
function codeToString(code) {
	return `${code >> 5}.${String(code & 0x1f).padStart(2, '0')}`;
}

/**
 * Find a CoAP option by number.
 *
 * @param {{ number: number, value: Buffer }[]} options - Options list.
 * @param {number} number - Option number to look for.
 * @returns {{ number: number, value: Buffer } | undefined} The option or undefined.
 */
function getOption(options, number) {
	return options.find(o => o.number === number);
}

/**
 * Turn a resource path like "operational/state/vs/0" into Uri-Path options.
 *
 * @param {string} path - Slash separated resource path.
 * @returns {{ number: number, value: Buffer }[]} Uri-Path options.
 */
function pathToOptions(path) {
	return path
		.replace(/^\//, '')
		.split('/')
		.filter(s => s.length > 0)
		.map(s => ({ number: OPT_URI_PATH, value: Buffer.from(s, 'utf8') }));
}

const RESPONSE_2_05 = (2 << 5) | 5;
const RESPONSE_2_04 = (2 << 5) | 4;

/**
 * A minimal OCF-over-TCP/TLS client. Emits:
 *  - 'ready'  once the TLS handshake and CSM exchange are done
 *  - 'notify' (path, data, code) for OBSERVE notifications
 *  - 'close'  when the connection ends
 *  - 'error'  (Error) on a transport error
 */
class OcfTcpClient extends EventEmitter {
	/**
	 * @param {object} opts - Connection options.
	 * @param {string} opts.host - Device IP address.
	 * @param {number} opts.port - Device TLS port.
	 * @param {Buffer} opts.cert - PEM client certificate.
	 * @param {Buffer} opts.key - PEM client private key.
	 * @param {import('./handshakeVariants').HandshakeVariant} [opts.variant] - Variant of the handshake.
	 * @param {(cb: () => void, ms: number) => any} [opts.setTimeout] - Timer
	 *   factory; pass the adapter's managed `setTimeout` so timers are cleared
	 *   automatically on unload. Defaults to the global timer.
	 * @param {(handle: any) => void} [opts.clearTimeout] - Matching clear function.
	 */
	constructor(opts) {
		super();
		this.host = opts.host;
		this.port = opts.port;
		this.cert = opts.cert;
		this.key = opts.key;
		/** @type {import('./handshakeVariants').HandshakeVariant} */
		this.variant = opts.variant || { name: 'default' };
		this._setTimeout = opts.setTimeout || globalThis.setTimeout;
		this._clearTimeout = opts.clearTimeout || globalThis.clearTimeout;
		/** @type {import('node:tls').TLSSocket | null} */
		this.socket = null;
		/** @type {Buffer} */
		this.rx = Buffer.alloc(0);
		this.tokenCounter = 0;
		/** @type {Map<string, (frame: CoapFrame) => void>} one-shot waiters */
		this.pending = new Map();
		/** @type {Map<string, { path: string }>} active observers by token */
		this.observers = new Map();
		this.closed = false;
	}

	/** @returns {Buffer} A fresh 4-byte token. */
	nextToken() {
		const b = Buffer.alloc(4);
		b.writeUInt32BE(this.tokenCounter++ >>> 0, 0);
		return b;
	}

	/** Open the TLS connection and perform the CSM exchange. */
	connect() {
		const socket = tls.connect({
			host: this.host,
			port: this.port,
			cert: this.cert,
			key: this.key,
			// The appliance presents a Samsung OCF server certificate; we do not
			// verify it (there is no public trust path), the client certificate
			// is what authenticates us to the device.
			rejectUnauthorized: false,
			minVersion: 'TLSv1.2',
			maxVersion: 'TLSv1.2',
			// @SECLEVEL=0 allows the SHA-1 signatures in Samsung's chain.
			ciphers: (
				this.variant.tlsCiphers || [
					'ECDHE-ECDSA-AES128-GCM-SHA256',
					'ECDHE-RSA-AES128-GCM-SHA256',
					'ECDHE-ECDSA-AES256-GCM-SHA384',
					'ECDHE-RSA-AES256-GCM-SHA384',
					'AES128-GCM-SHA256',
				]
			)
				.concat('@SECLEVEL=0')
				.join(':'),
			pskCallback: this.variant.pskTest
				? () => ({ identity: 'ioBroker', psk: crypto.randomBytes(16) })
				: undefined,
		});
		this.socket = socket;

		let secured = false;
		socket.on('secureConnect', () => {
			secured = true;
			// Send an empty CSM (Capabilities and Settings Message) first.
			socket.write(encodeTcp({ code: CODE_CSM }));
			this.emit('ready');
		});
		socket.on('data', chunk => this.onData(chunk));
		socket.on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
			if (!secured && err.code?.startsWith('ERR_SSL')) {
				err.message = `${err.message.trim()} ${handshakeStage(socket.getCipher()?.name, socket.getSharedSigalgs())}`;
			}
			this.emit('error', err);
		});
		socket.on('close', () => {
			if (!this.closed) {
				this.emit('close');
			}
		});
	}

	/** Close the connection and drop all pending waiters. */
	close() {
		this.closed = true;
		this.pending.clear();
		this.observers.clear();
		if (this.socket) {
			try {
				this.socket.destroy();
			} catch {
				// ignore
			}
			this.socket = null;
		}
	}

	/**
	 * Feed received bytes, extract complete frames and dispatch them.
	 *
	 * @param {Buffer} chunk - Bytes from the TLS socket.
	 */
	onData(chunk) {
		this.rx = Buffer.concat([this.rx, chunk]);
		for (;;) {
			const r = tryParseTcp(this.rx);
			if (!r) {
				break;
			}
			this.rx = this.rx.subarray(r.consumed);
			const frame = r.frame;
			if (frame.code === CODE_CSM) {
				continue;
			}
			const key = frame.token.toString('hex');
			const observer = this.observers.get(key);
			if (observer) {
				let data = null;
				try {
					data = frame.payload.length ? cbor.decodeFirstSync(frame.payload) : null;
				} catch {
					data = null;
				}
				this.emit('notify', observer.path, data, frame.code);
			}
			const waiter = this.pending.get(key);
			if (waiter) {
				this.pending.delete(key);
				waiter(frame);
			}
		}
	}

	/**
	 * Send one request and wait for the matching response (with Block2 reassembly).
	 *
	 * @param {number} code - CoAP method code.
	 * @param {string} path - Resource path.
	 * @param {object} [opt] - Extra options.
	 * @param {Buffer | null} [opt.payload] - Payload for POST.
	 * @param {boolean} [opt.contentFormat] - Send Content-Format: cbor.
	 * @param {string[]} [opt.queries] - Uri-Query values.
	 * @param {number} [opt.timeoutMs] - Response timeout.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	request(code, path, opt = {}) {
		const timeoutMs = opt.timeoutMs || 6000;
		const baseOptions = () => {
			/** @type {{ number: number, value: Buffer }[]} */
			const options = [...pathToOptions(path), { number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) }];
			if (opt.contentFormat) {
				options.push({ number: OPT_CONTENT_FORMAT, value: Buffer.from([CF_CBOR]) });
			}
			for (const q of opt.queries || []) {
				options.push({ number: OPT_URI_QUERY, value: Buffer.from(q, 'utf8') });
			}
			return options;
		};

		const send = (/** @type {Buffer} */ token, /** @type {{ number: number, value: Buffer }[]} */ options) =>
			new Promise((resolve, reject) => {
				if (!this.socket) {
					reject(new Error('not connected'));
					return;
				}
				const key = token.toString('hex');
				const timer = this._setTimeout(() => {
					this.pending.delete(key);
					reject(new Error(`timeout on ${codeToString(code)} /${path}`));
				}, timeoutMs);
				this.pending.set(key, frame => {
					this._clearTimeout(timer);
					resolve(frame);
				});
				this.socket.write(encodeTcp({ code, token, options, payload: opt.payload || null }));
			});

		return (async () => {
			const token = this.nextToken();
			/** @type {CoapFrame} */
			let frame = await send(token, baseOptions());
			let payload = frame.payload;
			// Block2 reassembly for large GET responses.
			let guard = 0;
			while (guard++ < 128) {
				const b2 = getOption(frame.options, OPT_BLOCK2);
				if (!b2 || !b2.value.length) {
					break;
				}
				const val = b2.value.readUIntBE(0, b2.value.length);
				const more = (val >> 3) & 1;
				if (!more) {
					break;
				}
				const num = (val >> 4) + 1;
				const szx = val & 0x07;
				const blockVal = ((num << 4) | szx) & 0xffffff;
				const bb = Buffer.alloc(3);
				bb.writeUIntBE(blockVal, 0, 3);
				const token2 = this.nextToken();
				const options2 = [...baseOptions(), { number: OPT_BLOCK2, value: bb }];
				frame = await send(token2, options2);
				payload = Buffer.concat([payload, frame.payload]);
			}
			let data = null;
			try {
				data = payload.length ? cbor.decodeFirstSync(payload) : null;
			} catch {
				data = null;
			}
			return { code: frame.code, data, payload };
		})();
	}

	/**
	 * GET a resource.
	 *
	 * @param {string} path - Resource path.
	 * @param {{ queries?: string[], timeoutMs?: number }} [opt] - Extra options of the request.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	get(path, opt) {
		return this.request(CODE_GET, path, opt);
	}

	/**
	 * POST a CBOR object to a resource (write).
	 *
	 * @param {string} path - Resource path.
	 * @param {Record<string, unknown>} obj - Object to encode as CBOR.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	post(path, obj) {
		return this.request(CODE_POST, path, { payload: cbor.encode(obj), contentFormat: true });
	}

	/**
	 * Register an OBSERVE on a resource. Notifications arrive via the 'notify'
	 * event. Returns the initial response.
	 *
	 * @param {string} path - Resource path.
	 * @param {number} [timeoutMs] - Timeout for the initial response.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	observe(path, timeoutMs = 6000) {
		return new Promise((resolve, reject) => {
			if (!this.socket) {
				reject(new Error('not connected'));
				return;
			}
			const token = this.nextToken();
			const key = token.toString('hex');
			this.observers.set(key, { path });
			const options = [
				...pathToOptions(path),
				{ number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) },
				{ number: OPT_OBSERVE, value: Buffer.alloc(0) },
			];
			const timer = this._setTimeout(() => {
				this.pending.delete(key);
				reject(new Error(`timeout on observe /${path}`));
			}, timeoutMs);
			this.pending.set(key, frame => {
				this._clearTimeout(timer);
				let data = null;
				try {
					data = frame.payload.length ? cbor.decodeFirstSync(frame.payload) : null;
				} catch {
					data = null;
				}
				resolve({ code: frame.code, data, payload: frame.payload });
			});
			this.socket.write(encodeTcp({ code: CODE_GET, token, options }));
		});
	}
}

module.exports = {
	OcfTcpClient,
	// shared with the CoAP-over-UDP client
	encodeOptionsAndPayload,
	parseOptionsAndPayload,
	getOption,
	RESPONSE_2_05,
	RESPONSE_2_04,
	CF_CBOR,
	codeToString,
	pathToOptions,
	// exported for unit tests
	encodeTcp,
	tryParseTcp,
};
