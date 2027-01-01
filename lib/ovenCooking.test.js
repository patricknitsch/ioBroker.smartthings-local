'use strict';

/* global describe, it */

const { expect } = require('chai');
const { startableModes, checkSettings, checkReady, startBody } = require('./ovenCooking');

const P = 'x.com.samsung.da.';
const SPEC = {
	control: 'Start&Setting',
	tempMinC: '30',
	tempMaxC: '250',
	tempDefaultC: '160',
	tempIntervalC: '5',
	timeMin: '00:01:00',
	timeMax: '23:59:00',
	timeDefault: '01:00:00',
};
const mode = {
	[`${P}supportedModes`]: ['Autocook', 'Convection', 'SteamClean', 'Broken'],
	[`${P}modes`]: ['NoOperation'],
	[`${P}modeSpec`]: JSON.stringify([
		{ ...SPEC, mode: 'Autocook', control: 'Setting' },
		{ ...SPEC, mode: 'Convection' },
		{ ...SPEC, mode: 'SteamClean', control: 'NotSupported' },
		{ ...SPEC, mode: 'Broken', tempMaxC: 'NotSupported' },
		{ ...SPEC, mode: 'NotListed' },
	]),
};

describe('ovenCooking', () => {
	it('offers only the modes the oven lets the network start', () => {
		expect(startableModes(mode)).to.deep.equal({
			Convection: {
				tempMin: 30,
				tempMax: 250,
				tempStep: 5,
				tempDefault: 160,
				timeMin: 1,
				timeMax: 1439,
				timeDefault: 60,
			},
		});
		for (const rep of [null, {}, { [`${P}modeSpec`]: '' }, { [`${P}modeSpec`]: '{}' }]) {
			expect(startableModes(rep)).to.deep.equal({});
		}
	});

	it('refuses settings outside the limits of the mode', () => {
		const modes = startableModes(mode);
		const ok = { mode: 'Convection', temperature: 180, duration: 30 };
		expect(checkSettings(modes, ok)).to.equal(null);
		for (const change of [
			{ mode: 'Autocook' },
			{ mode: 'constructor' },
			{ mode: null },
			{ temperature: 25 },
			{ temperature: 255 },
			{ temperature: 182 },
			{ temperature: '180' },
			{ temperature: null },
			{ duration: 0 },
			{ duration: 1440 },
			{ duration: 1.5 },
			{ duration: null },
		]) {
			expect(checkSettings(modes, { ...ok, ...change }), JSON.stringify(change)).to.be.an('object');
		}
	});

	it('is ready only with remote control on, the door closed and no cooking', () => {
		const ready = {
			remoteControl: { [`${P}remoteControlEnabled`]: 'true' },
			doors: { [`${P}items`]: [{ [`${P}openState`]: 'Close' }] },
			operational: { [`${P}state`]: 'Ready' },
			mode,
		};
		expect(checkReady(ready)).to.equal(null);
		for (const change of [
			{ remoteControl: { [`${P}remoteControlEnabled`]: 'false' } },
			{ doors: { [`${P}items`]: [{ [`${P}openState`]: 'Open' }] } },
			{ operational: { [`${P}state`]: 'Run' } },
			{ mode: { [`${P}modes`]: ['Convection'] } },
			// not reported
			{ remoteControl: null },
			{ doors: null },
			{ operational: null },
			{ mode: null },
		]) {
			expect(checkReady({ ...ready, ...change }), JSON.stringify(change)).to.be.an('object');
		}
	});

	it('builds one write with mode, temperature, duration and start', () => {
		expect(startBody({ mode: 'Defrost', temperature: 30, duration: 61 })).to.deep.equal([
			{ href: '/devices/0' },
			{ href: '/mode/vs/0', rep: { [`${P}modes`]: ['Defrost'] } },
			{
				href: '/temperatures/vs/0',
				rep: { [`${P}items`]: [{ [`${P}desired`]: '30', [`${P}id`]: '0', [`${P}unit`]: 'Celsius' }] },
			},
			{
				href: '/operational/state/vs/0',
				rep: { [`${P}operationTime`]: '01:01:00', [`${P}state`]: 'Run' },
			},
		]);
	});
});
