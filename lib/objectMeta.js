'use strict';

/*
 * Names of the objects of an appliance and the correction of objects that an
 * older version created with other names, roles or access rights.
 */

/**
 * English names of the channels (translation keys of admin/i18n), by channel id.
 *
 * @type {Record<string, string>}
 */
const CHANNEL_NAMES = {
	operationalState: 'Operating state',
	washer: 'Washing settings',
	dishwasher: 'Dishwashing settings',
	kidsLock: 'Child lock',
	power: 'Power state',
	energy: 'Energy',
	water: 'Water',
	course: 'Program',
	drumClean: 'Drum cleaning',
	alarms: 'Alarms',
	remoteControl: 'Smart Control',
	information: 'Appliance information',
	temperature: 'Temperature',
	door: 'Door',
	mode: 'Operating mode',
	cooking: 'Cooking',
	operation: 'Operation',
};

/**
 * English names of the states (translation keys of admin/i18n), by state id or,
 * where the id alone is ambiguous, by "<channel>.<state>".
 *
 * @type {Record<string, string>}
 */
const STATE_NAMES = {
	state: 'Operating state',
	remainingTime: 'Remaining time',
	remainingMinutes: 'Remaining time in minutes',
	operationTime: 'Operating time',
	progressPercentage: 'Progress in percent',
	progress: 'Current phase',
	delayEndTime: 'Delayed end',
	delayEndMinutes: 'Delayed end in minutes',
	delayStartTime: 'Delayed start',
	delayStartMinutes: 'Delayed start in minutes',
	waterTemperature: 'Water temperature',
	spinLevel: 'Spin speed',
	rinseCycles: 'Rinse cycles',
	sanitize: 'Sanitize',
	speedBooster: 'Speed booster',
	selectedZone: 'Selected zone',
	rinseLevel: 'Rinse aid level',
	kidsLock: 'Child lock',
	power: 'Power state',
	instantaneousPower: 'Current power',
	instantaneousPowerUnit: 'Unit of the current power',
	cumulativePower: 'Total energy consumption',
	'energy.cumulativeUnit': 'Unit of the total energy consumption',
	'energy.cumulativeDate': 'Time of the total energy consumption',
	'energy.cumulativeDateUTC': 'Time of the total energy consumption (UTC)',
	cumulativeWater: 'Total water consumption',
	program: 'Program',
	bubbleSoak: 'Bubble soak',
	preWash: 'Pre-wash',
	intensive: 'Intensive',
	extraRinse: 'Extra rinse',
	autoDoorRelease: 'Automatic door opening',
	sound: 'Sound',
	lamp: 'Lamp',
	drumCleanRemaining: 'Cycles until drum cleaning',
	drumCleanLastCleaned: 'Last drum cleaning',
	desired: 'Target temperature',
	current: 'Current temperature',
	openState: 'Door state',
	mode: 'Operating mode',
	modes: 'Operating mode',
	temperature: 'Temperature',
	duration: 'Duration',
	start: 'Start',
	stop: 'Stop',
	pause: 'Pause',
	options: 'Program options',
	'alarms.items': 'Active alarms',
	'remoteControl.value': 'Smart Control active',
	'information.items': 'Software and firmware',
	'information.description': 'Description',
	modelNum: 'Model number',
	serialNum: 'Serial number',
};

/** Roles of older versions that were too general or wrong; any other role was set by the user. */
const OLD_ROLES = ['text', 'value', 'value.power.consumption', 'switch.power', 'indicator.connected'];

/**
 * The translated name of a state. "supported*" lists are named after the state
 * they belong to; a state without a known name keeps its id.
 *
 * @param {string} channel - Channel id.
 * @param {string} leaf - State id.
 * @param {(key: string) => ioBroker.StringOrTranslated} translate - Returns all translations of a key.
 * @returns {ioBroker.StringOrTranslated} The name.
 */
function stateName(channel, leaf, translate) {
	const key = STATE_NAMES[`${channel}.${leaf}`] || STATE_NAMES[leaf];
	if (key) {
		return translate(key);
	}
	const base = /^supported([A-Z])(.*)$/.exec(leaf);
	const baseKey = base && STATE_NAMES[base[1].toLowerCase() + base[2]];
	if (!baseKey) {
		return leaf;
	}
	const prefix = /** @type {Record<string, string>} */ (translate('Supported values'));
	const name = /** @type {Record<string, string>} */ (translate(baseKey));
	return /** @type {ioBroker.Translated} */ (
		Object.fromEntries(Object.keys(name).map(lang => [lang, `${prefix[lang] || prefix.en}: ${name[lang]}`]))
	);
}

/**
 * Whether two names are the same, regardless of the order of the languages.
 *
 * @param {unknown} a - A name.
 * @param {unknown} b - Another name.
 * @returns {boolean} True when they are equal.
 */
function sameName(a, b) {
	if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
		return a === b;
	}
	const x = /** @type {Record<string, unknown>} */ (a);
	const y = /** @type {Record<string, unknown>} */ (b);
	return Object.keys(x).length === Object.keys(y).length && Object.keys(x).every(key => x[key] === y[key]);
}

/**
 * What has to change on an existing object. Names and roles the user changed are
 * kept: only the former default name and the former roles are replaced.
 *
 * @param {Record<string, any>} existing - The `common` of the existing object.
 * @param {Record<string, any>} wanted - The `common` of a new object.
 * @param {ioBroker.StringOrTranslated} oldName - The default name of older versions.
 * @returns {Record<string, any> | null} The changes, null when there are none.
 */
function commonChanges(existing, wanted, oldName) {
	/** @type {Record<string, any>} */
	const changes = {};
	if (sameName(existing.name, oldName) && !sameName(existing.name, wanted.name)) {
		changes.name = wanted.name;
	}
	const writeChanged = wanted.write !== undefined && existing.write !== wanted.write;
	if (writeChanged) {
		changes.write = wanted.write;
	}
	if (wanted.role && existing.role !== wanted.role && (writeChanged || OLD_ROLES.includes(existing.role))) {
		changes.role = wanted.role;
	}
	for (const key of ['min', 'max']) {
		if (wanted[key] !== undefined && existing[key] === undefined) {
			changes[key] = wanted[key];
		}
	}
	if (wanted.states && Object.entries(wanted.states).some(([value, text]) => existing.states?.[value] !== text)) {
		changes.states = wanted.states;
	}
	return Object.keys(changes).length ? changes : null;
}

module.exports = { CHANNEL_NAMES, STATE_NAMES, stateName, commonChanges };
