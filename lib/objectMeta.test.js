'use strict';

const { expect } = require('chai');
const fs = require('node:fs');
const path = require('node:path');
const { CHANNEL_NAMES, STATE_NAMES, stateName, commonChanges } = require('./objectMeta');
const { DEVICES } = require('./deviceTypes');
const { MODE_NAMES } = require('./ovenCooking');

const I18N = path.join(__dirname, '..', 'admin', 'i18n');

/** @param {string} key */
const translate = key => ({ en: key, de: `de ${key}` });

describe('objectMeta', () => {
	it('has a translation in every language for all names of channels, states, programs and modes', () => {
		const keys = new Set([...Object.values(CHANNEL_NAMES), ...Object.values(STATE_NAMES), ...Object.values(MODE_NAMES)]);
		keys.delete('Smart Control'); // product name
		for (const device of DEVICES) {
			for (const res of device.resources) {
				for (const prop of Object.values(res.props || {})) {
					for (const meta of [prop, ...Object.values(prop.models || {})]) {
						Object.values(meta.stateLabels || {}).forEach(label => keys.add(label));
					}
				}
			}
		}
		for (const file of fs.readdirSync(I18N)) {
			const words = JSON.parse(fs.readFileSync(path.join(I18N, file), 'utf8'));
			expect([...keys].filter(key => !words[key]), file).to.deep.equal([]);
		}
	});

	it('names a channel for every resource and every time in minutes', () => {
		for (const device of DEVICES) {
			for (const res of device.resources) {
				expect(CHANNEL_NAMES, `${device.id} ${res.channel}`).to.have.property(res.channel);
				for (const { minutes } of Object.values(res.props || {})) {
					expect(!minutes || STATE_NAMES[minutes], `${device.id} ${minutes}`).to.be.ok;
				}
			}
		}
	});

	it('names states, lists of supported values and unknown properties', () => {
		expect(stateName('washer', 'spinLevel', translate)).to.deep.equal({ en: 'Spin speed', de: 'de Spin speed' });
		expect(stateName('alarms', 'items', translate)).to.deep.equal({ en: 'Active alarms', de: 'de Active alarms' });
		expect(stateName('washer', 'supportedSpinLevel', translate)).to.deep.equal({
			en: 'Supported values: Spin speed',
			de: 'de Supported values: de Spin speed',
		});
		expect(stateName('information', 'diagMnid', translate)).to.equal('diagMnid');
	});

	it('takes back the write access of an indicator', () => {
		const wanted = { name: 'value', role: 'indicator', write: false };
		expect(commonChanges({ ...wanted, write: true }, wanted, 'value')).to.deep.equal({ write: false });
	});

	it('replaces the former default name and role, and adds the limits', () => {
		const wanted = { name: translate('Progress'), role: 'value.progress', write: false, min: 0, max: 100 };
		const old = { name: 'progressPercentage', role: 'value', write: false };
		expect(commonChanges(old, wanted, 'progressPercentage')).to.deep.equal({
			name: wanted.name,
			role: 'value.progress',
			min: 0,
			max: 100,
		});
		expect(commonChanges(wanted, wanted, 'progressPercentage')).to.equal(null);
	});

	it('replaces the former translated name of a folder', () => {
		const wanted = { name: { en: 'Sensors', de: 'Sensoren', fr: 'Capteurs' } };
		const oldName = { en: 'Sensors', de: 'Sensoren' };
		expect(commonChanges({ name: { de: 'Sensoren', en: 'Sensors' } }, wanted, oldName)).to.deep.equal(wanted);
		expect(commonChanges(wanted, wanted, oldName)).to.equal(null);
	});

	it('keeps a name and a role the user changed', () => {
		const wanted = { name: translate('Program'), role: 'text', write: true };
		expect(commonChanges({ name: 'Mein Programm', role: 'level.mode', write: true }, wanted, 'program')).to.equal(null);
	});

	it('updates the labels of the values', () => {
		const wanted = { states: { Convection: 'Fan heat' } };
		expect(commonChanges({ states: { Convection: 'Umluft' } }, wanted, 'mode')).to.deep.equal(wanted);
	});
});
