'use strict';

/*
 * Variants of the TLS/DTLS handshake. Some appliances reject the default one
 * with "handshake failure" without saying why. Every connection attempt after
 * such a rejection uses the next variant, until one works.
 *
 * Temporary: once it is known which variants the appliances need, the others
 * can be removed.
 */

/**
 * @typedef {object} HandshakeVariant
 * @property {string} name - Short description for the log.
 * @property {string[]} [tlsCiphers] - Ciphers for TCP/TLS (OpenSSL names) instead of the default ones.
 * @property {boolean} [singleCipher] - UDP/DTLS: offer only ECDHE-ECDSA-AES128-GCM-SHA256.
 * @property {boolean} [fragment1024] - UDP/DTLS: ask for records of at most 1024 bytes.
 * @property {boolean} [ecdsa] - Use the ECDSA client certificate instead of the RSA one.
 */

const SINGLE = ['ECDHE-ECDSA-AES128-GCM-SHA256'];
/** Ciphers of the OCF specification that the default variant does not offer */
const OTHER = [
	'ECDHE-ECDSA-AES128-CCM8',
	'ECDHE-ECDSA-AES128-CCM',
	'ECDHE-ECDSA-AES128-SHA256',
	'AES128-SHA256',
	'AES256-SHA256',
];

/** @type {HandshakeVariant[]} the first one is the default */
const HANDSHAKE_VARIANTS = [
	{ name: 'default' },
	{ name: 'single cipher', tlsCiphers: SINGLE, singleCipher: true },
	{ name: 'single cipher, ECDSA certificate', tlsCiphers: SINGLE, singleCipher: true, ecdsa: true },
	{
		name: 'other ciphers (TLS) / 1024 byte records (DTLS)',
		tlsCiphers: OTHER,
		singleCipher: true,
		fragment1024: true,
	},
	{
		name: 'other ciphers (TLS) / 1024 byte records (DTLS), ECDSA certificate',
		tlsCiphers: OTHER,
		singleCipher: true,
		fragment1024: true,
		ecdsa: true,
	},
];

/**
 * Whether the appliance does not accept the issuer of the client certificate
 * (alert "unknown CA"). All variants use a self-signed one.
 *
 * @param {string} message - Error message of the connection.
 * @returns {boolean} True when the appliance cannot be used with this adapter.
 */
function isIssuerRejected(message) {
	return /unknown ?ca\b/i.test(message);
}

/**
 * Whether the appliance answered, but the handshake failed. An appliance that
 * is switched off or not reachable is no reason to try another variant.
 *
 * @param {string} message - Error message of the connection.
 * @returns {boolean} True when another variant may help.
 */
function isHandshakeRejected(message) {
	return /\balert\b|CertificateRequest/i.test(message) && !isIssuerRejected(message);
}

/**
 * How far the handshake came, for the error message.
 *
 * @param {string | undefined} cipher - Cipher the appliance selected.
 * @param {string[]} signatures - Signatures it accepts from the client certificate.
 * @returns {string} The text.
 */
function handshakeStage(cipher, signatures) {
	if (!cipher) {
		return '[rejected before the appliance selected a cipher]';
	}
	return `[appliance selected ${cipher}, accepts client signatures: ${signatures.join(', ') || 'none requested'}]`;
}

module.exports = { HANDSHAKE_VARIANTS, isIssuerRejected, isHandshakeRejected, handshakeStage };
