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
 * @typedef {object} PropMeta
 * @property {string} id - ioBroker state id (leaf).
 * @property {string} role - ioBroker state role.
 * @property {('string'|'number'|'boolean'|'mixed')} type - State value type.
 * @property {string} [unit] - Optional unit.
 * @property {boolean} [write] - Whether the property is writable (POST).
 * @property {string} [supported] - Key of the companion "supported values" list.
 * @property {string[]} [states] - Static allowed values, when the device sends no "supported" list.
 */

/**
 * @typedef {object} ResourceDef
 * @property {string} path - OCF resource path (e.g. "operational/state/vs/0").
 * @property {string} channel - ioBroker channel id for this resource.
 * @property {keyof typeof GROUPS} group - Object-tree group this resource lives in.
 * @property {Record<string, PropMeta>} [props] - Known property metadata.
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
				[`${PREFIX}state`]: { id: 'state', role: 'text', type: 'string' },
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
			path: 'course/vs/0',
			channel: 'course',
			group: 'diagnostics',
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

module.exports = { fromDeviceRt, legacyChannelSegments, PREFIX, GROUPS, washer };
