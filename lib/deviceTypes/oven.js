'use strict';

/*
 * Samsung oven (OCF device type oic.d.oven, e.g. TP1X_DA-KS-OVEN-0107X).
 *
 * Based on the device report of a NV7B4040VBK/U5. The state stays read-only, so
 * that nothing but the checked start of ../ovenCooking.js can make it heat. See
 * ./shared.js for the shapes and the read helpers.
 */

const { PREFIX } = require('./shared');

/** @type {import('./shared').DeviceTypeDef} */
const oven = {
	id: 'oven',
	name: 'Oven',
	rt: ['oic.d.oven'],
	// Reported by an idle oven without a fault.
	hintAlarms: ['OV_E_OFF'],
	resources: [
		{
			path: 'operational/state/vs/0',
			channel: 'operationalState',
			group: 'sensors',
			props: {
				[`${PREFIX}state`]: { id: 'state', role: 'text', type: 'string' },
				[`${PREFIX}operationTime`]: { id: 'operationTime', role: 'text', type: 'string' },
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
			},
		},
		{
			path: 'temperatures/vs/0',
			channel: 'temperature',
			group: 'sensors',
			firstItem: true,
			onlyKnownProps: true,
			props: {
				[`${PREFIX}desired`]: { id: 'desired', role: 'value.temperature', type: 'number', unit: '°C' },
				[`${PREFIX}current`]: { id: 'current', role: 'value.temperature', type: 'number', unit: '°C' },
			},
		},
		{
			path: 'doors/vs/0',
			channel: 'door',
			group: 'sensors',
			firstItem: true,
			onlyKnownProps: true,
			props: {
				[`${PREFIX}openState`]: { id: 'openState', role: 'text', type: 'string' },
			},
		},
		{
			path: 'mode/vs/0',
			channel: 'mode',
			group: 'sensors',
			onlyKnownProps: true,
			props: {
				[`${PREFIX}modes`]: { id: 'mode', role: 'text', type: 'string', list: true },
				[`${PREFIX}supportedModes`]: { id: 'supportedModes', role: 'json', type: 'string' },
			},
			optionSwitches: [
				{ id: 'lamp', token: 'UpperLamp', role: 'switch' },
				{ id: 'sound', token: 'Sound', role: 'switch' },
			],
			cooking: true,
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
				[`${PREFIX}power`]: { id: 'power', role: 'text', type: 'string' },
			},
		},
		{
			path: 'alarms/vs/0',
			channel: 'alarms',
			group: 'diagnostics',
		},
		{
			// This family has no /remotectrl/0, only the Samsung variant ("true"/"false").
			path: 'remotectrl/vs/0',
			channel: 'remoteControl',
			group: 'diagnostics',
			onlyKnownProps: true,
			poll: true,
			props: {
				[`${PREFIX}remoteControlEnabled`]: { id: 'value', role: 'indicator', type: 'boolean' },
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

module.exports = { oven };
