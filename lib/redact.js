'use strict';

/*
 * Removes private data from a device report before it leaves the installation:
 * a report is meant to be posted in a public issue. The representations mix
 * the appliance state with serial numbers, MAC addresses, the Wi-Fi name and
 * account data. New device types bring unknown fields, so everything is matched
 * by key name or by the shape of the value, not by known resources.
 *
 * The key lists follow the diagnostics download of the LocalThings project (MIT).
 */

const REDACTED = '**REDACTED**';

/** Parts of key names whose value is private ("machine..." is not a MAC). */
const SENSITIVE_PART =
	/mac(?!hine)|serial|token|login|account|email|userid|(?<!sub)deviceid|uuid|duid|tglogid|password|secret|ssolist|tvtomobile|ssid|latitude|longitude|pincode|userprofile|code_challenge/;

/** Whole last segments of key names (after "." or "_") whose value is private. */
const SENSITIVE_LAST_SEGMENT = /(?:^|[._])(?:udn|sn|dsn|city|zipcode|ipv4|ipv6|hubeui)$/;

/** Whole key names whose value is private, e.g. "n", the name the owner gave the device. */
const SENSITIVE_KEYS = new Set([
	'n',
	'tnn',
	'cd',
	'nick',
	'ip',
	'locn',
	'groupname',
	'mastername',
	'masterdi',
	'x.com.samsung.networkaudio.name',
	'x.com.samsung.rmd',
	'x.com.samsung.provisioning.sessionid',
	'x.com.samsung.provisioning.laststatus',
	'x.com.samsung.devicelog.connectioninfo',
]);

/** Keys of identifiers that may be repeated inside other values. */
const IDENTIFIER_PART = /mac(?!hine)|serial|(?<!sub)deviceid|duid/;

const MAC = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi;
const EMAIL = /[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi;
const PRIVATE_IPV4 =
	/\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/g;
const BRACKETED_IPV6 = /\[[0-9a-f:]*:[0-9a-f:.]*(?:%[^\]]*)?\]/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * Whether the value of a key is private.
 *
 * @param {string} key - Property key of a representation.
 * @returns {boolean} True when the value must not be published.
 */
function isSensitiveKey(key) {
	if (key.startsWith('/')) {
		return false; // the path of a resource, not a property
	}
	const k = key.toLowerCase();
	return SENSITIVE_KEYS.has(k) || SENSITIVE_LAST_SEGMENT.test(k) || SENSITIVE_PART.test(k);
}

/**
 * Whether a value under a private key says nothing private (not set, a flag).
 *
 * @param {unknown} value - The value.
 * @returns {boolean} True when the value can stay.
 */
function isHarmless(value) {
	return value === null || value === undefined || value === '' || typeof value === 'boolean';
}

/**
 * Parse a string that holds an embedded JSON object or array.
 *
 * @param {string} text - The string value.
 * @returns {object | null} The parsed value, or null when it is no embedded JSON.
 */
function parseEmbedded(text) {
	if (!/^\s*[{[]/.test(text)) {
		return null;
	}
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/**
 * Collect the identifiers of the device (serial number, MAC, ...), so they are
 * also found where they are repeated inside another value. Placeholders such as
 * "0000000000" are left out, they would match harmless values.
 *
 * @param {unknown} value - Any decoded value.
 * @param {Set<string>} found - Receives the identifiers.
 */
function collectIdentifiers(value, found) {
	if (typeof value === 'string') {
		collectIdentifiers(parseEmbedded(value), found);
	} else if (Array.isArray(value)) {
		value.forEach(v => collectIdentifiers(v, found));
	} else if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
		for (const [key, v] of Object.entries(value)) {
			if (typeof v === 'string' && IDENTIFIER_PART.test(key.toLowerCase())) {
				if (v.length >= 8 && /\d/.test(v) && new Set(v).size >= 4) {
					found.add(v);
				}
			} else {
				collectIdentifiers(v, found);
			}
		}
	}
}

/**
 * Copy a decoded value without private data, in a form JSON can hold (CBOR also
 * has binary values and big integers). Each UUID becomes a stable placeholder,
 * so it stays visible which ones are the same. The result does not change when
 * it is redacted again.
 *
 * @param {unknown} input - Any decoded value, usually the resources of a report.
 * @returns {any} The copy without private data.
 */
function redact(input) {
	/** @type {Set<string>} */
	const identifiers = new Set();
	collectIdentifiers(input, identifiers);
	/** @type {Map<string, string>} */
	const uuids = new Map();

	/**
	 * @param {string} text - A plain string or key.
	 * @returns {string} The string without private parts.
	 */
	const cleanText = text => {
		let out = text;
		for (const id of identifiers) {
			out = out.replaceAll(id, REDACTED);
		}
		return out
			.replace(UUID, uuid => {
				const id = uuid.toLowerCase();
				if (!uuids.has(id)) {
					uuids.set(id, `UUID-${uuids.size + 1}`);
				}
				return /** @type {string} */ (uuids.get(id));
			})
			.replace(MAC, REDACTED)
			.replace(EMAIL, REDACTED)
			.replace(PRIVATE_IPV4, REDACTED)
			.replace(BRACKETED_IPV6, REDACTED);
	};

	/**
	 * @param {unknown} value - Any decoded value.
	 * @returns {any} The copy.
	 */
	const walk = value => {
		if (typeof value === 'string') {
			const embedded = parseEmbedded(value);
			if (embedded) {
				const before = JSON.stringify(embedded);
				const after = JSON.stringify(walk(embedded));
				return before === after ? value : after;
			}
			return cleanText(value);
		}
		if (typeof value === 'bigint') {
			return value.toString();
		}
		if (value === undefined) {
			return null;
		}
		if (Buffer.isBuffer(value)) {
			// Binary content cannot be checked for private data; its size is enough.
			return `<binary, ${value.length} bytes>`;
		}
		if (Array.isArray(value)) {
			return value.map(walk);
		}
		if (value instanceof Map) {
			return walk(Object.fromEntries(value));
		}
		if (value && typeof value === 'object') {
			/** @type {Record<string, any>} */
			const out = {};
			for (const [key, v] of Object.entries(value)) {
				out[cleanText(key)] = isSensitiveKey(key) && !isHarmless(v) ? REDACTED : walk(v);
			}
			return out;
		}
		return value;
	};
	return walk(input);
}

module.exports = { REDACTED, isSensitiveKey, redact };
