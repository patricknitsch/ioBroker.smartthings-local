'use strict';

/*
 * Per device-type resource maps.
 *
 * Samsung appliances do not advertise their functional resources in /oic/res;
 * the paths are known per device family. Each map lists the resources to read
 * and observe, the ioBroker channel they live under, and metadata for the
 * properties (role, type, whether writable, and the companion "supported" list
 * that provides the allowed values for a writable property).
 *
 * The property keys are the raw CBOR keys reported by the device
 * (x.com.samsung.da.*). Any property not described here is still created as a
 * read-only state (strings as role "text", arrays/objects as role "json").
 */

const PREFIX = 'x.com.samsung.da.';

/**
 * Display names of the object-tree groups. Each resource belongs to one group,
 * which becomes a folder between the device and the resource channel:
 * `<device>.<group>.<channel>.<state>`.
 *
 * @type {Record<string, ioBroker.StringOrTranslated>}
 */
const GROUPS = {
	sensors: { en: 'Sensors', de: 'Sensoren' },
	config: { en: 'Configuration', de: 'Konfiguration' },
	control: { en: 'Control', de: 'Steuerung' },
	diagnostics: { en: 'Diagnostics', de: 'Diagnose' },
};

/**
 * German display names of the washer programs of the Table_02 course family
 * (device type DA_WM_TP2). The device reports the selected program as a
 * two-character hex code in its `x.com.samsung.da.options` array; this maps
 * each code to a readable name. A code not listed here is shown raw.
 *
 * @type {Record<string, string>}
 */
const WASHER_COURSES_TABLE_02 = {
	'1B': 'Baumwolle',
	'1C': 'Eco 40-60',
	'1E': "Schnelle Wäsche 15'",
	'1F': 'Kaltwäsche Intensiv',
	20: 'Hygiene-Dampf',
	21: 'Buntwäsche',
	22: 'Wolle',
	23: 'Outdoor',
	24: 'Bettwäsche',
	25: 'Pflegeleicht',
	26: 'Feinwäsche',
	27: 'Spülen + Schleudern',
	28: 'Abpumpen + Schleudern',
	'2A': 'Jeans',
	'2D': 'Super Leise',
	'2E': 'Babypflege',
	'2F': 'Sportkleidung',
	30: 'Bewölkter Tag',
	32: 'Hemden',
	33: 'Handtücher',
	34: 'Mischwäsche',
	'3A': 'Trommelreinigung',
};

/**
 * @typedef {object} PropMeta
 * @property {string} id - ioBroker state id (leaf).
 * @property {string} role - ioBroker state role.
 * @property {('string'|'number'|'boolean'|'mixed')} type - State value type.
 * @property {string} [unit] - Optional unit.
 * @property {boolean} [write] - Whether the property is writable (POST).
 * @property {string} [supported] - Key of the companion "supported values" list.
 * @property {string[]} [states] - Static allowed values, when the device sends no "supported" list.
 * @property {Record<string, string>} [stateLabels] - Explicit value->label map for `common.states`.
 * @property {string} [readToken] - Read the value as `<readToken>_<value>` out of an options array.
 * @property {string} [writeToken] - Write the value wrapped as `["<writeToken>_<value>"]` into the key.
 */

/**
 * @typedef {object} ResourceDef
 * @property {string} path - OCF resource path (e.g. "operational/state/vs/0").
 * @property {string} channel - ioBroker channel id for this resource.
 * @property {keyof typeof GROUPS} group - Object-tree group this resource lives in.
 * @property {Record<string, PropMeta>} [props] - Known property metadata.
 * @property {boolean} [onlyKnownProps] - Create states only for keys listed in `props`.
 */

/**
 * @typedef {object} DeviceTypeDef
 * @property {string} id - Internal id.
 * @property {string} name - Human readable name.
 * @property {ResourceDef[]} resources - Resources to read and observe.
 */

/** @type {DeviceTypeDef} */
const washer = {
	id: 'washer',
	name: 'Washer',
	resources: [
		{
			path: 'operational/state/vs/0',
			channel: 'operationalState',
			group: 'sensors',
			props: {
				// Writable: this is the OCF field that start/pause/stop write to
				// (Run / Pause / Ready). Writing it needs Smart Control enabled.
				[`${PREFIX}state`]: { id: 'state', role: 'text', type: 'string', write: true },
				[`${PREFIX}remainingTime`]: { id: 'remainingTime', role: 'text', type: 'string' },
				[`${PREFIX}progressPercentage`]: { id: 'progressPercentage', role: 'value', type: 'number', unit: '%' },
				[`${PREFIX}progress`]: { id: 'progress', role: 'text', type: 'string' },
				[`${PREFIX}delayEndTime`]: { id: 'delayEndTime', role: 'text', type: 'string' },
			},
		},
		{
			path: 'washer/vs/0',
			channel: 'washer',
			group: 'config',
			props: {
				[`${PREFIX}waterTemperature`]: {
					id: 'waterTemperature',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedWaterTemperature`,
				},
				[`${PREFIX}spinLevel`]: {
					id: 'spinLevel',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSpinLevel`,
				},
				[`${PREFIX}rinseCycles`]: {
					id: 'rinseCycles',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedRinseCycles`,
				},
			},
		},
		{
			path: 'kidslock/vs/0',
			channel: 'kidsLock',
			group: 'sensors',
			props: {
				[`${PREFIX}kidsLock`]: { id: 'kidsLock', role: 'text', type: 'string' },
			},
		},
		{
			path: 'power/vs/0',
			channel: 'power',
			group: 'sensors',
			props: {
				[`${PREFIX}power`]: {
					id: 'power',
					role: 'switch.power',
					type: 'string',
					write: true,
					states: ['On', 'Off'],
				},
			},
		},
		{
			path: 'energy/consumption/vs/0',
			channel: 'energy',
			group: 'sensors',
			props: {
				[`${PREFIX}instantaneousPower`]: {
					id: 'instantaneousPower',
					role: 'value.power',
					type: 'number',
					unit: 'W',
				},
				[`${PREFIX}cumulativePower`]: {
					id: 'cumulativePower',
					role: 'value.power.consumption',
					type: 'number',
					unit: 'Wh',
				},
			},
		},
		{
			// Program selection. The selected program rides in the options array
			// as a "Course_<hex>" token; reading and writing both go through it.
			path: 'course/vs/0',
			channel: 'course',
			group: 'control',
			onlyKnownProps: true,
			props: {
				[`${PREFIX}options`]: {
					id: 'program',
					role: 'text',
					type: 'string',
					write: true,
					readToken: 'Course',
					writeToken: 'Course',
					stateLabels: WASHER_COURSES_TABLE_02,
				},
			},
		},
		{
			// Remote control (Smart Control) status. Start/pause/stop are only
			// accepted while this is on; the adapter reads it to gate those writes.
			path: 'remotectrl/0',
			channel: 'remoteControl',
			group: 'diagnostics',
			onlyKnownProps: true,
			props: {
				value: { id: 'value', role: 'indicator', type: 'boolean' },
			},
		},
		{
			path: 'information/vs/0',
			channel: 'information',
			group: 'diagnostics',
		},
	],
};

/** @type {Record<string, DeviceTypeDef>} */
const BY_RT = {
	'oic.d.washer': washer,
};

/**
 * Top-level channel segments directly under a device that are leftovers of the
 * old flat object tree. Resources used to live directly under the device (e.g.
 * `<device>.washer`); they now sit under a group folder. Anything directly below
 * the device that is neither the `info` channel nor a known group folder is such
 * a leftover.
 *
 * @param {string} base - Full device id (e.g. "smartthings-local.0.washer").
 * @param {string[]} ids - Full object ids under the device.
 * @returns {string[]} The leftover segments to remove (deduplicated).
 */
function legacyChannelSegments(base, ids) {
	const keep = new Set(['info', ...Object.keys(GROUPS)]);
	/** @type {Set<string>} */
	const legacy = new Set();
	for (const id of ids) {
		if (!id.startsWith(`${base}.`)) {
			continue;
		}
		const segment = id.slice(base.length + 1).split('.')[0];
		if (segment && !keep.has(segment)) {
			legacy.add(segment);
		}
	}
	return [...legacy];
}

/** OCF resource path whose writes require Smart Control (remote control). */
const OPERATIONAL_PATH = 'operational/state/vs/0';

/**
 * Read a `<prefix>_<value>` token out of an options array and return its value.
 *
 * @param {unknown} options - The options array of a resource representation.
 * @param {string} prefix - The token prefix, e.g. "Course".
 * @returns {string | null} The value after the first underscore, or null.
 */
function optionTokenValue(options, prefix) {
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
 * The value to store in a state for a raw device value, applying a `readToken`
 * (extract a token from an options array) when the property defines one.
 *
 * @param {PropMeta | undefined} meta - Property metadata.
 * @param {unknown} rawValue - The raw value reported by the device.
 * @returns {unknown} The value to store (may be null when the token is absent).
 */
function readPropValue(meta, rawValue) {
	if (meta && meta.readToken) {
		return optionTokenValue(rawValue, meta.readToken);
	}
	return rawValue;
}

/**
 * Build the CBOR body to POST for a write. A property with a `writeToken`
 * wraps the value as a single `"<token>_<value>"` entry in an array (how the
 * device takes an options write); otherwise the value is sent as a string.
 *
 * @param {string} key - The device property key (e.g. "x.com.samsung.da.state").
 * @param {unknown} value - The value to write.
 * @param {string} [writeToken] - Options-token prefix, when the value is an options write.
 * @returns {Record<string, unknown>} The object to encode as CBOR and POST.
 */
function buildWriteBody(key, value, writeToken) {
	if (writeToken) {
		return { [key]: [`${writeToken}_${value}`] };
	}
	return { [key]: String(value) };
}

/**
 * Resolve the device type definition from the resource types of /oic/d.
 *
 * @param {string[] | undefined} rt - The "rt" array reported by /oic/d.
 * @returns {DeviceTypeDef | null} The matching definition or null when unknown.
 */
function fromDeviceRt(rt) {
	if (!Array.isArray(rt)) {
		return null;
	}
	for (const t of rt) {
		if (BY_RT[t]) {
			return BY_RT[t];
		}
	}
	return null;
}

module.exports = {
	fromDeviceRt,
	legacyChannelSegments,
	readPropValue,
	buildWriteBody,
	PREFIX,
	GROUPS,
	OPERATIONAL_PATH,
	WASHER_COURSES_TABLE_02,
	washer,
};
