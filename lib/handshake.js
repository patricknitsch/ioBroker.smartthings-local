'use strict';

/*
 * What a failed TLS/DTLS handshake says about the appliance, and how long to
 * wait before the next attempt.
 */

/** After this many rejections in a row the adapter waits longer. */
const MAX_REJECTIONS = 3;
/** Seconds to wait then: constant attempts could keep a blocked appliance blocked. */
const REJECTED_WAIT_SECONDS = 600;

/**
 * Whether the appliance answered, but rejected the handshake. An appliance
 * that is switched off or not reachable does not count.
 *
 * @param {string} message - Error message of the connection.
 * @returns {boolean} True when the appliance rejected the handshake.
 */
function isHandshakeRejected(message) {
	return /\balert\b/i.test(message);
}

/**
 * Whether the appliance does not accept the issuer of the client certificate
 * (alert "unknown CA"); the one of the adapter is self-signed.
 *
 * @param {string} message - Error message of the connection.
 * @returns {boolean} True when the appliance cannot be used with this adapter.
 */
function isIssuerRejected(message) {
	return /unknown ?ca\b/i.test(message);
}

/**
 * Time until the next connection attempt.
 *
 * @param {number} rejections - Rejected handshakes in a row.
 * @param {number} seconds - The configured reconnect interval.
 * @returns {number} Seconds to wait.
 */
function reconnectSeconds(rejections, seconds) {
	return rejections >= MAX_REJECTIONS ? Math.max(seconds, REJECTED_WAIT_SECONDS) : seconds;
}

/**
 * How far the handshake came, for the error message.
 *
 * @param {string | undefined} cipher - Cipher the appliance selected.
 * @returns {string} The text.
 */
function handshakeStage(cipher) {
	return cipher ? `[appliance selected ${cipher}]` : '[rejected before the appliance selected a cipher]';
}

module.exports = {
	MAX_REJECTIONS,
	REJECTED_WAIT_SECONDS,
	isHandshakeRejected,
	isIssuerRejected,
	reconnectSeconds,
	handshakeStage,
};
