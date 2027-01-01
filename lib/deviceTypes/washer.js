'use strict';

/*
 * Samsung washer (OCF device type oic.d.washer, e.g. DA_WM_TP2).
 *
 * The appliance does not advertise its functional resources in /oic/res; the
 * paths below are known for this device family. See ./shared.js for the
 * PropMeta / ResourceDef / DeviceTypeDef shapes and the write/read helpers.
 */

const { PREFIX, MACHINE_STATES, MACHINE_BUTTONS } = require('./shared');

/**
 * English display names (translation keys of admin/i18n) of the washer programs of the Table_02 course family
 * (device type DA_WM_TP2). The device reports the selected program as a
 * two-character hex code in its `x.com.samsung.da.options` array; this maps
 * each code to a readable name. A code not listed here is shown raw.
 *
 * @type {Record<string, string>}
 */
const WASHER_COURSES_TABLE_02 = {
	'1B': 'Cotton',
	'1C': 'Eco 40-60',
	'1E': "Quick wash 15'",
	'1F': 'Intense cold',
	20: 'Hygiene steam',
	21: 'Colours',
	22: 'Wool',
	23: 'Outdoor',
	24: 'Bedding',
	25: 'Synthetics',
	26: 'Delicates',
	27: 'Rinse + spin',
	28: 'Drain + spin',
	29: 'Drum clean+',
	'2A': 'Jeans',
	'2D': 'Super silent',
	'2E': 'Baby care',
	'2F': 'Sportswear',
	30: 'Cloudy day',
	32: 'Shirts',
	33: 'Towels',
	34: 'Mixed load',
	35: 'Eco cotton',
	'3A': 'Drum clean',
};

/** OCF resource with the model-setting flags (read once, not observed). */
const SETTINGS_PATH = 'wm/setinfo/vs/0';

/**
 * Whether this washer model actually acts on a power on/off write. Some models
 * report `isModelSettingPowerOnOff: "false"` and ignore the write (it returns
 * success but does nothing); for those the power state is kept read-only.
 *
 * @param {unknown} rep - The `/wm/setinfo/vs/0` representation (if read).
 * @returns {boolean} False only when the model explicitly reports no power control.
 */
function powerControllable(rep) {
	if (rep && typeof rep === 'object') {
		const flag = /** @type {any} */ (rep)[`${PREFIX}isModelSettingPowerOnOff`];
		if (flag !== undefined) {
			return String(flag).toLowerCase() !== 'false';
		}
	}
	return true;
}

/** @type {import('./shared').DeviceTypeDef} */
const washer = {
	id: 'washer',
	name: 'Washer',
	rt: ['oic.d.washer'],
	settingsPath: SETTINGS_PATH,
	resources: [
		{
			path: 'operational/state/vs/0',
			channel: 'operationalState',
			group: 'sensors',
			props: {
				// Writable: this is the OCF field that start/pause/stop write to
				// (Run / Pause / Ready). Writing it needs Smart Control enabled.
				[`${PREFIX}state`]: {
					id: 'state',
					role: 'text',
					type: 'string',
					write: true,
					stateLabels: MACHINE_STATES,
					buttons: MACHINE_BUTTONS,
				},
				[`${PREFIX}remainingTime`]: {
					id: 'remainingTime',
					role: 'text',
					type: 'string',
					minutes: 'remainingMinutes',
				},
				[`${PREFIX}progressPercentage`]: {
					id: 'progressPercentage',
					role: 'value.progress',
					type: 'number',
					unit: '%',
					min: 0,
					max: 100,
				},
				[`${PREFIX}progress`]: { id: 'progress', role: 'text', type: 'string' },
				[`${PREFIX}delayEndTime`]: {
					id: 'delayEndTime',
					role: 'text',
					type: 'string',
					minutes: 'delayEndMinutes',
				},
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
					role: 'text',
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
					// Reported constantly, also while running, by models that do not measure it.
					noValue: '-500',
				},
				[`${PREFIX}cumulativePower`]: {
					id: 'cumulativePower',
					role: 'value.energy.consumed',
					type: 'number',
					unit: 'Wh',
				},
			},
		},
		{
			// Program selection. The selected program rides in the options array
			// as a "Course_<hex>" token; reading and writing both go through it.
			// The appliance does not push OBSERVE updates when the program is
			// changed on the appliance, so it is polled (otherwise the program is
			// only correct right after a (re)connect).
			path: 'course/vs/0',
			channel: 'course',
			group: 'control',
			onlyKnownProps: true,
			poll: true,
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
			// Special functions that ride in the same options array as the program.
			// They are created only for appliances that report the token, and
			// writing them needs Smart Control on (like start/pause/stop). The
			// appliance also only accepts turning one on when the selected program
			// supports it; an unsupported write is rejected and logged.
			optionSwitches: [
				{ id: 'bubbleSoak', token: 'BubbleSoak', role: 'switch', requiresSmartControl: true },
				{ id: 'preWash', token: 'PreWashSetting', role: 'switch', requiresSmartControl: true },
				{ id: 'intensive', token: 'IntensiveSetting', role: 'switch', requiresSmartControl: true },
				{ id: 'extraRinse', token: 'ExtraRinse', role: 'switch', requiresSmartControl: true },
				{ id: 'quickDrive', token: 'QuickDrive', role: 'switch', requiresSmartControl: true },
			],
			// "Drum Clean+" maintenance counters, derived from the same options
			// array. Created only for appliances that report the tokens, and
			// placed in the sensors folder (read-only), not under control.
			optionSensors: [
				{
					id: 'drumCleanRemaining',
					derive: 'drumCleanRemaining',
					role: 'value',
					type: 'number',
					group: 'sensors',
					channel: 'drumClean',
				},
				{
					id: 'drumCleanLastCleaned',
					derive: 'drumCleanLastCleaned',
					role: 'date',
					type: 'string',
					group: 'sensors',
					channel: 'drumClean',
				},
			],
		},
		{
			// Active faults / alarms. Normally an empty object; when the appliance
			// reports a problem the `items` array is filled. Observed so the
			// adapter can raise an error notification.
			path: 'alarms/vs/0',
			channel: 'alarms',
			group: 'diagnostics',
		},
		{
			// Remote control (Smart Control) status. Start/pause/stop and the
			// special functions are only accepted while this is on; the adapter
			// reads it to gate those writes. Read-only: the appliance does not let
			// Smart Control be turned on over the network (a write is acknowledged
			// but has no effect), it has to be enabled on the appliance itself.
			// The appliance does not push OBSERVE updates for this resource, so it
			// is polled instead (otherwise the status is only correct right after a
			// (re)connect and never changes when toggled on the appliance).
			path: 'remotectrl/0',
			channel: 'remoteControl',
			group: 'diagnostics',
			onlyKnownProps: true,
			poll: true,
			props: {
				value: { id: 'value', role: 'indicator', type: 'boolean' },
			},
		},
		{
			path: 'information/vs/0',
			channel: 'information',
			group: 'diagnostics',
			props: {
				[`${PREFIX}serialNum`]: { id: 'serialNum', role: 'info.serial', type: 'string' },
			},
		},
	],
};

module.exports = {
	washer,
	WASHER_COURSES_TABLE_02,
	SETTINGS_PATH,
	powerControllable,
};
