'use strict';

/* global describe, it */

const { expect } = require('chai');
const { sendNotification, resolveInstance, getAliveInstanceId } = require('./notificationManager');

/**
 * A minimal fake adapter that records sendToAsync / setForeignStateAsync calls
 * and answers getForeignStatesAsync from a given map of alive states.
 *
 * @param {object} config - The adapter config.
 * @param {Record<string, {val: boolean}>} [alive] - system.adapter.*.alive states.
 * @returns {any} the fake adapter
 */
function fakeAdapter(config, alive = {}) {
	const sent = [];
	const foreign = [];
	return {
		config,
		sent,
		foreign,
		log: { debug() {}, warn() {} },
		getForeignStatesAsync: async () => alive,
		sendToAsync: async (instance, command, payload) => sent.push({ instance, command, payload }),
		setForeignStateAsync: async (id, val) => foreign.push({ id, val }),
	};
}

describe('notificationManager: getAliveInstanceId', () => {
	it('returns the lowest-numbered alive instance', async () => {
		const adapter = fakeAdapter(
			{},
			{
				'system.adapter.telegram.2.alive': { val: true },
				'system.adapter.telegram.0.alive': { val: true },
				'system.adapter.telegram.1.alive': { val: false },
			},
		);
		expect(await getAliveInstanceId(adapter, 'telegram')).to.equal('telegram.0');
	});

	it('returns null when no instance is alive', async () => {
		const adapter = fakeAdapter({}, { 'system.adapter.telegram.0.alive': { val: false } });
		expect(await getAliveInstanceId(adapter, 'telegram')).to.equal(null);
	});
});

describe('notificationManager: resolveInstance', () => {
	it('prefers the configured instance over auto-detect', async () => {
		const adapter = fakeAdapter({}, { 'system.adapter.telegram.0.alive': { val: true } });
		expect(await resolveInstance(adapter, 'telegram', 'telegram.3')).to.equal('telegram.3');
	});

	it('auto-detects when no instance is configured', async () => {
		const adapter = fakeAdapter({}, { 'system.adapter.telegram.1.alive': { val: true } });
		expect(await resolveInstance(adapter, 'telegram', '')).to.equal('telegram.1');
	});
});

describe('notificationManager: sendNotification', () => {
	it('does nothing when notifications are not enabled', async () => {
		const adapter = fakeAdapter({ notifyEnabled: false, notifyUseTelegram: true });
		await sendNotification(adapter, 'hello');
		expect(adapter.sent).to.deep.equal([]);
	});

	it('sends to the configured Telegram instance with the label prefix and user', async () => {
		const adapter = fakeAdapter({
			notifyEnabled: true,
			notifyUseTelegram: true,
			notifyInstanceTelegram: 'telegram.0',
			notifyUserTelegram: 'me',
		});
		await sendNotification(adapter, 'Washer: the program has finished.');
		expect(adapter.sent).to.have.length(1);
		expect(adapter.sent[0].instance).to.equal('telegram.0');
		expect(adapter.sent[0].command).to.equal('send');
		expect(adapter.sent[0].payload.user).to.equal('me');
		expect(adapter.sent[0].payload.text).to.contain('Washer: the program has finished.');
		expect(adapter.sent[0].payload.text).to.contain('SmartThings Local');
	});

	it('writes a Synology Chat message to the chosen channel state', async () => {
		const adapter = fakeAdapter(
			{
				notifyEnabled: true,
				notifyUseSynoChat: true,
				notifyInstanceSynoChat: 'synochat.0',
				notifyChannelSynoChat: 'general',
			},
			{},
		);
		await sendNotification(adapter, 'hi');
		expect(adapter.foreign).to.have.length(1);
		expect(adapter.foreign[0].id).to.equal('synochat.0.general.message');
	});

	it('does not send to a provider that is not enabled', async () => {
		const adapter = fakeAdapter({
			notifyEnabled: true,
			notifyUseTelegram: false,
			notifyInstanceTelegram: 'telegram.0',
		});
		await sendNotification(adapter, 'hello');
		expect(adapter.sent).to.deep.equal([]);
	});
});
