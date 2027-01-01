'use strict';

/* global describe, it, before, afterEach */

const { expect } = require('chai');
const { once } = require('node:events');
const { makeSelfSigned } = require('./cert');
const { OcfDtlsClient, advertisedPorts, credentialHint, splitRecords, localPort } = require('./ocfDtlsClient');
const { bind, createResponder, startAppliance } = require('../test/dtlsAppliance');

describe('ocfDtlsClient helpers', () => {
	it('reads the DTLS ports from /oic/res', () => {
		const links = [
			{ href: '/oic/res', p: { bm: 1 } },
			{ href: '/oic/sec/doxm', p: { bm: 1, sec: true, port: 49155, 'x.org.iotivity.tls': 0 } },
			{ href: '/a', p: { bm: 1, sec: true, port: 49155 } },
			{ href: '/b', eps: [{ ep: 'coap://1.2.3.4:5683' }, { ep: 'coaps://1.2.3.4:44951' }, { ep: 'coaps+tcp://1.2.3.4:1' }] },
		];
		expect(advertisedPorts([{ links }])).to.deep.equal([49155, 44951]);
		expect(advertisedPorts(null)).to.deep.equal([]);
	});
	it('tells from /oic/sec/doxm which login the appliance expects', () => {
		expect(credentialHint({ sct: 1 })).to.contain('requires a pre-shared key');
		expect(credentialHint({ sct: 8 })).to.contain('accepts certificates');
		expect(credentialHint({ sct: 9 })).to.contain('accepts certificates');
		expect(credentialHint({ sct: 16 })).to.contain('does not report support for certificates');
		expect(credentialHint({})).to.equal('');
		expect(credentialHint(null)).to.equal('');
	});
	it('splits a datagram into its records', () => {
		const record = (/** @type {number} */ n) => Buffer.concat([Buffer.alloc(12), Buffer.from([n]), Buffer.alloc(n, 7)]);
		expect(splitRecords(Buffer.concat([record(3), record(5)])).map(r => r.length)).to.deep.equal([16, 18]);
	});
	it('uses the same local port for an appliance', () => {
		expect(localPort('192.168.1.20')).to.equal(61020);
	});
});

describe('ocfDtlsClient connection', function () {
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
	 * @param {Record<string, unknown>} resources - Representations by path.
	 */
	async function appliance(resources) {
		const device = await startAppliance(resources, pem);
		cleanup.push(() => device.stop());
		return device;
	}

	/**
	 * @param {Record<string, unknown>} opts - Options.
	 */
	function connect(opts) {
		const client = new OcfDtlsClient({
			host: '127.0.0.1',
			port: 1,
			cert: Buffer.from(pem.cert),
			key: Buffer.from(pem.key),
			...opts,
		});
		cleanup.push(() => client.close());
		client.connect();
		return client;
	}

	it('finds the port, reads, writes and observes', async () => {
		const resources = { 'oic/d': { n: 'Dryer' }, 'device/0': { t: 'b'.repeat(3000) }, a: { v: 1 } };
		const device = await appliance(resources);
		const client = connect({ discoveryPort: device.discoveryPort });
		await once(client, 'ready');
		expect(client.port).to.equal(device.port);
		expect(device.maxRecords()).to.equal(1);
		expect((await client.get('oic/d')).data).to.deep.equal({ n: 'Dryer' });
		expect((await client.get('/device/0')).data).to.deep.equal(resources['device/0']);
		expect((await client.post('power/vs/0', { x: 1 })).code).to.equal(0x44);
		await client.observe('a');
		resources.a = { v: 2 };
		const notified = once(client, 'notify');
		device.responder.notify('a');
		expect(await notified).to.deep.equal(['a', { v: 2 }, 0x45]);
	});

	it('reports the end of the connection', async () => {
		const device = await appliance({});
		const client = connect({ discoveryPort: device.discoveryPort });
		await once(client, 'ready');
		const closed = once(client, 'close');
		await device.disconnect();
		await closed;
		expect(client.closed).to.equal(true);
	});

	it('notices an appliance that no longer answers', async () => {
		const device = await appliance({ 'oic/d': {} });
		/** Timers without the long waits */
		const setTimeout = (/** @type {() => void} */ cb, /** @type {number} */ ms) => globalThis.setTimeout(cb, ms >= 4000 ? 300 : ms);
		const client = connect({ discoveryPort: device.discoveryPort, livenessMs: 50 });
		await once(client, 'ready');
		await new Promise(resolve => globalThis.setTimeout(resolve, 400));
		expect(client.closed).to.equal(false);
		/** @type {any} */ (client)._session._setTimeout = setTimeout;
		device.responder.silent = true;
		await once(client, 'close');
	});

	/**
	 * An appliance that rejects every handshake.
	 *
	 * @param {Record<string, unknown>} resources - Further unencrypted representations by path.
	 * @returns {Promise<string>} The error message of the connection.
	 */
	async function rejected(resources) {
		const secure = await bind();
		const plain = await bind();
		cleanup.push(
			() => secure.close(),
			() => plain.close(),
		);
		const { port } = secure.address();
		// DTLS record with the fatal alert handshake_failure (40)
		const alert = Buffer.from('15fefd000000000000000000020228', 'hex');
		secure.on('message', (_data, from) => secure.send(alert, from.port, from.address));
		const directory = [{ links: [{ href: '/oic/sec/doxm', p: { bm: 1, sec: true, port } }] }];
		plain.on('message', (data, from) =>
			createResponder({ 'oic/res': directory, ...resources }, datagram =>
				plain.send(datagram, from.port, from.address),
			).receive(data),
		);
		const client = connect({ port, discoveryPort: plain.address().port });
		const [error] = await once(client, 'error').catch(e => [e]);
		return error.message.replace(String(port), 'PORT');
	}

	it('says that a rejecting appliance requires a pre-shared key', async () => {
		expect(await rejected({ 'oic/sec/doxm': { sct: 1, owned: true } })).to.equal(
			'port PORT: dtls received fatal alert: HandshakeFailure [rejected before the appliance selected a cipher]; the appliance requires a pre-shared key, which is not supported (sct 1)',
		);
	});

	it('reports only the rejection when the appliance does not name its login', async () => {
		expect(await rejected({})).to.equal('port PORT: dtls received fatal alert: HandshakeFailure [rejected before the appliance selected a cipher]');
	});

	it('fails when nothing answers', async () => {
		const silent = await bind();
		cleanup.push(() => silent.close());
		const { port } = silent.address();
		const client = connect({ port, discoveryPort: port, handshakeMs: 300 });
		const [error] = await once(client, 'error').catch(e => [e]);
		expect(error.message).to.equal(`port ${port}: no answer (timeout)`);
	});
});
