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
 * @typedef {object} PropMeta
 * @property {string} id - ioBroker state id (leaf).
 * @property {string} role - ioBroker state role.
 * @property {('string'|'number'|'boolean'|'mixed')} type - State value type.
 * @property {string} [unit] - Optional unit.
 * @property {boolean} [write] - Whether the property is writable (POST).
 * @property {string} [supported] - Key of the companion "supported values" list.
 */

/**
 * @typedef {object} ResourceDef
 * @property {string} path - OCF resource path (e.g. "operational/state/vs/0").
 * @property {string} channel - ioBroker channel id for this resource.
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
			props: {
				[`${PREFIX}kidsLock`]: { id: 'kidsLock', role: 'text', type: 'string' },
			},
		},
		{
			path: 'power/vs/0',
			channel: 'power',
			props: {
				[`${PREFIX}power`]: { id: 'power', role: 'text', type: 'string' },
			},
		},
		{
			path: 'course/vs/0',
			channel: 'course',
		},
		{
			path: 'information/vs/0',
			channel: 'information',
		},
	],
};

/** @type {Record<string, DeviceTypeDef>} */
const BY_RT = {
	'oic.d.washer': washer,
};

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

module.exports = { fromDeviceRt, PREFIX, washer };
