'use strict';

/*
 * Simulated appliance for the unit tests: OCF resources over CoAP/DTLS and
 * the unencrypted /oic/res, on the loopback interface.
 */

const dgram = require('node:dgram');
const cbor = require('cbor');
const { DtlsServer, HashAlgorithm, SignatureAlgorithm } = require('werift-dtls');
const { encodeUdp, parseUdp, encodeUint, TYPE_CON, TYPE_ACK } = require('../lib/coapUdp');

const BLOCK_SIZE = 1024;

/**
 * Answer CoAP requests from a table of resources, as the appliances do: an
 * empty acknowledgement first, then the response on its own.
 *
 * @param {Record<string, unknown>} resources - Representations by path.
 * @param {(datagram: Buffer) => void} send - Sends one datagram to the client.
 */
function createResponder(resources, send) {
	let mid = 1;
	/** @type {Map<string, Buffer>} token of the observation by path */
	const observers = new Map();
	const responder = {
		/** @type {{ code: number, path: string, body: unknown }[]} */
		requests: [],
		silent: false,
		receive(/** @type {Buffer} */ datagram) {
			const msg = parseUdp(datagram);
			if (!msg || msg.type !== TYPE_CON || responder.silent) {
				return;
			}
			const values = (/** @type {number} */ n) => msg.options.filter(o => o.number === n).map(o => o.value);
			const path = values(11).join('/');
			responder.requests.push({ code: msg.code, path, body: msg.payload.length ? cbor.decode(msg.payload) : null });
			send(encodeUdp({ type: TYPE_ACK, code: 0, mid: msg.mid }));
			if (msg.code === 2) {
				send(encodeUdp({ type: TYPE_CON, code: 0x44, mid: mid++, token: msg.token }));
				return;
			}
			if (!(path in resources)) {
				send(encodeUdp({ type: TYPE_CON, code: 0x84, mid: mid++, token: msg.token }));
				return;
			}
			const [block] = values(23);
			const [observe] = values(6);
			if (observe) {
				observers.set(path, Buffer.from(msg.token));
			}
			responder.respond(path, msg.token, block?.length ? block.readUIntBE(0, block.length) >> 4 : 0, !!observe);
		},
		respond(/** @type {string} */ path, /** @type {Buffer} */ token, /** @type {number} */ num, observe = false) {
			const body = cbor.encodeOne(resources[path], /** @type {any} */ ({ highWaterMark: 1e6 }));
			const more = body.length > (num + 1) * BLOCK_SIZE;
			const options = observe ? [{ number: 6, value: encodeUint(mid) }] : [];
			if (num || more) {
				options.push({ number: 23, value: encodeUint((num << 4) | (more ? 8 : 0) | 6) });
			}
			const payload = body.subarray(num * BLOCK_SIZE, (num + 1) * BLOCK_SIZE);
			send(encodeUdp({ type: TYPE_CON, code: 0x45, mid: mid++, token, options, payload }));
		},
		notify(/** @type {string} */ path) {
			responder.respond(path, /** @type {Buffer} */ (observers.get(path)), 0, true);
		},
	};
	return responder;
}

/**
 * @param {number} port - Port, 0 for any.
 * @returns {Promise<dgram.Socket>} A bound UDP socket.
 */
async function bind(port = 0) {
	const socket = dgram.createSocket('udp4');
	await new Promise(resolve => {
		socket.bind(port, '127.0.0.1', () => resolve(undefined));
	});
	return socket;
}

/**
 * Start the simulated appliance.
 *
 * @param {Record<string, unknown>} resources - Representations by path.
 * @param {{ key: string, cert: string }} pem - Key and certificate.
 * @param {boolean} [ecdsa] - The key is an ECDSA key; the client needs one too.
 */
async function startAppliance(resources, pem, ecdsa) {
	const socket = await bind();
	const plain = await bind();
	const { port } = socket.address();
	/** Largest number of DTLS records in one received datagram */
	let maxRecords = 0;
	/** @type {any} */
	const transport = {
		type: 'udp',
		address: socket.address(),
		closed: false,
		rinfo: undefined,
		onData: () => {},
		send: async (/** @type {Buffer} */ data, /** @type {any} */ to) => {
			const target = to || [transport.rinfo.address, transport.rinfo.port];
			if (!transport.closed) {
				socket.send(data, target[1], target[0]);
			}
		},
		close: async () => {
			if (!transport.closed) {
				transport.closed = true;
				socket.close();
			}
		},
	};
	socket.on('message', (data, from) => {
		transport.rinfo = from;
		let records = 0;
		for (let i = 0; i + 13 <= data.length; i += 13 + data.readUInt16BE(i + 11)) {
			records++;
		}
		maxRecords = Math.max(maxRecords, records);
		transport.onData(data, [from.address, from.port]);
	});
	const server = new DtlsServer({
		transport,
		...pem,
		signatureHash: { hash: HashAlgorithm.sha256_4, signature: ecdsa ? SignatureAlgorithm.ecdsa_3 : SignatureAlgorithm.rsa_1 },
		certificateRequest: true,
	});
	const responder = createResponder(resources, datagram => {
		server.send(datagram).catch(() => {});
	});
	server.onData.subscribe(data => responder.receive(data));

	const directory = [{ links: [{ href: '/oic/sec/doxm', p: { bm: 1, sec: true, port, 'x.org.iotivity.tls': 0 } }] }];
	plain.on('message', (data, from) =>
		createResponder({ 'oic/res': directory }, datagram => plain.send(datagram, from.port, from.address)).receive(data),
	);

	return {
		port,
		discoveryPort: plain.address().port,
		responder,
		/** @returns {number} Largest number of DTLS records in one received datagram. */
		maxRecords: () => maxRecords,
		/** @returns {Promise<void>} Ends the connection from the side of the appliance. */
		disconnect: () => server.close({ notify: true }),
		async stop() {
			await server.close().catch(() => {});
			plain.close();
		},
	};
}

module.exports = { bind, createResponder, startAppliance };
