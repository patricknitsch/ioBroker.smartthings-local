'use strict';

/* global describe, it */

const { expect } = require('chai');
const { META_PATHS, CANDIDATE_PATHS, normalizePath, collectDumpPaths } = require('./resourceDump');

describe('resourceDump: normalizePath', () => {
	it('drops a leading slash and trims', () => {
		expect(normalizePath('/washer/vs/0')).to.equal('washer/vs/0');
		expect(normalizePath('  /oic/d ')).to.equal('oic/d');
		expect(normalizePath('mode/vs/0')).to.equal('mode/vs/0');
	});

	it('returns an empty string for non-strings', () => {
		expect(normalizePath(undefined)).to.equal('');
		expect(normalizePath(null)).to.equal('');
		expect(normalizePath(42)).to.equal('');
	});
});

describe('resourceDump: collectDumpPaths', () => {
	it('starts with the meta resources', () => {
		const paths = collectDumpPaths(undefined, null);
		expect(paths.slice(0, META_PATHS.length)).to.deep.equal(META_PATHS);
	});

	it('includes the candidate paths', () => {
		const paths = collectDumpPaths(undefined, null);
		for (const p of CANDIDATE_PATHS) {
			expect(paths).to.include(p);
		}
	});

	it('adds hrefs discovered in /oic/res, normalized and without duplicates', () => {
		const links = [{ href: '/mode/vs/0' }, { href: '/custom/thing/vs/0' }, { href: '/washer/vs/0' }];
		const paths = collectDumpPaths(links, null);
		expect(paths).to.include('custom/thing/vs/0');
		expect(paths).to.include('mode/vs/0');
		// no duplicate even though washer/vs/0 is also a candidate
		expect(paths.filter(p => p === 'washer/vs/0')).to.have.length(1);
	});

	it('descends into the nested links of an /oic/res collection', () => {
		// /oic/res returns [{ di, links: [{ href }, ...] }], not a flat href list
		const resLinks = [
			{
				di: '9d29a180',
				links: [{ href: '/hass/command/vs/0' }, { href: '/hass/state/vs/0' }, { href: '/oic/d' }],
			},
		];
		const paths = collectDumpPaths(resLinks, null);
		expect(paths).to.include('hass/command/vs/0');
		expect(paths).to.include('hass/state/vs/0');
		// oic/d is a meta path, must not be duplicated
		expect(paths.filter(p => p === 'oic/d')).to.have.length(1);
	});

	it('adds the mapped resources of the device type', () => {
		const deviceType = { id: 'x', name: 'X', resources: [{ path: 'special/vs/0', channel: 'special' }] };
		const paths = collectDumpPaths(undefined, /** @type {any} */ (deviceType));
		expect(paths).to.include('special/vs/0');
	});

	it('ignores malformed links', () => {
		const paths = collectDumpPaths([null, 42, {}, { href: 42 }], null);
		expect(paths).to.deep.equal(collectDumpPaths(undefined, null));
	});
});
