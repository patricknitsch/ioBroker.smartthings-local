'use strict';

/*
 * Connection to one appliance over the protocol it offers: TCP/TLS
 * (lib/ocfTcpClient.js) or UDP/DTLS (lib/ocfDtlsClient.js). With `auto`,
 * TCP/TLS is tried first and UDP/DTLS when that fails.
 */

const { EventEmitter } = require('node:events');
const { OcfTcpClient } = require('./ocfTcpClient');
const { OcfDtlsClient } = require('./ocfDtlsClient');

/** Time for the TCP/TLS connection before UDP/DTLS is tried (ms). */
const TCP_CONNECT_TIMEOUT_MS = 10000;

/**
 * Same methods and events as OcfTcpClient:
 *  - 'ready'  once the connection is established; `protocol` tells which one it is
 *  - 'notify' (path, data, code) for OBSERVE notifications
 *  - 'close'  when the connection ends
 *  - 'error'  (Error) on a transport error
 */
class OcfClient extends EventEmitter {
	/**
	 * @param {object} opts - Connection options.
	 * @param {string} opts.host - Device IP address or hostname.
	 * @param {number} opts.port - Device port.
	 * @param {'auto' | 'tcp' | 'udp'} opts.protocol - Protocol to use.
	 * @param {Buffer} opts.cert - PEM client certificate.
	 * @param {Buffer} opts.key - PEM client private key.
	 * @param {import('./handshakeVariants').HandshakeVariant} [opts.variant] - Variant of the handshake.
	 * @param {(cb: () => void, ms: number) => any} [opts.setTimeout] - Timer
	 *   factory; pass the adapter's managed `setTimeout`.
	 * @param {(handle: any) => void} [opts.clearTimeout] - Matching clear function.
	 * @param {number} [opts.tcpTimeoutMs] - Time for the TCP/TLS connection with `auto`.
	 * @param {number} [opts.discoveryPort] - Port of the unencrypted interface.
	 */
	constructor(opts) {
		super();
		this._opts = opts;
		this.protocol = opts.protocol;
		this.port = opts.port;
		this._setTimeout = opts.setTimeout || globalThis.setTimeout;
		this._clearTimeout = opts.clearTimeout || globalThis.clearTimeout;
		/** @type {InstanceType<typeof OcfTcpClient> | InstanceType<typeof OcfDtlsClient> | null} */
		this._client = null;
		/** @type {any} */
		this._timer = undefined;
		this.closed = false;
	}

	/** Establish the connection. */
	connect() {
		if (this.protocol !== 'auto') {
			this._open(this.protocol, error => this.emit('error', error));
			return;
		}
		const tryUdp = (/** @type {Error} */ tcpError) => {
			this._clearTimeout(this._timer);
			this._open('udp', error =>
				this.emit('error', new Error(`TCP/TLS: ${tcpError.message}; UDP/DTLS: ${error.message}`)),
			);
		};
		this._timer = this._setTimeout(
			() => tryUdp(new Error('no answer (timeout)')),
			this._opts.tcpTimeoutMs || TCP_CONNECT_TIMEOUT_MS,
		);
		this._open('tcp', tryUdp);
	}

	/**
	 * Connect over one protocol, in place of the current attempt.
	 *
	 * @param {'tcp' | 'udp'} protocol - The protocol.
	 * @param {(error: Error) => void} onFailed - Called when the connection cannot be established.
	 */
	_open(protocol, onFailed) {
		this._client?.close();
		const client = new (protocol === 'udp' ? OcfDtlsClient : OcfTcpClient)(this._opts);
		this._client = client;
		let ready = false;
		let reported = false;
		const failed = (/** @type {Error} */ error) => {
			if (this.closed || this._client !== client) {
				return;
			}
			if (ready) {
				this.emit('error', error);
			} else if (!reported) {
				reported = true; // TCP/TLS reports the end of the connection after the error
				onFailed(error);
			}
		};
		client.on('ready', () => {
			ready = true;
			this._clearTimeout(this._timer);
			this.protocol = protocol;
			this.port = client.port;
			this.emit('ready');
		});
		client.on('notify', (path, data, code) => this.emit('notify', path, data, code));
		client.on('error', failed);
		client.on('close', () => {
			if (ready) {
				this.emit('close');
			} else {
				failed(new Error('connection closed'));
			}
		});
		client.connect();
	}

	/** Close the connection. */
	close() {
		this.closed = true;
		this._clearTimeout(this._timer);
		this._client?.close();
	}

	/**
	 * GET a resource.
	 *
	 * @param {string} path - Resource path.
	 * @param {{ queries?: string[], timeoutMs?: number }} [opt] - Extra options of the request.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	async get(path, opt) {
		return this._connected().get(path, opt);
	}

	/**
	 * POST a CBOR object to a resource (write).
	 *
	 * @param {string} path - Resource path.
	 * @param {Record<string, unknown>} obj - Object to encode as CBOR.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	async post(path, obj) {
		return this._connected().post(path, obj);
	}

	/**
	 * Register an OBSERVE on a resource.
	 *
	 * @param {string} path - Resource path.
	 * @returns {Promise<{ code: number, data: unknown, payload: Buffer }>} Result.
	 */
	async observe(path) {
		return this._connected().observe(path);
	}

	/** @returns {InstanceType<typeof OcfTcpClient> | InstanceType<typeof OcfDtlsClient>} The client in use. */
	_connected() {
		if (!this._client || this.closed) {
			throw new Error('not connected');
		}
		return this._client;
	}
}

module.exports = { OcfClient };
