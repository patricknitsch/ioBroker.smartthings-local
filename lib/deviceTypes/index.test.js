'use strict';

/* global describe, it */

const { expect } = require('chai');
const registry = require('./index');
const { washer } = require('./washer');

describe('deviceTypes registry', () => {
	it('resolves the washer from its OCF device type', () => {
		expect(registry.fromDeviceRt(['oic.wk.d', 'oic.d.washer'])).to.equal(washer);
	});

	it('returns null for an unknown device type', () => {
		expect(registry.fromDeviceRt(['oic.d.refrigerator'])).to.equal(null);
	});

	it('returns null when rt is missing or not an array', () => {
		expect(registry.fromDeviceRt(undefined)).to.equal(null);
		expect(registry.fromDeviceRt(/** @type {any} */ ('oic.d.washer'))).to.equal(null);
	});

	it('lists every device in the registry and indexes it by its resource types', () => {
		expect(registry.DEVICES).to.include(washer);
		for (const def of registry.DEVICES) {
			for (const rt of def.rt) {
				expect(registry.BY_RT[rt]).to.equal(def);
			}
		}
	});

	it('re-exports the shared helpers and constants the adapter uses', () => {
		for (const name of [
			'PREFIX',
			'GROUPS',
			'OPERATIONAL_PATH',
			'legacyChannelSegments',
			'readPropValue',
			'optionSwitchValue',
			'buildWriteBody',
			'WASHER_COURSES_TABLE_02',
		]) {
			expect(registry[name], name).to.not.equal(undefined);
		}
	});
});
