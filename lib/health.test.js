'use strict';

/* global describe, it */

const { expect } = require('chai');
const { COMMAND, collectHealth } = require('./health');

/**
 * Checks the limits admin applies to a finding (adapterhealth.md).
 *
 * @param {object[]} findings answer
 */
function expectValid(findings) {
	expect(findings.length).to.be.at.most(20);
	const keys = new Set();
	for (const f of /** @type {any[]} */ (findings)) {
		expect(f.check).to.match(/^[A-Za-z0-9_-]{1,64}$/);
		expect(['error', 'warning', 'info']).to.include(f.severity);
		expect(['running', 'config', 'devices', 'security', 'recovery', 'tidy']).to.include(f.lens);
		for (const lang of ['en', 'de']) {
			expect(f.title[lang], `${f.check} title ${lang}`).to.be.a('string').and.not.empty;
			expect(f.title[lang].length).to.be.at.most(120);
			expect(f.message[lang], `${f.check} message ${lang}`).to.be.a('string').and.not.empty;
			expect(f.message[lang].length).to.be.at.most(500);
		}
		if (f.link !== undefined) {
			expect(f.link).to.match(/^(#|https?:\/\/)/);
		}
		const key = `${f.check}\n${f.subject || ''}`;
		expect(keys.has(key), `duplicate ${key}`).to.equal(false);
		keys.add(key);
	}
}

describe('health: collectHealth', () => {
	it('answers getHealth', () => {
		expect(COMMAND).to.equal('getHealth');
	});

	it('reports nothing when all is well', () => {
		expect(collectHealth(undefined)).to.deep.equal([]);
		expect(
			collectHealth({ noDevices: false, certificateFailed: false, unsupported: [], faults: [] }),
		).to.deep.equal([]);
	});

	it('reports every known condition once', () => {
		const findings = collectHealth({
			noDevices: true,
			certificateFailed: true,
			unsupported: ['Dryer'],
			faults: ['Washer', 'Basement washer'],
		});
		expectValid(findings);
		expect(findings.map(f => [f.check, f.subject])).to.deep.equal([
			['noDevices', undefined],
			['certificateFailed', undefined],
			['unsupportedDevice', 'Dryer'],
			['deviceFault', 'Washer'],
			['deviceFault', 'Basement washer'],
		]);
	});

	it('rates a fault as an error of the devices', () => {
		expect(collectHealth({ faults: ['Washer'] })[0]).to.include({
			check: 'deviceFault',
			severity: 'error',
			lens: 'devices',
		});
	});
});
