'use strict';

/* global describe, it, before, afterEach */

const { expect } = require('chai');
const crypto = require('node:crypto');
const tls = require('node:tls');
const { once } = require('node:events');
const { makeSelfSigned, makeSelfSignedEcdsa } = require('./cert');
const { HANDSHAKE_VARIANTS, isHandshakeRejected, unsupportedReason } = require('./handshakeVariants');
const { OcfTcpClient } = require('./ocfTcpClient');
const { OcfDtlsClient } = require('./ocfDtlsClient');
const { bind, startAppliance } = require('../test/dtlsAppliance');

const UUID = 'ab0b0ac4-aae9-4958-a04d-8ec36fe1b2f9';

describe('handshakeVariants', function () {
	this.timeout(15000);

	/** @type {{ key: string, cert: string }} */
	let rsa;
	/** @type {{ key: string, cert: string }} */
	let ecdsa;
	/** @type {(() => unknown)[]} */
	let cleanup = [];

	before(() => {
		rsa = makeSelfSigned(UUID);
		ecdsa = makeSelfSignedEcdsa(UUID);
	});
	afterEach(async () => {
		for (const fn of cleanup.reverse()) {
			await fn();
		}
		cleanup = [];
	});

	/**
	 * @param {typeof OcfTcpClient | typeof OcfDtlsClient} Client - TCP/TLS or UDP/DTLS.
	 * @param {number} index - Index of the variant.
	 * @param {number} port - Port of the appliance.
	 * @param {object} [opts] - Further options.
	 */
	function connect(Client, index, port, opts) {
		const variant = HANDSHAKE_VARIANTS[index];
		const pem = variant.ecdsa ? ecdsa : rsa;
		const client = new Client({
			host: '127.0.0.1',
			port,
			cert: Buffer.from(pem.cert),
			key: Buffer.from(pem.key),
			variant,
			...opts,
		});
		cleanup.push(() => client.close());
		client.connect();
		return client;
	}

	/**
	 * Result of every variant against a TLS server.
	 *
	 * @param {import('node:tls').TlsOptions} options - Options of the server.
	 * @returns {Promise<string[]>} 'ready' or the error message, by variant.
	 */
	async function tlsResults(options) {
		const server = tls.createServer({
			...ecdsa,
			maxVersion: 'TLSv1.2',
			requestCert: true,
			rejectUnauthorized: false,
			...options,
		});
		server.on('tlsClientError', () => {});
		server.on('secureConnection', socket => socket.on('error', () => {}));
		await new Promise(resolve => {
			server.listen(0, '127.0.0.1', () => resolve(undefined));
		});
		cleanup.push(() => server.close());
		const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
		const results = [];
		for (let i = 0; i < HANDSHAKE_VARIANTS.length; i++) {
			const client = connect(OcfTcpClient, i, port);
			results.push(
				await new Promise(resolve => {
					client.on('ready', () => resolve('ready'));
					client.on('error', error => resolve(error.message));
				}),
			);
		}
		return results;
	}

	it('makes an ECDSA certificate with the identity of the RSA one', () => {
		const a = new crypto.X509Certificate(rsa.cert);
		const b = new crypto.X509Certificate(ecdsa.cert);
		expect(b.publicKey.asymmetricKeyType).to.equal('ec');
		expect(b.verify(b.publicKey)).to.equal(true);
		expect(b.checkPrivateKey(crypto.createPrivateKey(ecdsa.key))).to.equal(true);
		expect(b.subject).to.equal(a.subject).and.contain(`uuid:${UUID}`);
		expect(b.subjectAltName).to.equal(a.subjectAltName);
	});

	it('tries another variant only when the appliance rejected the handshake', () => {
		expect(isHandshakeRejected('TCP/TLS: ... SSL alert number 40')).to.equal(true);
		expect(isHandshakeRejected('port 1: dtls received fatal alert: HandshakeFailure')).to.equal(true);
		expect(isHandshakeRejected('connect ECONNREFUSED 127.0.0.1:1')).to.equal(false);
		expect(isHandshakeRejected('no answer (timeout)')).to.equal(false);
	});

	it('recognizes an appliance that does not accept self-signed certificates', () => {
		for (const message of [
			'UDP/DTLS: port 37533: dtls received fatal alert: UnknownCa, port 49154: no answer (timeout)',
			'ssl3_read_bytes:tlsv1 alert unknown ca:rec_layer_s3.c:918:SSL alert number 48',
		]) {
			expect(unsupportedReason(message)).to.contain('self-signed certificates');
			expect(isHandshakeRejected(message)).to.equal(false);
		}
		expect(unsupportedReason('dtls received fatal alert: HandshakeFailure')).to.equal('');
	});

	it('TLS: recognizes an appliance that requires a pre-shared key', async () => {
		for (const psk of [null, crypto.randomBytes(16)]) {
			const results = await tlsResults({
				key: undefined,
				cert: undefined,
				ciphers: 'ECDHE-PSK-AES128-CBC-SHA256',
				pskCallback: () => psk,
			});
			expect(results.map(r => unsupportedReason(r))).to.deep.equal([
				'',
				'The appliance requires a pre-shared key',
				'',
				'',
				'',
				'',
			]);
			expect(results[0]).to.match(/alert.*\[rejected before the appliance selected a cipher\]$/s);
			expect(isHandshakeRejected(results[1])).to.equal(false);
		}
	});

	it('TLS: connects when only ECDSA client certificates are accepted', async () => {
		const results = await tlsResults({ sigalgs: 'ecdsa_secp256r1_sha256', rejectUnauthorized: true, ca: ecdsa.cert });
		expect(results[3]).to.equal('ready');
		expect(unsupportedReason(results[1])).to.equal('');
		for (const message of [results[0], results[2]]) {
			expect(isHandshakeRejected(message)).to.equal(true);
			expect(message).to.match(
				/\[appliance selected ECDHE-ECDSA-AES128-GCM-SHA256, accepts client signatures: ECDSA\+SHA256\]$/,
			);
		}
	});

	it('TLS: connects when the appliance has none of the default ciphers', async () => {
		const results = await tlsResults({ ciphers: 'ECDHE-ECDSA-AES128-CCM8:@SECLEVEL=0' });
		expect(results.map(r => r === 'ready')).to.deep.equal([false, false, false, false, true, true]);
		expect(results[0]).to.match(/alert.*\[rejected before the appliance selected a cipher\]$/s);
	});

	it('DTLS: connects with a single cipher and an ECDSA certificate', async () => {
		const device = await startAppliance({ 'oic/d': { n: 'x' } }, ecdsa, true);
		cleanup.push(() => device.stop());
		const client = connect(OcfDtlsClient, 5, device.port, { discoveryPort: device.discoveryPort });
		await once(client, 'ready');
		expect((await client.get('oic/d')).data).to.deep.equal({ n: 'x' });
	});

	it('DTLS: offers what the variant says, without an effect on other connections', async () => {
		const offer = async (/** @type {number} */ index) => {
			const socket = await bind();
			cleanup.push(() => socket.close());
			const hello = new Promise(resolve => {
				socket.on('message', data => data[0] === 22 && resolve(data));
			});
			const client = connect(OcfDtlsClient, index, socket.address().port, { discoveryPort: 9 });
			client.on('error', () => {});
			/** @type {Buffer} */
			const data = await hello;
			return data.subarray(13 + 12 + 2 + 32 + 2).toString('hex');
		};
		const offers = await Promise.all([2, 4, 0].map(offer));
		const fragment = '0001000102';
		expect(offers[0]).to.match(/^0002c02b0100/).and.not.contain(fragment);
		expect(offers[1]).to.match(/^0002c02b0100/).and.contain(fragment);
		expect(offers[2]).to.match(/^0004c02bc02f0100/).and.not.contain(fragment);
	});
});
