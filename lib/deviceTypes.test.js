'use strict';

/* global describe, it */

const { expect } = require('chai');
const { fromDeviceRt, PREFIX, washer } = require('./deviceTypes');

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
});
