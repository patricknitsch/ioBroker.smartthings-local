'use strict';

/* global describe, it, before, afterEach */

const { expect } = require('chai');
const tls = require('node:tls');
const { once } = require('node:events');
const cbor = require('cbor');
const { makeSelfSigned } = require('./cert');
const { OcfClient } = require('./ocfClient');
const { encodeTcp, tryParseTcp } = require('./ocfTcpClient');
const { bind, startAppliance } = require('../test/dtlsAppliance');

describe('ocfClient', function () {
	this.timeout(15000);

	/** @type {{ key: string, cert: string }} */
	let pem;
	/** @type {(() => unknown)[]} */
	let cleanup = [];

	before(() => {
		pem = makeSelfSigned('ab0b0ac4-aae9-4958-a04d-8ec36fe1b2f9');
	});
	afterEach(async () => {
		for (const fn of cleanup.reverse()) {
			await fn();
		}
		cleanup = [];
	});

	/**
	 * @param {any} opts - Options.
	 */
	function connect(opts) {
		const client = new OcfClient({
			host: '127.0.0.1',
			cert: Buffer.from(pem.cert),
			key: Buffer.from(pem.key),
			...opts,
		});
		cleanup.push(() => client.close());
		client.connect();
		return client;
	}

	it('uses TCP/TLS when the appliance offers it', async () => {
		const server = tls.createServer({ ...pem, requestCert: true, rejectUnauthorized: false }, socket => {
			socket.on('error', () => {});
			socket.on('data', data => {
				for (let r; (r = tryParseTcp(data)); data = data.subarray(r.consumed)) {
					if (r.frame.code === 1) {
						socket.write(encodeTcp({ code: 0x45, token: r.frame.token, payload: cbor.encode({ n: 'x' }) }));
					}
				}
			});
		});
		await new Promise(resolve => {
			server.listen(0, '127.0.0.1', () => resolve(undefined));
		});
		cleanup.push(() => server.close());
		const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
		const client = connect({ port, protocol: 'auto' });
		await once(client, 'ready');
		expect(client.protocol).to.equal('tcp');
		expect((await client.get('oic/d')).data).to.deep.equal({ n: 'x' });
	});

	it('falls back to UDP/DTLS without TCP/TLS', async () => {
		const device = await startAppliance({ 'oic/d': { n: 'x' } }, pem);
		cleanup.push(() => device.stop());
		const client = connect({ port: device.port, protocol: 'auto', discoveryPort: device.discoveryPort });
		await once(client, 'ready');
		expect(client.protocol).to.equal('udp');
		expect(client.port).to.equal(device.port);
		expect((await client.get('oic/d')).data).to.deep.equal({ n: 'x' });
	});

	it('reports both errors, but does not try UDP/DTLS with a fixed protocol', async () => {
		const silent = await bind();
		cleanup.push(() => silent.close());
		const { port } = silent.address();
		const opts = { port, discoveryPort: port, handshakeMs: 300 };
		const [both] = await once(connect({ ...opts, protocol: 'auto' }), 'error').catch(e => [e]);
		expect(both.message).to.match(/^TCP\/TLS: .*ECONNREFUSED.*; UDP\/DTLS: port \d+: no answer/);
		const [tcp] = await once(connect({ ...opts, protocol: 'tcp' }), 'error').catch(e => [e]);
		expect(tcp.message).to.include('ECONNREFUSED').and.not.include('UDP');
	});
});
