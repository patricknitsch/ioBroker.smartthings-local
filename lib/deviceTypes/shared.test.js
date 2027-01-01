'use strict';

/* global describe, it */

const { expect } = require('chai');
const {
	legacyChannelSegments,
	firstItem,
	readPropValue,
	buildWriteBody,
	optionSwitchValue,
	optionSensorValue,
	drumCleanCyclesRemaining,
	drumCleanLastCleaned,
	PREFIX,
	OPERATIONAL_PATH,
} = require('./shared');

describe('deviceTypes/shared: legacyChannelSegments', () => {
	const base = 'smartthings-local.0.washer';

	it('finds the old flat resource channels and keeps info and the group folders', () => {
		const ids = [
			`${base}.info`,
			`${base}.info.connection`,
			`${base}.sensors.operationalState.state`,
			`${base}.config.washer.waterTemperature`,
			`${base}.washer.waterTemperature`,
			`${base}.operationalState.state`,
			`${base}.kidsLock.kidsLock`,
			`${base}.power.power`,
			`${base}.course`,
		];
		expect(legacyChannelSegments(base, ids).sort()).to.deep.equal([
			'course',
			'kidsLock',
			'operationalState',
			'power',
			'washer',
		]);
	});

	it('returns nothing for an already grouped tree', () => {
		const ids = [
			`${base}.info.connection`,
			`${base}.sensors.operationalState.state`,
			`${base}.config.washer.spinLevel`,
			`${base}.diagnostics.course`,
		];
		expect(legacyChannelSegments(base, ids)).to.deep.equal([]);
	});

	it('ignores ids that belong to another device', () => {
		const ids = [`smartthings-local.0.dryer.washer.waterTemperature`, `${base}.washer.waterTemperature`];
		expect(legacyChannelSegments(base, ids)).to.deep.equal(['washer']);
	});
});

describe('deviceTypes/shared: buildWriteBody', () => {
	it('sends a plain string body without a write token', () => {
		expect(buildWriteBody(`${PREFIX}state`, 'Run')).to.deep.equal({ [`${PREFIX}state`]: 'Run' });
		expect(buildWriteBody(`${PREFIX}waterTemperature`, 40)).to.deep.equal({ [`${PREFIX}waterTemperature`]: '40' });
	});
	it('wraps the value as an options token list with a write token', () => {
		expect(buildWriteBody(`${PREFIX}options`, '1C', 'Course')).to.deep.equal({
			[`${PREFIX}options`]: ['Course_1C'],
		});
	});
	it('keeps a boolean value a boolean (OCF boolean field)', () => {
		expect(buildWriteBody('value', true)).to.deep.equal({ value: true });
		expect(buildWriteBody('value', false)).to.deep.equal({ value: false });
	});
	it('maps a boolean option switch to its On/Off token', () => {
		expect(buildWriteBody(`${PREFIX}options`, true, 'BubbleSoak')).to.deep.equal({
			[`${PREFIX}options`]: ['BubbleSoak_On'],
		});
		expect(buildWriteBody(`${PREFIX}options`, false, 'BubbleSoak')).to.deep.equal({
			[`${PREFIX}options`]: ['BubbleSoak_Off'],
		});
	});
});

describe('deviceTypes/shared: optionSwitchValue', () => {
	it('reads an On token as true and anything else as false', () => {
		const options = ['Course_1C', 'BubbleSoak_On', 'PreWashSetting_Off'];
		expect(optionSwitchValue(options, 'BubbleSoak')).to.equal(true);
		expect(optionSwitchValue(options, 'PreWashSetting')).to.equal(false);
	});
	it('returns null when the token is absent (model does not report it)', () => {
		expect(optionSwitchValue(['Course_1C'], 'IntensiveSetting')).to.equal(null);
		expect(optionSwitchValue(undefined, 'BubbleSoak')).to.equal(null);
	});
});

describe('deviceTypes/shared: drum-clean option sensors', () => {
	it('computes cycles remaining as proposal minus washing times', () => {
		const options = ['Course_1C', 'DrumCleanProposal_40', 'WashingTimes_3'];
		expect(drumCleanCyclesRemaining(options)).to.equal(37);
		expect(optionSensorValue(options, 'drumCleanRemaining')).to.equal(37);
	});
	it('clamps cycles remaining at zero', () => {
		expect(drumCleanCyclesRemaining(['DrumCleanProposal_40', 'WashingTimes_45'])).to.equal(0);
	});
	it('returns null when a drum-clean token is missing or not numeric', () => {
		expect(drumCleanCyclesRemaining(['DrumCleanProposal_40'])).to.equal(null);
		expect(drumCleanCyclesRemaining(['DrumCleanProposal_x', 'WashingTimes_3'])).to.equal(null);
		expect(drumCleanCyclesRemaining(undefined)).to.equal(null);
	});
	it('reads the last-cleaned timestamp, taking the newest of a joined history', () => {
		expect(drumCleanLastCleaned(['DrumCleanLog_2024-11-02T10:15:00'])).to.equal('2024-11-02T10:15:00');
		expect(drumCleanLastCleaned(['DrumCleanLog_2023-01-01T00:00:00|2024-11-02T10:15:00'])).to.equal(
			'2024-11-02T10:15:00',
		);
		expect(optionSensorValue(['DrumCleanLog_2024-11-02T10:15:00'], 'drumCleanLastCleaned')).to.equal(
			'2024-11-02T10:15:00',
		);
	});
	it('returns null when the last-cleaned token is absent or unparseable', () => {
		expect(drumCleanLastCleaned(['Course_1C'])).to.equal(null);
		expect(drumCleanLastCleaned(['DrumCleanLog_not-a-date'])).to.equal(null);
	});
	it('returns null for an unknown derivation', () => {
		expect(optionSensorValue(['DrumCleanProposal_40', 'WashingTimes_3'], /** @type {any} */ ('nope'))).to.equal(
			null,
		);
	});
});

describe('deviceTypes/shared: firstItem', () => {
	it('returns the first entry of the items list, or an empty object', () => {
		expect(firstItem({ [`${PREFIX}items`]: [{ a: 1 }, { a: 2 }] })).to.deep.equal({ a: 1 });
		for (const items of [undefined, [], [null], 'x']) {
			expect(firstItem({ [`${PREFIX}items`]: items })).to.deep.equal({});
		}
	});
});

describe('deviceTypes/shared: readPropValue', () => {
	it('joins a list and turns the text of a boolean property into a boolean', () => {
		const list = /** @type {const} */ ({ id: 'x', role: 'text', type: 'string', list: true });
		expect(readPropValue(list, ['A', 'B'])).to.equal('A, B');
		const bool = /** @type {const} */ ({ id: 'x', role: 'indicator', type: 'boolean' });
		expect(readPropValue(bool, 'true')).to.equal(true);
		expect(readPropValue(bool, 'false')).to.equal(false);
		expect(readPropValue(bool, true)).to.equal(true);
	});

	it('extracts the token value with a read token', () => {
		const options = ['DeviceType_0167', 'Course_1C', 'AiOption_On'];
		expect(readPropValue({ id: 'program', role: 'text', type: 'string', readToken: 'Course' }, options)).to.equal(
			'1C',
		);
	});
	it('returns null when the token is absent from the array', () => {
		expect(readPropValue({ id: 'program', role: 'text', type: 'string', readToken: 'Course' }, ['x_1'])).to.equal(
			null,
		);
	});
	it('returns the raw value without a read token', () => {
		expect(readPropValue({ id: 'state', role: 'text', type: 'string' }, 'Run')).to.equal('Run');
		expect(readPropValue(undefined, 'Run')).to.equal('Run');
	});
	it('exposes the operational path that requires Smart Control', () => {
		expect(OPERATIONAL_PATH).to.equal('operational/state/vs/0');
	});
});
