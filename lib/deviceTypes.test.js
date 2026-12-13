'use strict';

/* global describe, it */

const { expect } = require('chai');
const { fromDeviceRt, legacyChannelSegments, PREFIX, washer } = require('./deviceTypes');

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
