'use strict';

/* global describe, it */

const { expect } = require('chai');
const { PREFIX, OPERATIONAL_PATH, readPropValue } = require('./shared');
const { washer, WASHER_COURSES_TABLE_02, SETTINGS_PATH, powerControllable } = require('./washer');

describe('deviceTypes/washer: definition', () => {
	it('answers to the OCF washer device type', () => {
		expect(washer.rt).to.include('oic.d.washer');
	});

	it('exposes the washer functional resources', () => {
		const paths = washer.resources.map(r => r.path);
		expect(paths).to.include('operational/state/vs/0');
		expect(paths).to.include('washer/vs/0');
	});

	it('marks writable washer properties with a supported-values companion', () => {
		const res = washer.resources.find(r => r.path === 'washer/vs/0');
		const temp = res && res.props ? res.props[`${PREFIX}waterTemperature`] : undefined;
		expect(temp && temp.write).to.equal(true);
		expect(temp && temp.supported).to.equal(`${PREFIX}supportedWaterTemperature`);
	});

	it('makes power writable with static On/Off values', () => {
		const res = washer.resources.find(r => r.path === 'power/vs/0');
		const power = res && res.props ? res.props[`${PREFIX}power`] : undefined;
		expect(power && power.write).to.equal(true);
		expect(power && power.states).to.deep.equal(['On', 'Off']);
	});

	it('exposes the energy consumption sensor as numbers with units', () => {
		const res = washer.resources.find(r => r.path === 'energy/consumption/vs/0');
		expect(res && res.group).to.equal('sensors');
		const inst = res && res.props ? res.props[`${PREFIX}instantaneousPower`] : undefined;
		const cum = res && res.props ? res.props[`${PREFIX}cumulativePower`] : undefined;
		expect(inst && inst.type).to.equal('number');
		expect(inst && inst.unit).to.equal('W');
		expect(cum && cum.unit).to.equal('Wh');
	});
});

describe('deviceTypes/washer: control definitions', () => {
	/** @param {string} path @returns {any} the resource */
	const res = path => washer.resources.find(r => r.path === path);

	it('makes the operational state writable for start/pause/stop', () => {
		const state = res(OPERATIONAL_PATH).props[`${PREFIX}state`];
		expect(state.write).to.equal(true);
	});

	it('exposes the program as a control, read/written through the options token', () => {
		const course = res('course/vs/0');
		expect(course.group).to.equal('control');
		expect(course.onlyKnownProps).to.equal(true);
		// The appliance does not push OBSERVE updates for a program change, so it is polled.
		expect(course.poll).to.equal(true);
		const program = course.props[`${PREFIX}options`];
		expect(program.id).to.equal('program');
		expect(program.write).to.equal(true);
		expect(program.readToken).to.equal('Course');
		expect(program.writeToken).to.equal('Course');
		expect(program.stateLabels).to.equal(WASHER_COURSES_TABLE_02);
	});

	it('offers the special functions as Smart-Control-gated switches on the course options', () => {
		const course = res('course/vs/0');
		const byId = Object.fromEntries((course.optionSwitches || []).map((/** @type {any} */ s) => [s.id, s]));
		expect(Object.keys(byId).sort()).to.deep.equal([
			'bubbleSoak',
			'extraRinse',
			'intensive',
			'preWash',
			'quickDrive',
		]);
		expect(byId.bubbleSoak.token).to.equal('BubbleSoak');
		expect(byId.preWash.token).to.equal('PreWashSetting');
		expect(byId.intensive.token).to.equal('IntensiveSetting');
		expect(byId.extraRinse.token).to.equal('ExtraRinse');
		expect(byId.quickDrive.token).to.equal('QuickDrive');
		for (const sw of course.optionSwitches) {
			expect(sw.role).to.equal('switch');
			expect(sw.requiresSmartControl).to.equal(true);
		}
	});

	it('derives the drum-clean maintenance sensors from the course options, in the sensors folder', () => {
		const course = res('course/vs/0');
		const byId = Object.fromEntries((course.optionSensors || []).map((/** @type {any} */ s) => [s.id, s]));
		expect(Object.keys(byId).sort()).to.deep.equal(['drumCleanLastCleaned', 'drumCleanRemaining']);
		expect(byId.drumCleanRemaining.derive).to.equal('drumCleanRemaining');
		expect(byId.drumCleanRemaining.type).to.equal('number');
		expect(byId.drumCleanLastCleaned.derive).to.equal('drumCleanLastCleaned');
		for (const sensor of course.optionSensors) {
			expect(sensor.group).to.equal('sensors');
			expect(sensor.channel).to.equal('drumClean');
		}
	});

	it('reads the remote-control (Smart Control) status read-only and polls it', () => {
		const rc = res('remotectrl/0');
		expect(rc.group).to.equal('diagnostics');
		expect(rc.props.value.type).to.equal('boolean');
		expect(rc.props.value.write).to.not.equal(true);
		// The appliance does not push OBSERVE updates for it, so it is polled.
		expect(rc.poll).to.equal(true);
	});

	it('has no current power when the appliance sends its placeholder', () => {
		const res = washer.resources.find(r => r.path === 'energy/consumption/vs/0');
		const inst = res && res.props ? res.props[`${PREFIX}instantaneousPower`] : undefined;
		expect(readPropValue(inst, '-500')).to.equal(null);
		expect(readPropValue(inst, -500)).to.equal(null);
		expect(readPropValue(inst, '0')).to.equal('0');
		expect(readPropValue(inst, '1850')).to.equal('1850');
	});

	it('labels the Table_02 programs', () => {
		expect(WASHER_COURSES_TABLE_02['1C']).to.equal('Eco 40-60');
		expect(WASHER_COURSES_TABLE_02['22']).to.equal('Wolle');
		expect(WASHER_COURSES_TABLE_02['29']).to.equal('Trommelreinigung+');
		expect(WASHER_COURSES_TABLE_02['35']).to.equal('Eco Baumwolle');
	});
});

describe('deviceTypes/washer: capabilities', () => {
	it('points to the model-setting resource', () => {
		expect(washer.settingsPath).to.equal(SETTINGS_PATH);
		expect(SETTINGS_PATH).to.equal('wm/setinfo/vs/0');
	});

	it('treats power as controllable unless the model reports otherwise', () => {
		expect(powerControllable(undefined)).to.equal(true);
		expect(powerControllable({})).to.equal(true);
		expect(powerControllable({ [`${PREFIX}isModelSettingPowerOnOff`]: 'true' })).to.equal(true);
		expect(powerControllable({ [`${PREFIX}isModelSettingPowerOnOff`]: 'false' })).to.equal(false);
	});
});
