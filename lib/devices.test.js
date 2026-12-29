'use strict';

/* global describe, it */

const { expect } = require('chai');
const { DEFAULT_PORT, sanitizeId, normalizeDevices, assignIds } = require('./devices');

describe('devices', () => {
	describe('sanitizeId', () => {
		it('keeps valid characters', () => {
			expect(sanitizeId('washer-1')).to.equal('washer-1');
		});
		it('replaces invalid characters and collapses underscores', () => {
			expect(sanitizeId('Wasch maschine!')).to.equal('Wasch_maschine');
		});
		it('derives an id from an IP address', () => {
			expect(sanitizeId('192.168.20.197')).to.equal('192_168_20_197');
		});
		it('falls back to "device" for empty input', () => {
			expect(sanitizeId('   ')).to.equal('device');
			expect(sanitizeId(undefined)).to.equal('device');
		});
	});

	describe('normalizeDevices', () => {
		it('normalizes a device list and drops entries without a host', () => {
			const out = normalizeDevices({
				devices: [
					{ enabled: true, name: 'Washer', host: '192.168.20.197', port: 49154 },
					{ name: 'no host', host: '' },
					{ name: 'Dryer', host: 'dryer.local' },
				],
			});
			expect(out).to.have.length(2);
			expect(out[0]).to.deep.equal({ enabled: true, name: 'Washer', host: '192.168.20.197', port: 49154, protocol: 'auto' });
			expect(out[1]).to.deep.equal({ enabled: true, name: 'Dryer', host: 'dryer.local', port: DEFAULT_PORT, protocol: 'auto' });
		});

		it('accepts only known protocols', () => {
			const devices = ['tcp', 'udp', 'auto', 'x'].map(protocol => ({ host: 'a', protocol }));
			expect(normalizeDevices({ devices }).map(d => d.protocol)).to.deep.equal(['tcp', 'udp', 'auto', 'auto']);
		});

		it('respects enabled=false', () => {
			const out = normalizeDevices({ devices: [{ enabled: false, host: '10.0.0.1' }] });
			expect(out[0].enabled).to.equal(false);
		});

		it('falls back to the legacy single-device config', () => {
			const out = normalizeDevices({ host: '192.168.1.5', port: 1234 });
			expect(out).to.deep.equal([{ enabled: true, name: '', host: '192.168.1.5', port: 1234, protocol: 'auto' }]);
		});

		it('returns an empty list when nothing is configured', () => {
			expect(normalizeDevices({})).to.deep.equal([]);
			expect(normalizeDevices({ devices: [] })).to.deep.equal([]);
		});
	});

	describe('assignIds', () => {
		it('derives ids from name, falling back to host', () => {
			const out = assignIds([
				{ enabled: true, name: 'Washer', host: '192.168.20.197', port: 49154, protocol: 'auto' },
				{ enabled: true, name: '', host: '192.168.20.198', port: 49154, protocol: 'auto' },
			]);
			expect(out[0].id).to.equal('Washer');
			expect(out[1].id).to.equal('192_168_20_198');
		});

		it('makes colliding ids unique with a numeric suffix', () => {
			const out = assignIds([
				{ enabled: true, name: 'Washer', host: 'a', port: 1, protocol: 'auto' },
				{ enabled: true, name: 'Washer', host: 'b', port: 1, protocol: 'auto' },
				{ enabled: true, name: 'Washer', host: 'c', port: 1, protocol: 'auto' },
			]);
			expect(out.map(d => d.id)).to.deep.equal(['Washer', 'Washer-2', 'Washer-3']);
		});
	});
});
