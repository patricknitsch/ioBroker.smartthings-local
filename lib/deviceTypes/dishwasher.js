'use strict';

/*
 * Samsung dishwasher (OCF device type oic.d.dishwasher, e.g. DA_DW_TP1_21_COMMON).
 *
 * Based on the device report of a DW60BG750B00ET. See ./shared.js for the
 * PropMeta / ResourceDef / DeviceTypeDef shapes and the write/read helpers.
 */

const { PREFIX } = require('./shared');

/** @type {import('./shared').DeviceTypeDef} */
const dishwasher = {
	id: 'dishwasher',
	name: 'Dishwasher',
	rt: ['oic.d.dishwasher'],
	settingsPath: 'wm/setinfo/vs/0',
	// Reported in the alarms list, but no faults: refill hints and the open door.
	hintAlarms: ['SaltA_Empty', 'RinseA_Empty', 'DoorA_Opened'],
	resources: [
		{
			path: 'operational/state/vs/0',
			channel: 'operationalState',
			group: 'sensors',
			props: {
				// Start, pause and stop (Run / Pause / Ready) like the washer, needs Smart
				// Control. Not confirmed on a real dishwasher yet.
				[`${PREFIX}state`]: { id: 'state', role: 'text', type: 'string', write: true },
				[`${PREFIX}remainingTime`]: { id: 'remainingTime', role: 'text', type: 'string' },
				[`${PREFIX}progressPercentage`]: { id: 'progressPercentage', role: 'value', type: 'number', unit: '%' },
				[`${PREFIX}progress`]: { id: 'progress', role: 'text', type: 'string' },
				[`${PREFIX}delayStartTime`]: { id: 'delayStartTime', role: 'text', type: 'string' },
			},
		},
		{
			path: 'dishwasher/vs/0',
			channel: 'dishwasher',
			group: 'config',
			props: {
				[`${PREFIX}sanitize`]: {
					id: 'sanitize',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSanitize`,
				},
				[`${PREFIX}speedBooster`]: {
					id: 'speedBooster',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSpeedBooster`,
				},
				[`${PREFIX}selectedZone`]: {
					id: 'selectedZone',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSelectedZone`,
				},
				[`${PREFIX}rinseLevel`]: {
					id: 'rinseLevel',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedRinseLevel`,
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
					noValue: '-500',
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
			path: 'water/consumption/vs/0',
			channel: 'water',
			group: 'sensors',
			props: {
				// The appliance names no unit; the reported total only fits milliliters.
				[`${PREFIX}cumulativeWater`]: { id: 'cumulativeWater', role: 'value', type: 'number', unit: 'ml' },
			},
		},
		{
			// The program is a code ("Course_8A"); the names are not known yet.
			// Polled like the washer's, which does not push program changes.
			path: 'course/vs/0',
			channel: 'course',
			group: 'control',
			onlyKnownProps: true,
			poll: true,
			props: {
				[`${PREFIX}options`]: { id: 'program', role: 'text', type: 'string', readToken: 'Course' },
			},
			optionSwitches: [
				{ id: 'autoDoorRelease', token: 'AutoDoorRelease', role: 'indicator', readOnly: true },
				{ id: 'sound', token: 'Sound', role: 'indicator', readOnly: true },
			],
		},
		{
			path: 'alarms/vs/0',
			channel: 'alarms',
			group: 'diagnostics',
		},
		{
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
		},
	],
};

module.exports = { dishwasher };
