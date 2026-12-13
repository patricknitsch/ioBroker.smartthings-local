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
	// Control and notification resources confirmed on real Samsung laundry
	// boards (see the LocalThings project): machine state, course selection,
	// remote-control (Smart Control) status, the live course list, the
	// "why did it not start" reason, alarms, and the model-setting flags.
	'remotectrl/0',
	'remotectrl/vs/0',
	'wm/editcourse/vs/0',
	'wm/jobbeginingstatus/vs/0',
	'wm/setinfo/vs/0',
	'wm/personalcourse/vs/0',
	'alarms/vs/0',
	'st/washercourse/vs/0',
	'kidslock/0',
	'power/0',
];

/** Samsung vendor property prefix on OCF resource representations. */
const PREFIX = 'x.com.samsung.da.';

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
 * @param {import('./deviceTypes/shared').DeviceTypeDef | null} [deviceType] - The recognized device type.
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

/**
 * Split a concatenated hex string into two-character pairs. A trailing odd
 * character is dropped, matching how the device encodes these lists.
 *
 * @param {unknown} codes - A hex string such as "1C1D21".
 * @returns {string[]} The two-character pairs, e.g. ['1C', '1D', '21'].
 */
function hexPairs(codes) {
	if (typeof codes !== 'string') {
		return [];
	}
	const out = [];
	for (let i = 0; i + 2 <= codes.length; i += 2) {
		out.push(codes.slice(i, i + 2));
	}
	return out;
}

/**
 * Read a `<prefix>_<value>` token out of an `x.com.samsung.da.options` array
 * and return its value. The device merges such tokens by prefix, so this is
 * how the selected course and every other option is read.
 *
 * @param {unknown} options - The options array of a resource representation.
 * @param {string} prefix - The token prefix, e.g. "Course".
 * @returns {string | null} The value after the first underscore, or null.
 */
function optionValue(options, prefix) {
	if (!Array.isArray(options)) {
		return null;
	}
	for (const o of options) {
		if (typeof o === 'string' && o.startsWith(`${prefix}_`)) {
			return o.slice(prefix.length + 1);
		}
	}
	return null;
}

/**
 * Parse the device's live course list into course codes.
 *
 * @param {unknown} raw - The `x.com.samsung.da.editCourseList` value, e.g. "EditCourseList_1C1D21".
 * @returns {string[]} The course hex codes, e.g. ['1C', '1D', '21'].
 */
function parseEditCourseList(raw) {
	if (typeof raw !== 'string') {
		return [];
	}
	const underscore = raw.indexOf('_');
	if (underscore < 0) {
		return [];
	}
	return hexPairs(raw.slice(underscore + 1));
}

/**
 * Decide whether remote control (Smart Control) is enabled, from either the
 * OCF-standard resource (`/remotectrl/0`, boolean `value`) or the Samsung
 * vendor fallback (`/remotectrl/vs/0`, `x.com.samsung.da.remoteControlEnabled`).
 *
 * @param {unknown} generic - The `/remotectrl/0` representation (if any).
 * @param {unknown} vs - The `/remotectrl/vs/0` representation (if any).
 * @returns {boolean | null} True/false when known, null when neither reports it.
 */
function remoteControlOn(generic, vs) {
	if (generic && typeof generic === 'object' && 'value' in /** @type {any} */ (generic)) {
		return Boolean(/** @type {any} */ (generic).value);
	}
	if (vs && typeof vs === 'object') {
		const v = /** @type {any} */ (vs)[`${PREFIX}remoteControlEnabled`];
		if (v !== undefined) {
			return String(v).toLowerCase() === 'true';
		}
	}
	return null;
}

module.exports = {
	META_PATHS,
	CANDIDATE_PATHS,
	PREFIX,
	normalizePath,
	collectDumpPaths,
	hexPairs,
	optionValue,
	parseEditCourseList,
	remoteControlOn,
};
