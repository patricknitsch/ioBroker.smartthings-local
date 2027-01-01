'use strict';

/*
 * Device-type registry.
 *
 * Each supported Samsung appliance family lives in its own module in this
 * folder and exports a DeviceTypeDef (see ./shared.js). This file collects
 * them, builds the lookup by OCF device resource type, and re-exports the
 * shared helpers the adapter uses.
 *
 * To add a new device type:
 *   1. Create ./<type>.js exporting a DeviceTypeDef with a `rt` array.
 *   2. Add its definition to the DEVICES list below.
 * See docs §9 for the full walk-through.
 */

const shared = require('./shared');
const { dishwasher } = require('./dishwasher');
const { oven } = require('./oven');
const { washer, WASHER_COURSES_TABLE_02, powerControllable } = require('./washer');

/**
 * All supported device-type definitions.
 *
 * @type {import('./shared').DeviceTypeDef[]}
 */
const DEVICES = [washer, dishwasher, oven];

/**
 * Lookup from OCF device resource type (/oic/d "rt" entry) to its definition.
 *
 * @type {Record<string, import('./shared').DeviceTypeDef>}
 */
const BY_RT = {};
for (const def of DEVICES) {
	for (const rt of def.rt) {
		BY_RT[rt] = def;
	}
}

/**
 * Resolve the device type definition from the resource types of /oic/d.
 *
 * @param {string[] | undefined} rt - The "rt" array reported by /oic/d.
 * @returns {import('./shared').DeviceTypeDef | null} The matching definition or null when unknown.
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
	// Registry
	DEVICES,
	BY_RT,
	fromDeviceRt,
	// Shared helpers and constants
	PREFIX: shared.PREFIX,
	GROUPS: shared.GROUPS,
	OPERATIONAL_PATH: shared.OPERATIONAL_PATH,
	legacyChannelSegments: shared.legacyChannelSegments,
	firstItem: shared.firstItem,
	readPropValue: shared.readPropValue,
	optionSwitchValue: shared.optionSwitchValue,
	optionSensorValue: shared.optionSensorValue,
	buildWriteBody: shared.buildWriteBody,
	modelName: shared.modelName,
	metaForModel: shared.metaForModel,
	settingsNeedSmartControl: shared.settingsNeedSmartControl,
	// Device definitions and their data
	washer,
	dishwasher,
	oven,
	WASHER_COURSES_TABLE_02,
	powerControllable,
};
