'use strict';

/* global describe, it */

const { expect } = require('chai');
const { getAdapterHelp } = require('./help');

describe('help: getAdapterHelp', () => {
	it('answers with a help text and the read-only help command', () => {
		const answer = getAdapterHelp('smartthings-local.0', { reconnectInterval: 15 });
		expect(answer.commands).to.deep.equal([
			{ command: 'help', write: false },
			{ command: 'getHealth', write: false },
			{ command: 'getStateUsages', write: false },
			{ command: 'getWashers', write: false },
		]);
		for (const { command } of answer.commands) {
			expect(answer.help).to.include(command);
		}
		for (const line of answer.help.split('\n')) {
			expect(line.length, line).to.be.at.most(120);
		}
		expect(answer.help).to.be.a('string');
		expect(answer.help).to.include('smartthings-local.0.<device>');
		expect(answer.help).to.include('<device>.config.washer.waterTemperature');
		expect(answer.help).to.include('<device>.info.connection');
		expect(answer.help).to.include('after\n  15 s');
	});

	it('uses the effective reconnect interval (default 15 s)', () => {
		expect(getAdapterHelp('smartthings-local.1', { reconnectInterval: 30 }).help).to.include('after\n  30 s');
		expect(getAdapterHelp('smartthings-local.1', {}).help).to.include('after\n  15 s');
		expect(getAdapterHelp('smartthings-local.1').help).to.include('smartthings-local.1');
	});
});
