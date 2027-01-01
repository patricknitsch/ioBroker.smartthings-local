'use strict';

/* global describe, it */

const { expect } = require('chai');
const { PREFIX, fromDeviceRt, readPropValue } = require('./index');
const { dishwasher } = require('./dishwasher');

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

	it('keeps the machine state and the program read-only', () => {
		expect(props('operational/state/vs/0')[`${PREFIX}state`].write).to.equal(undefined);
		expect(props('course/vs/0')[`${PREFIX}options`].write).to.equal(undefined);
	});

	it('reads the program code and no power draw when it is not measured', () => {
		const program = props('course/vs/0')[`${PREFIX}options`];
		expect(readPropValue(program, ['CourseDefaultTimeSet_0097', 'Course_8A'])).to.equal('8A');
		const power = props('energy/consumption/vs/0')[`${PREFIX}instantaneousPower`];
		expect(readPropValue(power, '-500')).to.equal(null);
	});
});
