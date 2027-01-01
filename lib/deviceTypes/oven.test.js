'use strict';

/* global describe, it */

const { expect } = require('chai');
const { fromDeviceRt } = require('./index');
const { oven } = require('./oven');

describe('deviceTypes/oven: definition', () => {
	it('is resolved from its OCF device type', () => {
		expect(fromDeviceRt(['oic.wk.d', 'oic.d.oven'])).to.equal(oven);
	});

	it('offers only lamp and sound for writing, never the state', () => {
		for (const res of oven.resources) {
			for (const meta of Object.values(res.props || {})) {
				expect(meta.write, meta.id).to.equal(undefined);
			}
		}
		const switches = oven.resources.flatMap(res => res.optionSwitches || []);
		expect(switches.map(sw => sw.id)).to.deep.equal(['lamp', 'sound']);
		expect(switches.every(sw => sw.role === 'switch')).to.equal(true);
	});
});
