'use strict';

/*
 * Helpers for the optional "resource dump" debug mode.
 *
 * Samsung appliances do not reliably advertise their functional resources in
 * /oic/res, and the writable local commands differ per model. To add support
 * for more functions (e.g. start/power), the raw resources of a real device
 * are needed. When the debug mode is on, the adapter GETs every path this
 * module lists and logs the raw representation, so a user can report it.
 */

/** OCF device / platform / discovery meta resources, read first. */
const META_PATHS = ['oic/d', 'oic/p', 'oic/res', 'oic/mnt', 'oic/con'];

/**
 * Candidate functional resource paths commonly seen on Samsung appliances.
 * Probing a path that does not exist simply logs "not available", which is
 * itself useful information, so the list may be broader than any one model.
 */
const CANDIDATE_PATHS = [
	'operational/state/vs/0',
	'washer/vs/0',
	'kidslock/vs/0',
	'power/vs/0',
	'course/vs/0',
	'information/vs/0',
	'mode/vs/0',
	'remote/control/vs/0',
	'detergent/vs/0',
	'softener/vs/0',
	'energy/consumption/vs/0',
	'energy/vs/0',
	'temperature/vs/0',
	'water/vs/0',
	'spin/vs/0',
	'rinse/vs/0',
	'progress/vs/0',
	'door/vs/0',
	'audio/vs/0',
	'payload/vs/0',
	'hass/state/vs/0',
	'hass/command/vs/0',
];

/**
 * Normalize an OCF path for client.get: drop a leading slash and whitespace.
 *
 * @param {unknown} path - A path or href, possibly with a leading slash.
 * @returns {string} The normalized path, or '' when the input is unusable.
 */
function normalizePath(path) {
	if (typeof path !== 'string') {
		return '';
	}
	return path.trim().replace(/^\/+/, '');
}

/**
 * Build the ordered, de-duplicated list of resource paths to dump: the meta
 * resources, the hrefs discovered in /oic/res, the mapped resources of the
 * recognized device type, and the candidate paths.
 *
 * @param {unknown} resLinks - The links array of /oic/res (if any).
 * @param {import('./deviceTypes').DeviceTypeDef | null} [deviceType] - The recognized device type.
 * @returns {string[]} The paths to GET, without a leading slash.
 */
function collectDumpPaths(resLinks, deviceType) {
	/** @type {string[]} */
	const paths = [];
	const seen = new Set();
	/** @param {unknown} p - Path to add. */
	const add = p => {
		const n = normalizePath(p);
		if (n && !seen.has(n)) {
			seen.add(n);
			paths.push(n);
		}
	};

	for (const p of META_PATHS) {
		add(p);
	}
	if (Array.isArray(resLinks)) {
		for (const link of resLinks) {
			if (!link || typeof link !== 'object') {
				continue;
			}
			// A link may carry an href directly, or be a collection ({di, links: [...]})
			// as /oic/res returns it; descend into the nested links in that case.
			add(/** @type {any} */ (link).href);
			const nested = /** @type {any} */ (link).links;
			if (Array.isArray(nested)) {
				for (const inner of nested) {
					if (inner && typeof inner === 'object') {
						add(/** @type {any} */ (inner).href);
					}
				}
			}
		}
	}
	if (deviceType && Array.isArray(deviceType.resources)) {
		for (const r of deviceType.resources) {
			add(r.path);
		}
	}
	for (const p of CANDIDATE_PATHS) {
		add(p);
	}
	return paths;
}

module.exports = { META_PATHS, CANDIDATE_PATHS, normalizePath, collectDumpPaths };
