'use strict';

/* global describe, it */

const { expect } = require('chai');
const { fromDeviceRt } = require('./index');
const { oven } = require('./oven');

describe('deviceTypes/oven: definition', () => {
	it('is resolved from its OCF device type', () => {
		expect(fromDeviceRt(['oic.wk.d', 'oic.d.oven'])).to.equal(oven);
	});

	it('offers nothing for writing', () => {
		for (const res of oven.resources) {
			for (const meta of Object.values(res.props || {})) {
				expect(meta.write, meta.id).to.equal(undefined);
			}
			for (const sw of res.optionSwitches || []) {
				expect(sw.readOnly, sw.id).to.equal(true);
			}
		}
	});
});
