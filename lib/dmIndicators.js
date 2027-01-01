'use strict';

// ============================================================================
// Status indicators for the Device Manager cards and the instance toolbar.
// They read their values live from the device states, so the cards follow
// every change without any action of the adapter. Icons are small SVGs in
// fixed colours (a colour token does not apply to image icons).
// ============================================================================

const { svg, svgBadged } = require('./icons');
const { WASHER_COURSES_TABLE_02 } = require('./deviceTypes');

/**
 * SVG icon as data URI.
 *
 * @param {Parameters<typeof svg>[0]} name icon name
 * @param {Parameters<typeof svg>[1]} color colour token
 * @returns {string} data URI
 */
function icon(name, color) {
	return `data:image/svg+xml;base64,${Buffer.from(svg(name, color)).toString('base64')}`;
}

/**
 * SVG icon with a status badge as data URI (for the device icon: an
 * online/offline dot in the corner of the appliance icon).
 *
 * @param {Parameters<typeof svgBadged>[0]} name icon name
 * @param {Parameters<typeof svgBadged>[1]} color colour token of the icon
 * @param {Parameters<typeof svgBadged>[2]} badgeColor colour token of the badge
 * @returns {string} data URI
 */
function iconBadged(name, color, badgeColor) {
	return `data:image/svg+xml;base64,${Buffer.from(svgBadged(name, color, badgeColor)).toString('base64')}`;
}

/**
 * Indicators of one washer card. The state ids are the ones the adapter
 * creates under the device; an indicator whose state is missing hides itself.
 *
 * @param {string} base full state id of the device (namespace + device id)
 * @param {Record<string, string>} [programs] program names of the appliance by code, when it has own ones
 * @returns {import('@iobroker/dm-utils').StatusIndicator[]} indicators
 */
function deviceIndicators(base, programs) {
	return [
		{
			id: 'smartControl',
			value: { stateId: `${base}.diagnostics.remoteControl.value` },
			icon: icon('remote', 'inactive'),
			iconOn: icon('remote', 'ok'),
			label: { en: 'Smart Control', de: 'Intelligente Steuerung' },
			tooltip: {
				en: 'Smart Control (remote control) – needed to start, pause or stop',
				de: 'Intelligente Steuerung (Fernsteuerung) – nötig zum Starten, Pausieren oder Stoppen',
			},
			order: 5,
			configurable: true,
		},
		{
			id: 'state',
			value: { stateId: `${base}.sensors.operationalState.state` },
			icon: icon('washer', 'info'),
			showValue: true,
			label: { en: 'State', de: 'Zustand' },
			tooltip: { en: 'Operational state', de: 'Maschinenzustand' },
			order: 10,
			configurable: true,
		},
		{
			id: 'program',
			value: { stateId: `${base}.control.course.program` },
			icon: icon('sliders', 'info'),
			showValue: true,
			// the device reports a hex code; show the program name where it is known
			levels: Object.entries({ ...WASHER_COURSES_TABLE_02, ...programs }).map(([value, text]) => ({
				value,
				text,
			})),
			label: { en: 'Program', de: 'Programm' },
			tooltip: { en: 'Selected program', de: 'Gewähltes Programm' },
			order: 15,
			configurable: true,
		},
		{
			id: 'power',
			value: { stateId: `${base}.sensors.power.power` },
			icon: icon('power', 'ok'),
			showValue: true,
			label: { en: 'Power', de: 'Betrieb' },
			tooltip: { en: 'Power', de: 'Betrieb' },
			order: 20,
			configurable: true,
		},
		{
			id: 'progress',
			value: { stateId: `${base}.sensors.operationalState.progressPercentage` },
			icon: icon('gauge', 'warning'),
			showValue: true,
			unit: ' %',
			label: { en: 'Progress', de: 'Fortschritt' },
			tooltip: { en: 'Progress', de: 'Fortschritt' },
			order: 30,
			configurable: true,
		},
		{
			id: 'remainingTime',
			value: { stateId: `${base}.sensors.operationalState.remainingTime` },
			icon: icon('timer', 'info'),
			showValue: true,
			label: { en: 'Remaining', de: 'Restzeit' },
			tooltip: { en: 'Remaining time', de: 'Restzeit' },
			order: 40,
			configurable: true,
		},
		{
			id: 'waterTemperature',
			value: { stateId: `${base}.config.washer.waterTemperature` },
			icon: icon('thermometer', 'ok'),
			showValue: true,
			label: { en: 'Temperature', de: 'Temperatur' },
			tooltip: { en: 'Water temperature', de: 'Waschtemperatur' },
			order: 50,
			configurable: true,
		},
		{
			id: 'spinLevel',
			value: { stateId: `${base}.config.washer.spinLevel` },
			icon: icon('spin', 'info'),
			showValue: true,
			label: { en: 'Spin', de: 'Schleudern' },
			tooltip: { en: 'Spin level', de: 'Schleuderdrehzahl' },
			order: 60,
			configurable: true,
		},
		{
			id: 'rinseCycles',
			value: { stateId: `${base}.config.washer.rinseCycles` },
			icon: icon('water', 'info'),
			showValue: true,
			label: { en: 'Rinse', de: 'Spülgänge' },
			tooltip: { en: 'Rinse cycles', de: 'Spülgänge' },
			order: 70,
			configurable: true,
		},
		{
			id: 'kidsLock',
			value: { stateId: `${base}.sensors.kidsLock.kidsLock` },
			icon: icon('lock', 'info'),
			showValue: true,
			label: { en: 'Child lock', de: 'Kindersicherung' },
			tooltip: { en: 'Child lock', de: 'Kindersicherung' },
			order: 80,
			configurable: true,
		},
	];
}

/**
 * Indicators of the instance toolbar: the number of connected devices.
 *
 * @param {string} ns adapter namespace
 * @returns {import('@iobroker/dm-utils').StatusIndicator[]} indicators
 */
function instanceIndicators(ns) {
	return [
		{
			id: 'connection',
			value: { stateId: `${ns}.info.connectedDevices` },
			icon: icon('home', 'warning'),
			showValue: true,
			label: { en: 'Connection', de: 'Verbindung' },
			tooltip: { en: 'Connected devices', de: 'Verbundene Geräte' },
			// first match wins: connected devices (count shown), none connected
			levels: [
				{ min: 1, icon: icon('home', 'ok') },
				{ icon: icon('home', 'warning'), text: { en: 'No device', de: 'Kein Gerät' } },
			],
			hideIfEmpty: false,
			order: 10,
		},
	];
}

module.exports = { deviceIndicators, instanceIndicators, icon, iconBadged };
