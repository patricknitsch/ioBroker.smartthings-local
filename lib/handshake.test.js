'use strict';

/* global describe, it */

const { expect } = require('chai');
const tls = require('node:tls');
const { once } = require('node:events');
const { makeSelfSigned } = require('./cert');
const { isHandshakeRejected, isIssuerRejected, reconnectSeconds } = require('./handshake');
const { OcfTcpClient } = require('./ocfTcpClient');

describe('handshake', () => {
	it('tells a rejected handshake from an appliance that is not reachable', () => {
		expect(isHandshakeRejected('TCP/TLS: ... SSL alert number 40')).to.equal(true);
		expect(isHandshakeRejected('port 1: dtls received fatal alert: HandshakeFailure')).to.equal(true);
		expect(isHandshakeRejected('connect ECONNREFUSED 127.0.0.1:1')).to.equal(false);
		expect(isHandshakeRejected('no answer (timeout)')).to.equal(false);
	});

	it('recognizes an appliance that does not accept self-signed certificates', () => {
		expect(isIssuerRejected('port 37533: dtls received fatal alert: UnknownCa, port 49154: no answer')).to.equal(true);
		expect(isIssuerRejected('tlsv1 alert unknown ca:rec_layer_s3.c:918:SSL alert number 48')).to.equal(true);
		expect(isIssuerRejected('dtls received fatal alert: HandshakeFailure')).to.equal(false);
	});

	it('waits longer after several rejections, never shorter than configured', () => {
		expect([0, 1, 2, 3, 9].map(n => reconnectSeconds(n, 15))).to.deep.equal([15, 15, 15, 600, 600]);
		expect(reconnectSeconds(3, 900)).to.equal(900);
	});

	it('names how far a rejected TLS handshake came', async () => {
		const pem = makeSelfSigned('ab0b0ac4-aae9-4958-a04d-8ec36fe1b2f9');
		const server = tls.createServer({ ...pem, maxVersion: 'TLSv1.2', ciphers: 'ECDHE-RSA-AES128-SHA256' });
		server.on('tlsClientError', () => {});
		await new Promise(resolve => {
			server.listen(0, '127.0.0.1', () => resolve(undefined));
		});
		const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
		const client = new OcfTcpClient({
			host: '127.0.0.1',
			port,
			cert: Buffer.from(pem.cert),
			key: Buffer.from(pem.key),
		});
		client.connect();
		const [error] = await once(client, 'error').catch(e => [e]);
		client.close();
		server.close();
		expect(error.message).to.match(/alert.*\[rejected before the appliance selected a cipher\]$/s);
	});
});
