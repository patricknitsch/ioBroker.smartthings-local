'use strict';

/* global describe, it */

const { expect } = require('chai');
const { PREFIX, buildWriteBody, fromDeviceRt, metaForModel, modelName, readPropValue, settingsNeedSmartControl } = require('./index');
const { dishwasher } = require('./dishwasher');
const { alarmActive } = require('../notifications');

describe('deviceTypes/dishwasher: definition', () => {
	/** @param {string} path - Resource path. */
	const props = path => dishwasher.resources.find(r => r.path === path)?.props || {};

	it('is resolved from its OCF device type', () => {
		expect(fromDeviceRt(['oic.wk.d', 'oic.d.dishwasher'])).to.equal(dishwasher);
	});

	it('offers the four settings as writable with the values the appliance allows', () => {
		const settings = props('dishwasher/vs/0');
		expect(Object.values(settings).map(p => p.id)).to.deep.equal([
			'sanitize',
			'speedBooster',
			'selectedZone',
			'rinseLevel',
		]);
		for (const [key, meta] of Object.entries(settings)) {
			const name = key.slice(PREFIX.length);
			expect(meta.write, name).to.equal(true);
			expect(meta.supported).to.equal(`${PREFIX}supported${name[0].toUpperCase()}${name.slice(1)}`);
		}
	});

	it('can be started, paused and stopped through the machine state', () => {
		const state = props('operational/state/vs/0');
		expect(
			Object.values(state)
				.filter(p => p.write)
				.map(p => p.id),
		).to.deep.equal(['state']);
		expect(buildWriteBody(`${PREFIX}state`, 'Run')).to.deep.equal({ [`${PREFIX}state`]: 'Run' });
	});

	it('names and offers the programs only on the DW8700B series', () => {
		const program = props('course/vs/0')[`${PREFIX}options`];
		const model = modelName({ [`${PREFIX}description`]: 'DA_DW_TP1_21_COMMON_DW8700B/DD92-0008041_0002' });
		expect(model).to.equal('DW8700B');
		const own = metaForModel(program, model);
		expect(own?.write).to.equal(true);
		expect(own?.requiresSmartControl).to.equal(true);
		// the programs of the report in #45 (supportedOptions)
		expect(Object.keys(own?.stateLabels || {})).to.have.members(
			['82', '8A', 'A7', '85', '0C', '01', '8C', '0D', '8E', '8F', '8D'],
		);
		expect(own?.stateLabels?.['8A']).to.equal('Eco');
		expect(buildWriteBody(`${PREFIX}options`, '8A', own?.writeToken)).to.deep.equal({ [`${PREFIX}options`]: ['Course_8A'] });
		for (const other of [modelName({ [`${PREFIX}description`]: 'DA_DW_TP1_21_COMMON_DW5000C/DD92-1' }), modelName({}), undefined]) {
			expect(metaForModel(program, other)?.write).to.equal(undefined);
			expect(metaForModel(program, other)?.stateLabels).to.equal(undefined);
		}
	});

	it('reports no fault while a program runs normally', () => {
		const items = (/** @type {string[]} */ ...codes) => ({
			[`${PREFIX}items`]: codes.map(code => ({ [`${PREFIX}code`]: code, [`${PREFIX}state`]: 'Created' })),
		});
		expect(alarmActive(items('RinseA_Empty', 'DishA_Enable'), dishwasher.hintAlarms)).to.equal(false);
		expect(alarmActive(items('DishA_Enable', 'Other'), dishwasher.hintAlarms)).to.equal(true);
	});

	it('needs Smart Control for the settings when the model says so', () => {
		for (const meta of Object.values(props('dishwasher/vs/0'))) {
			expect(meta.requiresSmartControl).to.equal('model');
		}
		expect(settingsNeedSmartControl({ [`${PREFIX}isModelSettingWithoutSC`]: 'false' })).to.equal(true);
		expect(settingsNeedSmartControl({ [`${PREFIX}isModelSettingWithoutSC`]: 'true' })).to.equal(false);
		expect(settingsNeedSmartControl({})).to.equal(false);
		expect(settingsNeedSmartControl(null)).to.equal(false);
	});

	it('reads the program code and no power draw when it is not measured', () => {
		const program = props('course/vs/0')[`${PREFIX}options`];
		expect(readPropValue(program, ['CourseDefaultTimeSet_0097', 'Course_8A'])).to.equal('8A');
		const power = props('energy/consumption/vs/0')[`${PREFIX}instantaneousPower`];
		expect(readPropValue(power, '-500')).to.equal(null);
	});
});
