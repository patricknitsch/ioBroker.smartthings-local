'use strict';

/* global describe, it */

const { expect } = require('chai');
const { deviceIndicators, instanceIndicators, icon } = require('./dmIndicators');

describe('dmIndicators: instanceIndicators', () => {
	it('shows the number of connected devices at the house icon', () => {
		const [conn] = instanceIndicators('smartthings-local.0');
		expect(conn.id).to.equal('connection');
		expect(conn.value).to.deep.equal({ stateId: 'smartthings-local.0.info.connectedDevices' });
		expect(conn.showValue).to.equal(true);
		expect(conn.hideIfEmpty).to.equal(false);
		const levels = conn.levels || [];
		expect(levels[0]).to.deep.equal({ min: 1, icon: icon('home', 'ok') });
		expect(levels[1].icon).to.equal(icon('home', 'warning'));
		expect(levels[1].text).to.deep.equal({ en: 'No device', de: 'Kein Gerät' });
	});
});

describe('dmIndicators: deviceIndicators', () => {
	const list = deviceIndicators('smartthings-local.0.washer');

	it('shows the selected program with its name', () => {
		const program = list.find(i => i.id === 'program');
		expect(program).to.not.equal(undefined);
		expect(program?.value).to.deep.equal({ stateId: 'smartthings-local.0.washer.control.course.program' });
		expect(program?.showValue).to.equal(true);
		expect(program?.levels).to.deep.include({ value: '1C', text: 'Eco 40-60' });
	});

	it('uses the program names of the appliance', () => {
		const program = deviceIndicators('smartthings-local.0.dishwasher', { '8A': 'Eco' }).find(i => i.id === 'program');
		expect(program?.levels).to.deep.include({ value: '8A', text: 'Eco' });
	});

	it('does not show the power draw', () => {
		expect(list.map(i => i.id)).to.not.include('instantaneousPower');
	});
});
