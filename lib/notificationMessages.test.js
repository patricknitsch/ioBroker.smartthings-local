'use strict';

/* global describe, it */

const { expect } = require('chai');
const { CATEGORIES, notificationMessage } = require('./notificationMessages');

describe('notificationMessages: CATEGORIES', () => {
	it('maps every category to a severity and a config flag', () => {
		for (const [name, meta] of Object.entries(CATEGORIES)) {
			expect(['info', 'notify', 'alert'], name).to.include(meta.severity);
			expect(meta.config, name)
				.to.be.a('string')
				.and.match(/^notify/);
		}
	});

	it('covers the categories the adapter raises', () => {
		expect(Object.keys(CATEGORIES).sort()).to.deep.equal([
			'childLock',
			'deviceConnection',
			'deviceFault',
			'programFinished',
			'programStarted',
		]);
	});
});

describe('notificationMessages: notificationMessage', () => {
	it('builds the German text with the device name', () => {
		expect(notificationMessage('programFinished', 'de', { device: 'Waschmaschine' })).to.equal(
			'Waschmaschine: Das Programm ist fertig.',
		);
	});

	it('builds the English text', () => {
		expect(notificationMessage('programFinished', 'en', { device: 'Washer' })).to.equal(
			'Washer: the program has finished.',
		);
	});

	it('includes the runtime in the program-started message, and omits it when unknown', () => {
		expect(notificationMessage('programStarted', 'de', { device: 'Waschmaschine', value: '01:12' })).to.equal(
			'Waschmaschine: Programm gestartet (Laufzeit 01:12).',
		);
		expect(notificationMessage('programStarted', 'en', { device: 'Washer' })).to.equal('Washer: program started.');
	});

	it('falls back to English for an unknown language', () => {
		expect(notificationMessage('deviceOffline', 'xx', { device: 'Washer' })).to.equal('Washer: is offline.');
	});

	it('fills in the child-lock value', () => {
		expect(notificationMessage('childLock', 'de', { device: 'Washer', value: 'Run' })).to.equal(
			'Washer: Die Kindersicherung wurde auf Run geändert.',
		);
	});

	it('distinguishes online and offline', () => {
		expect(notificationMessage('deviceOnline', 'en', { device: 'Washer' })).to.equal('Washer: is back online.');
		expect(notificationMessage('deviceOffline', 'en', { device: 'Washer' })).to.equal('Washer: is offline.');
	});

	it('returns an empty string for an unknown message id', () => {
		expect(notificationMessage('nope', 'en', { device: 'Washer' })).to.equal('');
	});
});
