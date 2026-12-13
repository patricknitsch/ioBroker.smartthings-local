'use strict';

/* global describe, it */

const { expect } = require('chai');
const {
	legacyChannelSegments,
	readPropValue,
	buildWriteBody,
	optionSwitchValue,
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

describe('deviceTypes/shared: readPropValue', () => {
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
