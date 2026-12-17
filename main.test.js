'use strict';

/* global describe, it, beforeEach */

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Loads main.js with a minimal stand-in for @iobroker/adapter-core, so the messages can be tested
 * without a js-controller.
 */
function loadAdapter() {
	const corePath = require.resolve('@iobroker/adapter-core');
	const mainPath = require.resolve('./main');
	const saved = require.cache[corePath];
	// an EventEmitter like the real adapter, so every 'message' listener is registered and called
	class Adapter extends EventEmitter {
		constructor() {
			super();
			this.config = {};
			this.namespace = 'smartthings-local.0';
			this.log = { debug() {}, info() {}, warn() {}, error() {} };
		}
	}
	require.cache[corePath] = /** @type {any} */ ({
		id: corePath,
		filename: corePath,
		loaded: true,
		exports: { Adapter },
	});
	delete require.cache[mainPath];
	try {
		return require('./main');
	} finally {
		delete require.cache[mainPath];
		if (saved) {
			require.cache[corePath] = saved;
		} else {
			delete require.cache[corePath];
		}
	}
}

describe('main – messages', () => {
	let adapter;
	let answers;

	/**
	 * @param {string} command message command
	 * @param {unknown} [message] message payload
	 * @returns {any} the answer sent back
	 */
	function ask(command, message = {}) {
		adapter.onMessage({ command, message, from: 'system.adapter.admin.0', callback: { id: 1 } });
		return answers.pop();
	}

	beforeEach(() => {
		adapter = /** @type {any} */ (loadAdapter()({}));
		answers = [];
		adapter.sendTo = (_to, _command, answer) => answers.push(answer);
	});

	it('answers an unknown command with an error and leaves dm:* to the Device Manager', () => {
		expect(ask('noSuchCommand')).to.deep.equal({ error: 'Unknown command: noSuchCommand' });
		expect(ask('dm:instanceInfo')).to.equal(undefined);
	});

	it('answers a Device Manager message exactly once', async () => {
		// as js-controller delivers it: to every 'message' listener of the adapter
		adapter.emit('message', { command: 'dm:instanceInfo', message: {}, from: 'admin', callback: { id: 1 } });
		await new Promise(resolve => setTimeout(resolve, 50));
		expect(answers).to.have.length(1);
		expect(answers[0]).to.have.property('apiVersion');
	});

	it('lists every command of onMessage in help', () => {
		const source = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
		const start = source.indexOf('\tonMessage(obj) {');
		const handler = source.slice(start, source.indexOf('\n\t}\n', start));
		const handled = [...handler.matchAll(/command === '([^']+)'/g)].map(m => m[1]);
		handled.push('getHealth', 'getStateUsages'); // compared through health.COMMAND / stateUsages.COMMAND
		const listed = ask('help').commands.map(c => c.command);
		expect(listed.sort()).to.deep.equal([...new Set(handled)].sort());
	});

	it('answers getHealth from the start and the connected appliances', () => {
		expect(ask('getHealth', { lang: 'en' })).to.deep.equal([]);
		const dev = id => ({ id, name: '', host: `${id}.local` });
		adapter.conns.set('w1', { dev: dev('w1'), deviceType: null, notify: {} });
		adapter.conns.set('w2', {
			dev: { ...dev('w2'), name: 'Washer' },
			deviceType: {},
			notify: { alarmActive: true },
		});
		adapter.conns.set('w3', { dev: dev('w3'), deviceType: null, notify: { alarmActive: true } });
		adapter.connectedDevices.add('w1');
		adapter.connectedDevices.add('w2');
		adapter.startProblems.certificateFailed = true;
		expect(ask('getHealth').map(f => [f.check, f.subject])).to.deep.equal([
			['certificateFailed', undefined],
			['unsupportedDevice', 'w1.local'],
			['deviceFault', 'Washer'],
		]);
	});

	it('answers getStateUsages from the settings', () => {
		adapter.config = { notifyEnabled: true, notifyUseSynoChat: true, notifyInstanceSynoChat: 'synochat.0' };
		const answer = ask('getStateUsages', { lang: 'en' });
		expect(answer.version).to.equal(1);
		expect(answer.usages.map(u => u.id)).to.deep.equal(['synochat.0.#.message']);
	});
});
