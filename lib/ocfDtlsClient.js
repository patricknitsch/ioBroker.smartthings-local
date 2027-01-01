'use strict';

/*
 * OCF-over-UDP client for Samsung SmartThings home appliances: CoAP over
 * DTLS 1.2 with the same client certificate as the TCP/TLS connection. It has
 * the same methods and events as OcfTcpClient (lib/ocfTcpClient.js).
 *
 * The port of the secured interface is assigned by the appliance and can
 * change with a restart. The appliance names it in its unencrypted /oic/res on
 * UDP port 5683, so that is asked first; the configured port is the fallback.
 */

const dgram = require('node:dgram');
const dns = require('node:dns/promises');
const { EventEmitter } = require('node:events');
const {
	DtlsClient,
	CipherSuite,
	CipherSuiteList,
	HashAlgorithm,
	SignatureAlgorithm,
	NamedCurveAlgorithm,
} = require('werift-dtls');
const { CoapUdpSession } = require('./coapUdp');
const { isHandshakeRejected, unsupportedReason, handshakeStage } = require('./handshakeVariants');

const DISCOVERY_PORT = 5683;
const DISCOVERY_TIMEOUT_MS = 2500;
const HANDSHAKE_TIMEOUT_MS = 10000;

/**
 * Base of the local UDP ports. The appliances never forget a peer; a
 * connection from the same port replaces the old one instead of adding one.
 */
const LOCAL_PORT_BASE = 61000;

/** Without a message for this time the appliance is asked for a sign of life (ms). */
const LIVENESS_INTERVAL_MS = 30000;
const LIVENESS_ATTEMPTS = 2;

/** Length of the header of a DTLS record. */
const RECORD_HEADER = 13;

/** Credential types in `sct` of /oic/sec/doxm: pre-shared key, certificate */
const SCT_PSK = 1;
const SCT_CERTIFICATE = 8;

/** TLS extensions "max_fragment_length" and "supported_groups" */
const EXT_MAX_FRAGMENT_LENGTH = 1;
const EXT_SUPPORTED_GROUPS = 10;

/**
 * Local UDP port for the connection to an appliance: always the same one.
 *
 * @param {string} address - IPv4 address of the appliance.
 * @returns {number} The port.
 */
function localPort(address) {
	return LOCAL_PORT_BASE + Number(address.split('.').pop());
}

/**
 * Split a datagram into its DTLS records. The appliances expect every record
 * in a datagram of its own.
 *
 * @param {Buffer} datagram - One or more DTLS records.
 * @returns {Buffer[]} The records.
 */
function splitRecords(datagram) {
	const records = [];
	let i = 0;
	while (i + RECORD_HEADER <= datagram.length) {
		const end = i + RECORD_HEADER + datagram.readUInt16BE(i + RECORD_HEADER - 2);
		records.push(datagram.subarray(i, end));
		i = end;
	}
	return records;
}

/**
 * The DTLS ports named in /oic/res: `p.port` of the secured links, or their
 * `coaps://` endpoints in the newer form.
 *
 * @param {unknown} res - Representation of /oic/res.
 * @returns {number[]} The ports, without duplicates.
 */
function advertisedPorts(res) {
	/** @type {Set<number>} */
	const ports = new Set();
	for (const device of Array.isArray(res) ? res : [res]) {
		for (const link of Array.isArray(device?.links) ? device.links : [device]) {
			if (link?.p?.sec) {
				ports.add(Number(link.p.port));
			}
			for (const eps of Array.isArray(link?.eps) ? link.eps : []) {
				ports.add(Number(/^coaps:\/\/.*:(\d+)$/.exec(String(eps?.ep))?.[1]));
			}
		}
	}
	return [...ports].filter(port => Number.isInteger(port) && port > 0 && port < 65536);
}

/**
 * What the appliance says about the login it expects: `sct` (supported
 * credential types, a bit mask) of its unencrypted /oic/sec/doxm.
 *
 * @param {unknown} doxm - Representation of /oic/sec/doxm.
 * @returns {string} Text for the error message, empty when it says nothing.
 */
function credentialHint(doxm) {
	const sct = /** @type {{ sct?: unknown } | null} */ (doxm)?.sct;
	if (typeof sct !== 'number') {
		return '';
	}
	if (sct & SCT_CERTIFICATE) {
		return `the appliance reports that it accepts certificates (sct ${sct})`;
	}
	if (sct & SCT_PSK) {
		return `the appliance requires a pre-shared key, which is not supported (sct ${sct})`;
	}
	return `the appliance does not report support for certificates (sct ${sct})`;
}

/**
 * Start the handshake with a single cipher. werift-dtls has no option for it,
 * but it reads its list while `connect()` is called, so the list is shortened
 * just for this call and other connections do not notice it.
 *
 * @param {InstanceType<typeof DtlsClient>} dtls - The DTLS client.
 * @returns {Promise<void>} Result of `connect()`.
 */
function connectSingleCipher(dtls) {
	const all = [...CipherSuiteList];
	CipherSuiteList.splice(0, all.length, CipherSuite.TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256_49195);
	try {
		return dtls.connect();
	} finally {
		CipherSuiteList.splice(0, CipherSuiteList.length, ...all);
	}
}

/**
 * How far a failed DTLS handshake came.
 *
 * @param {any} dtls - The DTLS client.
 * @returns {string} The text.
 */
function dtlsStage(dtls) {
	const suite = Object.entries(CipherSuite).find(([, value]) => value === dtls.cipher.cipherSuite);
	const nameOf = (/** @type {object} */ names, /** @type {number} */ value) =>
		(Object.entries(names).find(([, v]) => v === value)?.[0] || String(value)).replace(/_\d+$/, '');
	const signatures = (dtls.dtls.requestedSignatureAlgorithms || []).map(
		(/** @type {{ hash: number, signature: number }} */ a) =>
			`${nameOf(SignatureAlgorithm, a.signature)}+${nameOf(HashAlgorithm, a.hash)}`,
	);
	return handshakeStage(suite?.[0].replace(/_\d+$/, ''), signatures);
}

/**
 * Open a UDP socket.
 *
 * @param {number} port - Local port, 0 for any.
 * @returns {Promise<dgram.Socket>} The bound socket.
 */
function openSocket(port) {
	return new Promise((resolve, reject) => {
		const socket = dgram.createSocket('udp4');
		socket.once('error', error => {
			socket.close();
			reject(error);
		});
		socket.bind(port, () => {
			socket.removeAllListeners('error');
			// e.g. a closed port of the appliance; the timeouts handle it
			socket.on('error', () => {});
			resolve(socket);
		});
	});
}

/**
 * OCF-over-UDP/DTLS client. Emits:
 *  - 'ready'  once the DTLS handshake is done
 *  - 'notify' (path, data, code) for OBSERVE notifications
 *  - 'close'  when the connection ends or the appliance no longer answers
 *  - 'error'  (Error) when the connection cannot be established or breaks
 */
class OcfDtlsClient extends EventEmitter {
	/**
	 * @param {object} opts - Connection options.
	 * @param {string} opts.host - Device IP address or hostname.
	 * @param {number} opts.port - Port to use when the appliance does not name one.
	 * @param {Buffer} opts.cert - PEM client certificate.
	 * @param {Buffer} opts.key - PEM client private key.
	 * @param {import('./handshakeVariants').HandshakeVariant} [opts.variant] - Variant of the handshake.
	 * @param {(cb: () => void, ms: number) => any} [opts.setTimeout] - Timer
	 *   factory; pass the adapter's managed `setTimeout`.
	 * @param {(handle: any) => void} [opts.clearTimeout] - Matching clear function.
	 * @param {number} [opts.discoveryPort] - Port of the unencrypted interface.
	 * @param {number} [opts.livenessMs] - Interval of the liveness check.
	 * @param {number} [opts.handshakeMs] - Longest time for one handshake.
	 */
	constructor(opts) {
		super();
		this.host = opts.host;
		/** Port of the current connection */
		this.port = opts.port;
		this.cert = opts.cert;
		this.key = opts.key;
		/** @type {import('./handshakeVariants').HandshakeVariant} */
		this.variant = opts.variant || { name: 'default' };
		this._setTimeout = opts.setTimeout || globalThis.setTimeout;
		this._clearTimeout = opts.clearTimeout || globalThis.clearTimeout;
		this._discoveryPort = opts.discoveryPort || DISCOVERY_PORT;
		this._livenessMs = opts.livenessMs || LIVENESS_INTERVAL_MS;
		this._handshakeMs = opts.handshakeMs || HANDSHAKE_TIMEOUT_MS;
		/** @type {InstanceType<typeof CoapUdpSession> | null} */
		this._session = null;
		/** @type {(() => unknown) | null} closes the socket and the DTLS connection in use */
		this._dispose = null;
		/** @type {any} */
		this._livenessTimer = undefined;
		this.closed = false;
	}

	/** Find the port and establish the connection. */
	connect() {
		this._connect().catch(error => this._end('error', error));
	}

	/** Close the connection; open requests fail. */
	close() {
		this.closed = true;
		this._clearTimeout(this._livenessTimer);
		this._session?.stop();
		this._session = null;
		this._dispose?.();
		this._dispose = null;
	}

	/**
	 * Close the connection and report why, once.
	 *
	 * @param {'close' | 'error'} event - Event to emit.
	 * @param {Error} [error] - The error.
	 */
	_end(event, error) {
		if (!this.closed) {
			this.close();
			this.emit(event, error);
		}
	}

	async _connect() {
		const { address } = await dns.lookup(this.host, { family: 4 });
		const found = this.closed ? [] : await this._discover(address);
		const ports = found.includes(this.port) ? [this.port] : [...new Set([...found, this.port])];
		const errors = [];
		for (const port of ports) {
			if (this.closed) {
				return;
			}
			try {
				await this._handshake(address, port);
			} catch (error) {
				errors.push(`port ${port}: ${error.message}`);
				continue;
			}
			this.port = port;
			this._watch();
			this.emit('ready');
			return;
		}
		// An appliance that did not answer the discovery does not answer this either.
		const hint = found.length && !this.closed ? credentialHint(await this._getPlain(address, 'oic/sec/doxm')) : '';
		throw new Error(errors.join(', ') + (hint && `; ${hint}`));
	}

	/**
	 * Ask the appliance for its DTLS ports.
	 *
	 * @param {string} address - IP address of the appliance.
	 * @returns {Promise<number[]>} The ports, empty when it does not answer.
	 */
	async _discover(address) {
		return advertisedPorts(await this._getPlain(address, 'oic/res'));
	}

	/**
	 * Read a resource from the unencrypted interface.
	 *
	 * @param {string} address - IP address of the appliance.
	 * @param {string} path - Resource path.
	 * @returns {Promise<unknown>} The representation, null when there is no answer.
	 */
	async _getPlain(address, path) {
		const socket = await openSocket(0);
		if (this.closed) {
			socket.close();
			return null;
		}
		const session = this._createSession(datagram => socket.send(datagram, this._discoveryPort, address));
		this._session = session;
		this._dispose = () => socket.close();
		socket.on('message', (datagram, from) => from.address === address && session.receive(datagram));
		try {
			return (await session.get(path, { timeoutMs: DISCOVERY_TIMEOUT_MS })).data;
		} catch {
			return null;
		} finally {
			if (!this.closed) {
				session.stop();
				this._session = null;
				this._dispose = null;
				socket.close();
			}
		}
	}

	/**
	 * @param {(datagram: Buffer) => void} send - Sends one datagram.
	 * @returns {InstanceType<typeof CoapUdpSession>} A session with the timers of this client.
	 */
	_createSession(send) {
		return new CoapUdpSession({
			send,
			onNotify: (path, data, code) => this.emit('notify', path, data, code),
			setTimeout: this._setTimeout,
			clearTimeout: this._clearTimeout,
		});
	}

	/**
	 * Establish the DTLS connection to one port.
	 *
	 * @param {string} address - IP address of the appliance.
	 * @param {number} port - Port of the appliance.
	 */
	async _handshake(address, port) {
		// The port is in use e.g. by a second instance; then any other one has to do.
		const socket = await openSocket(localPort(address)).catch(() => openSocket(0));
		if (this.closed) {
			socket.close();
			return;
		}
		const transport = {
			type: 'udp',
			address: socket.address(),
			closed: false,
			rinfo: { address, port },
			onData: (/** @type {Buffer} */ _data, /** @type {any} */ _from) => {},
			send: async (/** @type {Buffer} */ datagram) => {
				for (const record of transport.closed ? [] : splitRecords(datagram)) {
					socket.send(record, port, address);
				}
			},
			close: async () => {
				if (!transport.closed) {
					transport.closed = true;
					socket.close();
				}
			},
		};
		const dtls = new DtlsClient({
			transport,
			cert: this.cert.toString(),
			key: this.key.toString(),
			signatureHash: {
				hash: HashAlgorithm.sha256_4,
				signature: this.variant.ecdsa ? SignatureAlgorithm.ecdsa_3 : SignatureAlgorithm.rsa_1,
			},
			extendedMasterSecret: true,
			// The certificate of the appliance is not verified (there is no public
			// trust path), as with TCP/TLS (lib/ocfTcpClient.js).
		});
		// Offer P-256 only, the curve the appliances use.
		for (const extension of dtls.extensions) {
			if (extension.type === EXT_SUPPORTED_GROUPS) {
				extension.data = Buffer.from([0, 2, 0, NamedCurveAlgorithm.secp256r1_23]);
			}
		}
		if (this.variant.fragment1024) {
			dtls.extensions.push({ type: EXT_MAX_FRAGMENT_LENGTH, data: Buffer.from([2]) }); // 2 = 1024 bytes
		}
		socket.on('message', (datagram, from) => {
			if (from.address === address && from.port === port) {
				transport.onData(datagram, [address, port]);
			}
		});
		const dispose = () => dtls.close({ notify: true }).catch(() => {});
		this._dispose = dispose;

		/** @type {any} */
		let timer;
		try {
			await new Promise((resolve, reject) => {
				timer = this._setTimeout(() => reject(new Error('no answer (timeout)')), this._handshakeMs);
				dtls.onConnect.subscribe(() => resolve(undefined));
				dtls.onError.subscribe(reject);
				dtls.onClose.subscribe(() => reject(new Error('connection closed')));
				(this.variant.singleCipher ? connectSingleCipher(dtls) : dtls.connect()).catch(reject);
			});
		} catch (error) {
			if (isHandshakeRejected(error.message) || unsupportedReason(error.message)) {
				error.message += ` ${dtlsStage(dtls)}`;
			}
			await dispose(); // the next attempt uses the same local port
			throw error;
		} finally {
			this._clearTimeout(timer);
		}

		const session = this._createSession(datagram => {
			dtls.send(datagram).catch(error => this._end('error', error));
		});
		this._session = session;
		dtls.onData.subscribe(datagram => session.receive(datagram));
		dtls.onError.subscribe(error => this._end('error', error));
		dtls.onClose.subscribe(() => this._end('close'));
	}

	/** UDP does not tell when the appliance is gone: ask it when nothing arrived for a while. */
	_watch() {
		let failed = 0;
		const check = async () => {
			const session = this._session;
			if (!session) {
				return;
			}
			if (Date.now() - session.lastReceived >= this._livenessMs) {
				const since = session.lastReceived;
				await session.get('oic/d').catch(() => {});
				failed = session.lastReceived === since ? failed + 1 : 0;
			} else {
				failed = 0;
			}
			if (failed >= LIVENESS_ATTEMPTS) {
				this._end('close');
			} else if (!this.closed) {
				this._livenessTimer = this._setTimeout(check, this._livenessMs);
			}
		};
		this._livenessTimer = this._setTimeout(check, this._livenessMs);
	}

	/**
	 * The session of the established connection.
	 *
	 * @returns {InstanceType<typeof CoapUdpSession>} The session.
	 */
	_connected() {
		if (!this._session) {
			throw new Error('not connected');
		}
		return this._session;
	}

	/**
	 * GET a resource.
	 *
	 * @param {string} path - Resource path.
	 * @param {{ queries?: string[], timeoutMs?: number }} [opt] - Extra options of the request.
	 * @returns {Promise<import('./coapUdp').CoapResult>} Result.
	 */
	async get(path, opt) {
		return this._connected().get(path, opt);
	}

	/**
	 * POST a CBOR object to a resource (write).
	 *
	 * @param {string} path - Resource path.
	 * @param {Record<string, unknown>} obj - Object to encode as CBOR.
	 * @returns {Promise<import('./coapUdp').CoapResult>} Result.
	 */
	async post(path, obj) {
		return this._connected().post(path, obj);
	}

	/**
	 * Register an OBSERVE on a resource. Notifications arrive via the 'notify'
	 * event. Returns the initial response.
	 *
	 * @param {string} path - Resource path.
	 * @param {number} [timeoutMs] - Timeout for the initial response.
	 * @returns {Promise<import('./coapUdp').CoapResult>} Result.
	 */
	async observe(path, timeoutMs) {
		return this._connected().observe(path, timeoutMs);
	}
}

module.exports = { OcfDtlsClient, advertisedPorts, credentialHint, splitRecords, localPort };
