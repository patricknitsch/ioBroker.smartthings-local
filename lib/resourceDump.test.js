'use strict';

/* global describe, it */

const { expect } = require('chai');
const {
	META_PATHS,
	CANDIDATE_PATHS,
	PREFIX,
	normalizePath,
	isPrivatePath,
	parseBatch,
	deviceRtFromRes,
	collectDumpPaths,
	hexPairs,
	optionValue,
	parseEditCourseList,
	remoteControlOn,
} = require('./resourceDump');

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

describe('resourceDump: deviceRtFromRes', () => {
	const link = { href: '/oic/d', rt: ['oic.wk.d', 'oic.d.dishwasher'] };
	it('finds the device type in nested and flat links', () => {
		expect(deviceRtFromRes([{ di: 'x', links: [{ href: '/oic/p', rt: ['oic.wk.p'] }, link] }])).to.equal(link.rt);
		expect(deviceRtFromRes([link])).to.equal(link.rt);
	});
	it('returns undefined without a usable answer', () => {
		for (const res of [undefined, null, {}, [null], [{ links: [{ href: '/oic/d' }] }]]) {
			expect(deviceRtFromRes(res)).to.equal(undefined);
		}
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

describe('resourceDump: isPrivatePath', () => {
	it('keeps credentials and onboarding out of the dump', () => {
		for (const p of ['/oic/sec/doxm', '/smartthings/token/vs/0', 'WiFiConfResURI', '/sec/tv/appdata/ub', '/location/vs/0']) {
			expect(isPrivatePath(p), p).to.equal(true);
		}
		expect(CANDIDATE_PATHS.filter(isPrivatePath)).to.deep.equal([]);
		expect(collectDumpPaths([{ href: '/oic/sec/cred' }], null)).to.not.include('oic/sec/cred');
	});
});

describe('resourceDump: parseBatch', () => {
	it('returns the resources with data', () => {
		const data = [{ rep: { a: 1 } }, null, { href: '/a/vs/0', rep: {} }, { href: '/b/vs/0', rep: { href: '/b/vs/0' } }];
		expect(parseBatch(data)).to.deep.equal([{ href: 'a/vs/0', rep: {} }]);
		expect(parseBatch({ links: [] })).to.deep.equal([]);
		expect(parseBatch(undefined)).to.deep.equal([]);
	});
});

describe('resourceDump: CANDIDATE_PATHS', () => {
	it('includes the control and notification resources', () => {
		for (const p of [
			'operational/state/vs/0',
			'course/vs/0',
			'remotectrl/0',
			'remotectrl/vs/0',
			'wm/editcourse/vs/0',
			'wm/jobbeginingstatus/vs/0',
			'alarms/vs/0',
		]) {
			expect(CANDIDATE_PATHS).to.include(p);
		}
	});
});

describe('resourceDump: hexPairs', () => {
	it('splits a hex string into two-character pairs', () => {
		expect(hexPairs('1C1D21')).to.deep.equal(['1C', '1D', '21']);
	});
	it('drops a trailing odd character and handles non-strings', () => {
		expect(hexPairs('1C1D2')).to.deep.equal(['1C', '1D']);
		expect(hexPairs('')).to.deep.equal([]);
		expect(hexPairs(undefined)).to.deep.equal([]);
	});
});

describe('resourceDump: optionValue', () => {
	it('reads a prefixed token value from an options array', () => {
		const options = ['Course_1C', 'ExtraRinse_Off', 'SavingMode_On'];
		expect(optionValue(options, 'Course')).to.equal('1C');
		expect(optionValue(options, 'SavingMode')).to.equal('On');
	});
	it('does not match a different prefix sharing a start', () => {
		expect(optionValue(['CloudCourse_1'], 'Course')).to.equal(null);
	});
	it('returns null for a missing token or a non-array', () => {
		expect(optionValue(['Course_1C'], 'Spin')).to.equal(null);
		expect(optionValue(undefined, 'Course')).to.equal(null);
	});
});

describe('resourceDump: parseEditCourseList', () => {
	it('parses the course codes after the underscore', () => {
		expect(parseEditCourseList('EditCourseList_1C1D21')).to.deep.equal(['1C', '1D', '21']);
	});
	it('returns an empty list for malformed input', () => {
		expect(parseEditCourseList('noUnderscore')).to.deep.equal([]);
		expect(parseEditCourseList(undefined)).to.deep.equal([]);
	});
});

describe('resourceDump: remoteControlOn', () => {
	it('prefers the OCF-standard boolean value', () => {
		expect(remoteControlOn({ value: true }, null)).to.equal(true);
		expect(remoteControlOn({ value: false }, { [`${PREFIX}remoteControlEnabled`]: 'true' })).to.equal(false);
	});
	it('falls back to the vendor remoteControlEnabled string', () => {
		expect(remoteControlOn(null, { [`${PREFIX}remoteControlEnabled`]: 'true' })).to.equal(true);
		expect(remoteControlOn(null, { [`${PREFIX}remoteControlEnabled`]: 'false' })).to.equal(false);
	});
	it('returns null when neither resource reports it', () => {
		expect(remoteControlOn(null, null)).to.equal(null);
		expect(remoteControlOn({}, {})).to.equal(null);
	});
});
