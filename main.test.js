'use strict';

/* global describe, it, beforeEach */

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
// the real translations; only this file, as the package itself needs a js-controller
const I18n = require(path.join(path.dirname(require.resolve('@iobroker/adapter-core')), 'i18n.js'));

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
		exports: { Adapter, I18n },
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

describe('main – appliances', () => {
	/**
	 * Connects an appliance with the given resources; a missing path times out.
	 *
	 * @param {Record<string, unknown>} resources representation by path
	 * @param {Record<string, any>} [objects] objects that already exist
	 * @returns {Promise<{ adapter: any, objects: Record<string, any>, states: Record<string, unknown>, conn: any, posts: any[] }>}
	 */
	async function connect(resources, objects = {}) {
		await I18n.init(path.join(__dirname, 'admin'), 'de');
		const adapter = /** @type {any} */ (loadAdapter()({}));
		const states = {};
		adapter.setObjectNotExistsAsync = async (id, obj) => void (objects[id] = objects[id] || obj);
		adapter.extendObjectAsync = async (id, obj) => void Object.assign(objects[id].common, obj.common);
		adapter.setState = async (id, state) => void (states[id] = state?.val === undefined ? state : state.val);
		adapter.setStateChangedAsync = adapter.setState;
		adapter.setInterval = () => undefined;
		adapter.setTimeout = () => undefined;
		adapter.clearTimeout = () => undefined;
		adapter.getObjectAsync = async id => objects[id];
		adapter.getStateAsync = async id => (id in states ? { val: states[id] } : null);
		const posts = [];
		const client = {
			get: async path => {
				if (!(path in resources)) {
					throw new Error(`timeout on GET /${path}`);
				}
				return { code: 0x45, data: resources[path] };
			},
			observe: async () => undefined,
			post: async (path, body) => {
				posts.push({ path, body });
				return { code: 0x44, data: null };
			},
		};
		const conn = { dev: { id: 'd' }, client, resourceByPath: new Map(), deviceType: null, notify: {} };
		adapter.conns.set('d', conn);
		await adapter.onConnected(conn);
		return { adapter, objects, states, conn, posts };
	}

	const P = 'x.com.samsung.da.';

	it('sets up a dishwasher that does not answer /oic/d', async () => {
		const { adapter, objects, states, conn } = await connect({
			'oic/res': [{ links: [{ href: '/oic/d', rt: ['oic.wk.d', 'oic.d.dishwasher'] }] }],
			'oic/p': {},
			'dishwasher/vs/0': { [`${P}rinseLevel`]: '4', [`${P}supportedRinseLevel`]: ['0', '4'] },
			'course/vs/0': { [`${P}options`]: ['Course_8A', 'Sound_On'] },
			'alarms/vs/0': { [`${P}items`]: [{ [`${P}code`]: 'SaltA_Empty' }] },
		});
		expect(conn.deviceType.id).to.equal('dishwasher');
		expect(states['d.config.dishwasher.rinseLevel']).to.equal('4');
		expect(objects['d.config.dishwasher.rinseLevel'].common.states).to.deep.equal({ 0: '0', 4: '4' });
		expect(states['d.control.course.program']).to.equal('8A');
		expect(states['d.control.course.sound']).to.equal(true);
		expect(objects['d.control.course.sound'].common.write).to.equal(false);
		expect([...adapter.writeMap.keys()]).to.deep.equal(['smartthings-local.0.d.config.dishwasher.rinseLevel']);
		expect(conn.notify.alarmActive).to.equal(false);
	});

	it('corrects objects of an older version and keeps what the user changed', async () => {
		const state = (name, role, write, more) => ({ type: 'state', common: { name, role, read: true, write, ...more } });
		const { objects, states } = await connect(
			{
				'oic/d': { rt: ['oic.wk.d', 'oic.d.washer'], n: 'Washer' },
				'oic/p': {},
				'operational/state/vs/0': { [`${P}progressPercentage`]: '1' },
				'energy/consumption/vs/0': { [`${P}cumulativePower`]: '686600' },
				'washer/vs/0': { [`${P}spinLevel`]: '1400', [`${P}supportedSpinLevel`]: ['800', '1400'] },
				'course/vs/0': { [`${P}options`]: ['Course_22'] },
				'remotectrl/0': { value: false },
			},
			{
				'd.sensors': { type: 'folder', common: { name: { en: 'Sensors', de: 'Sensoren' } } },
				'd.sensors.energy': { type: 'channel', common: { name: 'energy' } },
				'd.sensors.energy.cumulativePower': state('cumulativePower', 'value.power.consumption', false),
				'd.sensors.operationalState.progressPercentage': state('progressPercentage', 'value', false),
				'd.config.washer.spinLevel': state('Meine Drehzahl', 'level.speed', true),
				'd.diagnostics.remoteControl.value': state('value', 'indicator', true),
				'd.info.deviceName': state('Device name', 'text', false),
			},
		);
		const common = id => objects[id].common;
		expect(common('d.sensors').name.fr).to.equal('Capteurs');
		expect(common('d.sensors.energy').name.de).to.equal('Energie');
		expect(common('d.sensors.energy.cumulativePower').role).to.equal('value.energy.consumed');
		expect(common('d.sensors.energy.cumulativePower').name.de).to.equal('Gesamter Energieverbrauch');
		expect(common('d.sensors.operationalState.progressPercentage')).to.include({
			role: 'value.progress',
			min: 0,
			max: 100,
		});
		expect(common('d.config.washer.spinLevel')).to.include({ name: 'Meine Drehzahl', role: 'level.speed' });
		expect(common('d.diagnostics.remoteControl.value').write).to.equal(false);
		expect(common('d.info.deviceName').role).to.equal('info.name');
		expect(common('d.control.course.program').states['22']).to.equal('Wolle');
		expect(states['d.control.course.program']).to.equal('22');
		expect(states['d.info.unreach']).to.equal(false);
	});

	it('offers start, pause and stop as buttons and the times in minutes', async () => {
		const settle = () => new Promise(resolve => setTimeout(resolve, 20));
		const resources = {
			'oic/d': { rt: ['oic.wk.d', 'oic.d.washer'] },
			'oic/p': {},
			'operational/state/vs/0': {
				[`${P}state`]: 'Ready',
				[`${P}remainingTime`]: '02:44:00',
				[`${P}delayEndTime`]: 'unknown',
			},
			'remotectrl/0': { value: true },
		};
		const { adapter, objects, states, conn, posts } = await connect(resources);
		expect(states['d.sensors.operationalState.remainingTime']).to.equal('02:44:00');
		expect(states['d.sensors.operationalState.remainingMinutes']).to.equal(164);
		expect(states['d.sensors.operationalState.delayEndMinutes']).to.equal(null);
		expect(objects['d.sensors.operationalState.state'].common.states).to.deep.equal({
			Ready: 'Bereit',
			Run: 'Läuft',
			Pause: 'Pausiert',
		});
		expect(objects['d.control.operation'].type).to.equal('channel');
		expect(objects['d.control.operation.start'].common).to.include({ role: 'button.start', read: false, write: true });

		const press = (leaf, val = true) =>
			adapter.onStateChange(`smartthings-local.0.d.control.operation.${leaf}`, { val, ack: false });
		press('start', false);
		press('start');
		press('pause');
		press('stop');
		await settle();
		expect(posts.map(p => p.body[`${P}state`])).to.deep.equal(['Run', 'Pause', 'Ready']);
		expect(states['smartthings-local.0.d.control.operation.start']).to.equal(true);

		conn.remoteControlOn = false; // Smart Control off: nothing is sent
		press('start');
		await settle();
		expect(posts).to.have.length(3);
	});

	it('sets up an oven that cannot be started remotely', async () => {
		const { adapter, objects, states, conn } = await connect({
			'oic/d': { rt: ['oic.wk.d', 'oic.d.oven'] },
			'oic/p': {},
			'temperatures/vs/0': { [`${P}items`]: [{ [`${P}id`]: '0', [`${P}desired`]: '180', [`${P}current`]: '95' }] },
			'doors/vs/0': { [`${P}items`]: [{ [`${P}openState`]: 'Close' }] },
			'mode/vs/0': { [`${P}modes`]: ['Convection'], [`${P}options`]: ['UpperLamp_Off'], [`${P}modeSpec`]: '[]' },
			'alarms/vs/0': { [`${P}items`]: [{ [`${P}code`]: 'OV_E_OFF' }] },
			'remotectrl/vs/0': { [`${P}remoteControlEnabled`]: 'false' },
		});
		expect(conn.deviceType.id).to.equal('oven');
		expect(states['d.sensors.temperature.desired']).to.equal(180);
		expect(states['d.sensors.temperature.current']).to.equal(95);
		expect(states['d.sensors.door.openState']).to.equal('Close');
		expect(states['d.sensors.mode.mode']).to.equal('Convection');
		expect(states['d.sensors.mode.lamp']).to.equal(false);
		expect(objects).to.not.have.property('d.sensors.mode.modeSpec');
		expect(states['d.diagnostics.remoteControl.value']).to.equal(false);
		expect(conn.remoteControlOn).to.equal(false);
		expect(conn.notify.alarmActive).to.equal(false);
		expect([...adapter.writeMap.keys()]).to.deep.equal(['smartthings-local.0.d.sensors.mode.lamp']);
		expect(adapter.cookingMap.size).to.equal(0);
	});

	describe('oven', () => {
		const ID = 'smartthings-local.0.d.control.cooking.';
		/** @returns {Record<string, unknown>} resources of an idle oven */
		const oven = () => ({
			'oic/d': { rt: ['oic.wk.d', 'oic.d.oven'] },
			'oic/p': {},
			'operational/state/vs/0': { [`${P}state`]: 'Ready' },
			'doors/vs/0': { [`${P}items`]: [{ [`${P}openState`]: 'Close' }] },
			'mode/vs/0': {
				[`${P}modes`]: ['NoOperation'],
				[`${P}supportedModes`]: ['Convection', 'Defrost'],
				[`${P}defaultMode`]: 'Convection',
				[`${P}options`]: ['UpperLamp_Off', 'Sound_On'],
				[`${P}modeSpec`]: JSON.stringify(
					[
						['Convection', '250', '160'],
						['Defrost', '60', '30'],
					].map(([mode, tempMaxC, tempDefaultC]) => ({
						mode,
						control: 'Start&Setting',
						tempMinC: '30',
						tempMaxC,
						tempDefaultC,
						tempIntervalC: '5',
						timeMin: '00:01:00',
						timeMax: '23:59:00',
						timeDefault: '01:00:00',
					})),
				),
			},
			'remotectrl/vs/0': { [`${P}remoteControlEnabled`]: 'true' },
		});
		const settle = () => new Promise(resolve => setImmediate(resolve));

		it('keeps the settings for the next start and sends them with it', async () => {
			const { adapter, objects, states, posts } = await connect(oven());
			expect(states['d.control.cooking.mode']).to.equal('Convection');
			expect(states['d.control.cooking.temperature']).to.equal(160);
			expect(states['d.control.cooking.duration']).to.equal(60);
			expect(objects['d.sensors.operationalState.state'].common.write).to.equal(false);

			adapter.config.allowOvenStart = true;
			adapter.onStateChange(`${ID}mode`, { val: 'Defrost', ack: false });
			adapter.onStateChange(`${ID}temperature`, { val: 30, ack: false });
			adapter.onStateChange(`${ID}duration`, { val: 1, ack: false });
			await settle();
			expect(posts).to.deep.equal([]);

			adapter.onStateChange(`${ID}start`, { val: false, ack: false });
			adapter.onStateChange(`${ID}start`, { val: true, ack: false });
			adapter.onStateChange(`${ID}start`, { val: true, ack: false }); // pressed twice
			await settle();
			expect(posts.map(p => p.path)).to.deep.equal(['device/0']);
			expect(posts[0].body[1].rep).to.deep.equal({ [`${P}modes`]: ['Defrost'] });
			expect(posts[0].body[3].rep[`${P}operationTime`]).to.equal('00:01:00');
			expect(states['smartthings-local.0.d.control.cooking.start']).to.equal(true);
		});

		it('starts only when it is allowed, possible and not stopped meanwhile', async () => {
			const resources = oven();
			const { adapter, conn, posts } = await connect(resources);
			expect((await adapter.startOven('d')).en).to.include('not allowed');
			adapter.config.allowOvenStart = true;
			conn.cooking.temperature = 300;
			expect((await adapter.startOven('d')).en).to.include('temperature');
			conn.cooking.temperature = 160;
			// changed at the appliance without a notification
			resources['doors/vs/0'] = { [`${P}items`]: [{ [`${P}openState`]: 'Open' }] };
			expect((await adapter.startOven('d')).en).to.include('door');
			delete resources['doors/vs/0'];
			expect((await adapter.startOven('d')).en).to.include('no answer');
			resources['doors/vs/0'] = oven()['doors/vs/0'];
			expect(posts).to.deep.equal([]);

			const start = adapter.startOven('d');
			await adapter.stopOven('d');
			expect((await start).en).to.include('stopped');
			expect(posts).to.deep.equal([{ path: 'operational/state/vs/0', body: { [`${P}state`]: 'Ready' } }]);
			expect(await adapter.startOven('d')).to.equal(null);
		});

		it('stops with remote control off and switches the lamp', async () => {
			const resources = oven();
			resources['remotectrl/vs/0'] = { [`${P}remoteControlEnabled`]: 'false' };
			const { adapter, posts } = await connect(resources);
			adapter.onStateChange(`${ID}stop`, { val: true, ack: false });
			adapter.onStateChange('smartthings-local.0.d.sensors.mode.lamp', { val: true, ack: false });
			await settle();
			expect(posts).to.deep.equal([
				{ path: 'operational/state/vs/0', body: { [`${P}state`]: 'Ready' } },
				{ path: 'mode/vs/0', body: { [`${P}options`]: ['UpperLamp_On'] } },
			]);
		});

		it('reports an oven that confirmed the start but stays idle', async () => {
			const { adapter, conn } = await connect(oven());
			const warnings = [];
			adapter.log.warn = text => void warnings.push(text);
			await adapter.checkOvenStarted(conn);
			expect(warnings).to.have.length(1);
		});
	});
});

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
