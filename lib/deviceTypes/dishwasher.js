'use strict';

/*
 * Samsung dishwasher (OCF device type oic.d.dishwasher, e.g. DA_DW_TP1_21_COMMON).
 *
 * Based on the device report of a DW60BG750B00ET. See ./shared.js for the
 * PropMeta / ResourceDef / DeviceTypeDef shapes and the write/read helpers.
 */

const { PREFIX, MACHINE_STATES, MACHINE_BUTTONS } = require('./shared');

/**
 * English names (translation keys of admin/i18n) of the programs of the DW8700B
 * series (e.g. DW60BG750B00ET), by the code after "Course_". From the LocalThings project (MIT); 8A and 01 were
 * compared with the SmartThings app there. Other series use some of the codes
 * for other programs, so they show the code.
 *
 * @type {Record<string, string>}
 */
const DISHWASHER_COURSES_DW8700B = {
	82: 'Auto program',
	'8A': 'Eco',
	A7: 'Intensive',
	85: 'Gentle',
	'0C': 'Express',
	'01': 'Pre-rinse',
	'8C': 'Extra silent',
	'0D': 'Self-cleaning',
	'8E': 'Plastic',
	'8F': 'Baby care',
	'8D': 'Pots and pans',
};

/** @type {import('./shared').DeviceTypeDef} */
const dishwasher = {
	id: 'dishwasher',
	name: 'Dishwasher',
	rt: ['oic.d.dishwasher'],
	settingsPath: 'wm/setinfo/vs/0',
	// Reported in the alarms list, but no faults: refill hints and the open door.
	// DishA_Enable is reported while a program runs normally (report in #45).
	hintAlarms: ['SaltA_Empty', 'RinseA_Empty', 'DoorA_Opened', 'DishA_Enable'],
	resources: [
		{
			path: 'operational/state/vs/0',
			channel: 'operationalState',
			group: 'sensors',
			props: {
				// Start, pause and stop (Run / Pause / Ready) like the washer, needs Smart
				// Control. Starting is confirmed on a DW60BG750 (#45).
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
				[`${PREFIX}delayStartTime`]: {
					id: 'delayStartTime',
					role: 'text',
					type: 'string',
					minutes: 'delayStartMinutes',
				},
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
					requiresSmartControl: 'model',
				},
				[`${PREFIX}speedBooster`]: {
					id: 'speedBooster',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSpeedBooster`,
					requiresSmartControl: 'model',
				},
				[`${PREFIX}selectedZone`]: {
					id: 'selectedZone',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedSelectedZone`,
					requiresSmartControl: 'model',
				},
				[`${PREFIX}rinseLevel`]: {
					id: 'rinseLevel',
					role: 'text',
					type: 'string',
					write: true,
					supported: `${PREFIX}supportedRinseLevel`,
					requiresSmartControl: 'model',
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
			path: 'water/consumption/vs/0',
			channel: 'water',
			group: 'sensors',
			props: {
				// The appliance names no unit; the reported total only fits milliliters.
				[`${PREFIX}cumulativeWater`]: { id: 'cumulativeWater', role: 'value', type: 'number', unit: 'ml' },
			},
		},
		{
			// The program is a code ("Course_8A"). It can be selected on models whose
			// codes are known; not confirmed on a real appliance of this series yet.
			// Polled like the washer's, which does not push program changes.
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
					readToken: 'Course',
					models: {
						DW8700B: {
							write: true,
							writeToken: 'Course',
							stateLabels: DISHWASHER_COURSES_DW8700B,
							requiresSmartControl: true,
						},
					},
				},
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
			props: {
				[`${PREFIX}serialNum`]: { id: 'serialNum', role: 'info.serial', type: 'string' },
			},
		},
	],
};

module.exports = { dishwasher };
