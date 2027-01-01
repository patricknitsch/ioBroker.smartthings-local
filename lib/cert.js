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

const crypto = require('node:crypto');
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
 * Build the same certificate with an ECDSA key (P-256) instead of an RSA key.
 * node-forge cannot do that itself: the key and the signature are replaced.
 *
 * @param {string} uuid - OCF device/client UUID to embed in subject and SAN.
 * @returns {{ key: string, cert: string }} PEM strings.
 */
function makeSelfSignedEcdsa(uuid) {
	const { asn1, pki } = forge;
	const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const template = pki.certificateToAsn1(pki.certificateFromPem(makeSelfSigned(uuid).cert));
	const [tbs] = /** @type {import('node-forge').asn1.Asn1[]} */ (template.value);
	const algorithm = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
		asn1.create(
			asn1.Class.UNIVERSAL,
			asn1.Type.OID,
			false,
			asn1.oidToDer('1.2.840.10045.4.3.2').getBytes(), // ecdsa-with-SHA256
		),
	]);
	// TBSCertificate: version, serial, signature, issuer, validity, subject, public key, extensions
	const fields = /** @type {import('node-forge').asn1.Asn1[]} */ (tbs.value);
	fields[2] = algorithm;
	fields[6] = asn1.fromDer(publicKey.export({ type: 'spki', format: 'der' }).toString('binary'));
	const signature = crypto.sign('sha256', Buffer.from(asn1.toDer(tbs).getBytes(), 'binary'), privateKey);
	const cert = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
		tbs,
		algorithm,
		asn1.create(asn1.Class.UNIVERSAL, asn1.Type.BITSTRING, false, `\0${signature.toString('binary')}`),
	]);
	return {
		key: String(privateKey.export({ type: 'pkcs8', format: 'pem' })),
		cert: forge.pem.encode({ type: 'CERTIFICATE', body: asn1.toDer(cert).getBytes() }),
	};
}

/**
 * Load the stored client certificate, creating it on first use.
 *
 * @param {string} dir - Directory to store client.key / client.pem in.
 * @param {string} uuid - OCF UUID to embed when creating a new certificate.
 * @param {boolean} [ecdsa] - The certificate with the ECDSA key (client-ecdsa.key / client-ecdsa.pem).
 * @returns {{ key: Buffer, cert: Buffer, created: boolean }} PEM buffers and a
 *   flag that is true when a new certificate was generated.
 */
function loadOrCreate(dir, uuid, ecdsa) {
	const name = ecdsa ? 'client-ecdsa' : 'client';
	const keyPath = path.join(dir, `${name}.key`);
	const certPath = path.join(dir, `${name}.pem`);
	if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
		return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath), created: false };
	}
	fs.mkdirSync(dir, { recursive: true });
	const { key, cert } = ecdsa ? makeSelfSignedEcdsa(uuid) : makeSelfSigned(uuid);
	fs.writeFileSync(keyPath, key, { mode: 0o600 });
	fs.writeFileSync(certPath, cert);
	return { key: Buffer.from(key), cert: Buffer.from(cert), created: true };
}

module.exports = { loadOrCreate, makeSelfSigned, makeSelfSignedEcdsa };
