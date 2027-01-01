'use strict';

/*
 * Self-signed client certificate for the local OCF/TLS connection.
 *
 * The Samsung appliances authorize a client by the OCF identity in the client
 * certificate subject (OU=uuid:<UUID> / CN=urn:uuid:<UUID>); the signature,
 * chain and key type are not validated by the device. We therefore generate a
 * plain self-signed RSA certificate once and reuse it. Generation uses
 * node-forge (pure JavaScript) so no openssl binary is required.
 */

const fs = require('node:fs');
const path = require('node:path');
const forge = require('node-forge');

/**
 * Build a self-signed RSA client certificate carrying the given OCF UUID.
 *
 * @param {string} uuid - OCF device/client UUID to embed in subject and SAN.
 * @returns {{ key: string, cert: string }} PEM strings.
 */
function makeSelfSigned(uuid) {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = '01';
	cert.validity.notBefore = new Date();
	cert.validity.notAfter = new Date();
	cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 10);

	const attrs = [
		{ shortName: 'OU', value: `uuid:${uuid}` },
		{ shortName: 'CN', value: `urn:uuid:${uuid}` },
	];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: 'basicConstraints', cA: false },
		{ name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
		{ name: 'extKeyUsage', clientAuth: true, serverAuth: true },
		{
			name: 'subjectAltName',
			altNames: [
				{ type: 6, value: `urn:uuid:${uuid}` },
				{ type: 6, value: `uri:uuid:${uuid}` },
				{ type: 6, value: `uuid:${uuid}` },
				{ type: 2, value: uuid },
			],
		},
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());

	return {
		key: forge.pki.privateKeyToPem(keys.privateKey),
		cert: forge.pki.certificateToPem(cert),
	};
}

/**
 * Load the stored client certificate, creating it on first use.
 *
 * @param {string} dir - Directory to store client.key / client.pem in.
 * @param {string} uuid - OCF UUID to embed when creating a new certificate.
 * @returns {{ key: Buffer, cert: Buffer, created: boolean }} PEM buffers and a
 *   flag that is true when a new certificate was generated.
 */
function loadOrCreate(dir, uuid) {
	const keyPath = path.join(dir, 'client.key');
	const certPath = path.join(dir, 'client.pem');
	if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
		return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath), created: false };
	}
	fs.mkdirSync(dir, { recursive: true });
	const { key, cert } = makeSelfSigned(uuid);
	fs.writeFileSync(keyPath, key, { mode: 0o600 });
	fs.writeFileSync(certPath, cert);
	return { key: Buffer.from(key), cert: Buffer.from(cert), created: true };
}

module.exports = { loadOrCreate, makeSelfSigned };
