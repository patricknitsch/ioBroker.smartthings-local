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
 * @property {boolean} [pskTest] - TCP/TLS: offer a random pre-shared key. It cannot connect, but only an
 *   appliance that requires such a key selects the cipher.
 * @property {boolean} [singleCipher] - UDP/DTLS: offer only ECDHE-ECDSA-AES128-GCM-SHA256.
 * @property {boolean} [fragment1024] - UDP/DTLS: ask for records of at most 1024 bytes.
 * @property {boolean} [ecdsa] - Use the ECDSA client certificate instead of the RSA one.
 */

/** The only cipher with a pre-shared key that the appliances use */
const PSK_CIPHER = 'ECDHE-PSK-AES128-CBC-SHA256';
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
	{ name: 'test for a pre-shared key (TLS)', tlsCiphers: [PSK_CIPHER], pskTest: true },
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
 * Why the appliance cannot be used with this adapter, whatever the variant.
 *
 * @param {string} message - Error message of the connection.
 * @returns {string} The reason, empty when another variant may work.
 */
function unsupportedReason(message) {
	if (message.includes(`appliance selected ${PSK_CIPHER}`)) {
		return 'The appliance requires a pre-shared key';
	}
	if (/unknown ?ca\b/i.test(message)) {
		return 'The appliance does not accept self-signed certificates';
	}
	return '';
}

/**
 * Whether the appliance answered, but the handshake failed. An appliance that
 * is switched off or not reachable is no reason to try another variant.
 *
 * @param {string} message - Error message of the connection.
 * @returns {boolean} True when another variant may help.
 */
function isHandshakeRejected(message) {
	return /\balert\b|CertificateRequest/i.test(message) && !unsupportedReason(message);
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

module.exports = { HANDSHAKE_VARIANTS, unsupportedReason, isHandshakeRejected, handshakeStage };
