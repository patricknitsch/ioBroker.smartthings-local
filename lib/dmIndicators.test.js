'use strict';

/* global describe, it */

const { expect } = require('chai');
const { instanceIndicators, icon } = require('./dmIndicators');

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
