'use strict';

/* global describe, it */

const { expect } = require('chai');
const {
	fromDeviceRt,
	legacyChannelSegments,
	readPropValue,
	buildWriteBody,
	PREFIX,
	OPERATIONAL_PATH,
	WASHER_COURSES_TABLE_02,
	washer,
} = require('./deviceTypes');

describe('deviceTypes', () => {
	it('resolves the washer from its OCF device type', () => {
		expect(fromDeviceRt(['oic.wk.d', 'oic.d.washer'])).to.equal(washer);
	});

	it('returns null for an unknown device type', () => {
		expect(fromDeviceRt(['oic.d.refrigerator'])).to.equal(null);
	});

	it('returns null when rt is missing or not an array', () => {
		expect(fromDeviceRt(undefined)).to.equal(null);
		expect(fromDeviceRt(/** @type {any} */ ('oic.d.washer'))).to.equal(null);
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

describe('deviceTypes: legacyChannelSegments', () => {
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

describe('deviceTypes: buildWriteBody', () => {
	it('sends a plain string body without a write token', () => {
		expect(buildWriteBody(`${PREFIX}state`, 'Run')).to.deep.equal({ [`${PREFIX}state`]: 'Run' });
		expect(buildWriteBody(`${PREFIX}waterTemperature`, 40)).to.deep.equal({ [`${PREFIX}waterTemperature`]: '40' });
	});
	it('wraps the value as an options token list with a write token', () => {
		expect(buildWriteBody(`${PREFIX}options`, '1C', 'Course')).to.deep.equal({
			[`${PREFIX}options`]: ['Course_1C'],
		});
	});
});

describe('deviceTypes: readPropValue', () => {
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
});

describe('deviceTypes: washer control definitions', () => {
	/** @param {string} path @returns {any} the resource */
	const res = path => washer.resources.find(r => r.path === path);

	it('makes the operational state writable for start/pause/stop', () => {
		const state = res(OPERATIONAL_PATH).props[`${PREFIX}state`];
		expect(state.write).to.equal(true);
		expect(OPERATIONAL_PATH).to.equal('operational/state/vs/0');
	});

	it('exposes the program as a control, read/written through the options token', () => {
		const course = res('course/vs/0');
		expect(course.group).to.equal('control');
		expect(course.onlyKnownProps).to.equal(true);
		const program = course.props[`${PREFIX}options`];
		expect(program.id).to.equal('program');
		expect(program.write).to.equal(true);
		expect(program.readToken).to.equal('Course');
		expect(program.writeToken).to.equal('Course');
		expect(program.stateLabels).to.equal(WASHER_COURSES_TABLE_02);
	});

	it('reads the remote-control (Smart Control) status', () => {
		const rc = res('remotectrl/0');
		expect(rc.group).to.equal('diagnostics');
		expect(rc.props.value.type).to.equal('boolean');
	});

	it('labels the Table_02 programs', () => {
		expect(WASHER_COURSES_TABLE_02['1C']).to.equal('Eco 40-60');
		expect(WASHER_COURSES_TABLE_02['22']).to.equal('Wolle');
	});
});
