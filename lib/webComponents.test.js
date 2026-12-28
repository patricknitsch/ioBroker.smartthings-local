'use strict';

/* global describe, it */

const { expect } = require('chai');
const { getWasherOptions } = require('./webComponents');

/**
 * @param {object[]} devices - Fake devices the adapter returns.
 * @returns {Parameters<typeof getWasherOptions>[0]} A minimal fake adapter.
 */
function fakeAdapter(devices) {
	return { getDevicesAsync: async () => /** @type {ioBroker.DeviceObject[]} */ (devices), namespace: 'smartthings-local.0' };
}

describe('webComponents: getWasherOptions', () => {
	it('lists configured appliances with full id as value and name as label', async () => {
		const options = await getWasherOptions(
			fakeAdapter([
				{ _id: 'smartthings-local.0.washer', common: { name: 'Washer' }, native: { host: '1.2.3.4' } },
			]),
		);
		expect(options).to.deep.equal([{ value: 'smartthings-local.0.washer', label: 'Washer' }]);
	});

	it('ignores devices without a host', async () => {
		const options = await getWasherOptions(
			fakeAdapter([
				{ _id: 'smartthings-local.0.a', common: { name: 'A' }, native: { host: '1.2.3.4' } },
				{ _id: 'smartthings-local.0.b', common: { name: 'B' }, native: {} },
			]),
		);
		expect(options).to.deep.equal([{ value: 'smartthings-local.0.a', label: 'A' }]);
	});

	it('falls back to the leaf id when the name is empty and sorts by label', async () => {
		const options = await getWasherOptions(
			fakeAdapter([
				{ _id: 'smartthings-local.0.zeta', common: { name: 'Zeta' }, native: { host: '1' } },
				{ _id: 'smartthings-local.0.kitchen', common: {}, native: { host: '2' } },
			]),
		);
		expect(options).to.deep.equal([
			{ value: 'smartthings-local.0.kitchen', label: 'kitchen' },
			{ value: 'smartthings-local.0.zeta', label: 'Zeta' },
		]);
	});

	it('reads the English name from a multilingual name object', async () => {
		const options = await getWasherOptions(
			fakeAdapter([
				{
					_id: 'smartthings-local.0.washer',
					common: { name: { en: 'Washer', de: 'Waschmaschine' } },
					native: { host: '1.2.3.4' },
				},
			]),
		);
		expect(options).to.deep.equal([{ value: 'smartthings-local.0.washer', label: 'Washer' }]);
	});
});
