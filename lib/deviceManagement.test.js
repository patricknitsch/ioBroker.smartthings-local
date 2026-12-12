'use strict';

/* global describe, it */

const { expect } = require('chai');
const { toOptions } = require('./deviceManagement');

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
