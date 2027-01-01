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

describe('SmartthingsDeviceManagement: general functions', () => {
	/**
	 * Change the program in the dialog.
	 *
	 * @param {boolean} smartControl - Whether Smart Control is on.
	 */
	async function change(smartControl) {
		/** @type {any[]} */
		const written = [];
		/** @type {any[]} */
		const messages = [];
		const base = 'smartthings-local.0.dw';
		const adapter = {
			namespace: 'smartthings-local.0',
			getObjectAsync: async (/** @type {string} */ id) =>
				id === `${base}.control.course.program` ? { common: { write: true, states: { '8A': 'Eco' } } } : null,
			getStateAsync: async (/** @type {string} */ id) => ({ val: id.endsWith('.remoteControl.value') ? smartControl : '82' }),
			setStateAsync: async (/** @type {string} */ id, /** @type {any} */ state) => void written.push([id, state]),
			needsSmartControl: () => true,
		};
		const self = Object.assign(Object.create(SmartthingsDeviceManagement.prototype), { adapter });
		await self._editGeneralFunctions('dw', {
			showForm: async () => ({ program: '8A' }),
			showMessage: async (/** @type {any} */ text) => void messages.push(text.en),
		});
		return { written, messages };
	}

	it('sends nothing and explains why while Smart Control is off', async () => {
		const { written, messages } = await change(false);
		expect(written).to.deep.equal([]);
		expect(messages[0]).to.include('Remote control is switched off');
	});

	it('sends the change while Smart Control is on', async () => {
		const { written } = await change(true);
		expect(written).to.deep.equal([['smartthings-local.0.dw.control.course.program', { val: '8A', ack: false }]]);
	});
});

describe('SmartthingsDeviceManagement: oven', () => {
	/**
	 * Press start or stop.
	 *
	 * @param {string} command - The command.
	 * @param {boolean} confirmed - Answer to the question before a start.
	 * @param {any} problem - Answer of the adapter.
	 */
	async function press(command, confirmed, problem) {
		/** @type {string[]} */
		const log = [];
		const adapter = {
			namespace: 'smartthings-local.0',
			getObjectAsync: async () => ({ common: { states: { Defrost: 'Auftauen' } } }),
			getStateAsync: async (/** @type {string} */ id) => ({
				val: id.endsWith('.mode') ? 'Defrost' : id.endsWith('.temperature') ? 30 : 1,
			}),
			startOven: async () => (log.push('start'), problem),
			stopOven: async () => (log.push('stop'), problem),
		};
		const self = Object.assign(Object.create(SmartthingsDeviceManagement.prototype), { adapter });
		await self._ovenCommand(
			'oven',
			{
				showConfirmation: async (/** @type {any} */ text) => (log.push(text.de), confirmed),
				showMessage: async (/** @type {any} */ text) => void log.push(text.de),
			},
			command,
		);
		return log;
	}

	it('asks before a start and shows why it was refused', async () => {
		const question = 'Backofen starten? Auftauen, 30 °C, 1 min';
		expect(await press('start', false, null)).to.deep.equal([question]);
		expect(await press('start', true, null)).to.deep.equal([
			question,
			'start',
			'Der Start wurde an den Backofen gesendet.',
		]);
		expect(await press('start', true, { en: 'x', de: 'Tür offen.' })).to.deep.equal([question, 'start', 'Tür offen.']);
	});

	it('stops without a question', async () => {
		expect((await press('stop', false, null))[0]).to.equal('stop');
	});
});
