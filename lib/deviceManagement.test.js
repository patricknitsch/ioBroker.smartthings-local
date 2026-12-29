'use strict';

/* global describe, it */

const { expect } = require('chai');
const { SmartthingsDeviceManagement, toOptions } = require('./deviceManagement');

describe('deviceManagement: toOptions', () => {
	it('maps a states object to label/value options', () => {
		expect(toOptions({ 40: '40', 60: '60' })).to.deep.equal([
			{ label: '40', value: '40' },
			{ label: '60', value: '60' },
		]);
	});

	it('keeps separate labels and values', () => {
		expect(toOptions({ cold: 'Cold', warm: 'Warm' })).to.deep.equal([
			{ label: 'Cold', value: 'cold' },
			{ label: 'Warm', value: 'warm' },
		]);
	});

	it('maps an array of values', () => {
		expect(toOptions(['eco', 'normal'])).to.deep.equal([
			{ label: 'eco', value: 'eco' },
			{ label: 'normal', value: 'normal' },
		]);
	});

	it('returns an empty list when there are no states', () => {
		expect(toOptions(undefined)).to.deep.equal([]);
	});
});

describe('SmartthingsDeviceManagement: device report', () => {
	/** @param {() => Promise<any>} createDeviceReport - Answer of the adapter. */
	async function open(createDeviceReport) {
		const calls = { closed: 0, message: /** @type {any} */ (null), form: /** @type {any} */ (null) };
		const context = {
			openProgress: async () => ({ close: async () => void calls.closed++ }),
			showMessage: async (/** @type {any} */ text) => void (calls.message = text),
			showForm: async (/** @type {any} */ schema, /** @type {any} */ options) => void (calls.form = { schema, options }),
		};
		const self = { adapter: { createDeviceReport, log: { warn: () => undefined } } };
		await SmartthingsDeviceManagement.prototype._deviceReport.call(/** @type {any} */ (self), 'dryer', /** @type {any} */ (context));
		return calls;
	}

	it('shows the report as text to copy', async () => {
		const calls = await open(async () => ({ format: 'x' }));
		expect(calls.closed).to.equal(1);
		expect(calls.form.options.data.report).to.equal('{"format":"x"}');
		expect(calls.form.options.buttons[0].copyToClipboardAttr).to.equal('report');
	});

	it('explains a failed report and closes the progress dialog', async () => {
		for (const answer of [async () => null, async () => Promise.reject(new Error('lost'))]) {
			const calls = await open(answer);
			expect(calls.closed).to.equal(1);
			expect(calls.form).to.equal(null);
			expect(calls.message.en).to.include('must be connected');
		}
	});
});
