'use strict';

/* global describe, it */

const { expect } = require('chai');
const { REPORT_FORMAT } = require('../lib/resourceDump');
const { MARKER, inlineCode, findReport, analyzeReport, buildAnswer, isDeviceIssue, saysNoConnection, run } = require('./deviceReportBot');

/** @param {Record<string, any>} [resources] - Overrides of the resources. */
function makeReport(resources) {
	return {
		format: REPORT_FORMAT,
		version: 1,
		adapterVersion: '0.8.0',
		deviceType: null,
		complete: true,
		resources: {
			'/oic/d': { rt: ['oic.d.dryer'] },
			'/oic/p': { mnmo: 'DV90' },
			'/course/vs/0': { a: '} "{' },
			'/power/vs/0': { a: 1 },
			'/mode/vs/0': { a: 1 },
			...resources,
		},
		unavailable: {},
	};
}

const BODY = '### Does the adapter connect to the appliance?\n\nYes\n\n### Device report\n\n';

/**
 * Runs the bot against a fake GitHub and returns the writing requests.
 *
 * @param {any} issue - The issue.
 * @param {any[]} [comments] - Its comments.
 * @param {Record<string, string>} [files] - Attachments by URL.
 */
async function runBot(issue, comments = [], files = {}) {
	/** @type {{ method: string, path: string, body: any }[]} */
	const writes = [];
	/** @type {string[]} */
	const downloads = [];
	const fetchFn = /** @type {any} */ (
		async (/** @type {string} */ url, /** @type {any} */ options) => {
			if (!url.startsWith('https://api.github.com/')) {
				downloads.push(url);
				expect(options.headers).to.equal(undefined); // the token stays at the API
				return url in files ? new Response(files[url]) : new Response('', { status: 404 });
			}
			const path = url.replace('https://api.github.com/repos/o/r/', '');
			if (options.method !== 'GET') {
				writes.push({ method: options.method, path, body: options.body && JSON.parse(options.body) });
				return Response.json({});
			}
			return Response.json(path.includes('/comments') ? comments : issue);
		}
	);
	const done = await run({ event: { issue: { number: 7 } }, repo: 'o/r', token: 't', fetchFn });
	return { done, writes, downloads };
}

describe('deviceReportBot: findReport', () => {
	const json = JSON.stringify(makeReport());
	it('finds a report alone, in a code block and between text', () => {
		for (const text of [json, `Hi {x}\n\`\`\`json\n${json}\n\`\`\`\nBye }`, JSON.stringify(makeReport(), null, 2)]) {
			expect(findReport(text).report).to.deep.equal(makeReport());
		}
	});
	it('tells a damaged report from none', () => {
		expect(findReport(json.slice(0, -20))).to.deep.equal({ damaged: true });
		expect(findReport(json.replace('"version":1', '"version":99'))).to.deep.equal({ damaged: true });
		expect(findReport('no report {"a":1}')).to.deep.equal({});
		expect(findReport(null)).to.deep.equal({});
	});
});

describe('deviceReportBot: analyzeReport', () => {
	it('names a family that is not supported yet', () => {
		const a = analyzeReport(makeReport());
		expect(a).to.include({ family: 'dryer', supported: false, model: 'DV90', privateData: false });
		expect(a.unmapped).to.deep.equal(['/course/vs/0', '/mode/vs/0', '/power/vs/0']);
	});
	it('lists only the unused resources of a supported family', () => {
		const a = analyzeReport(makeReport({ '/oic/d': { rt: ['oic.d.washer'] } }));
		expect(a).to.include({ family: 'washer', supported: true });
		expect(a.unmapped).to.deep.equal(['/mode/vs/0']);
	});
	it('takes the device type from /oic/res when /oic/d did not answer', () => {
		const links = [{ href: '/oic/p', rt: ['oic.wk.p'] }, { href: '/oic/d', rt: ['oic.wk.d', 'oic.d.dishwasher'] }];
		const a = analyzeReport(makeReport({ '/oic/d': undefined, '/oic/res': [{ di: 'UUID-1', links }] }));
		expect(a).to.include({ family: 'dishwasher', supported: true });
	});
	it('does not count empty resources as unused', () => {
		const a = analyzeReport(makeReport({ '/mode/vs/0': {}, '/x/vs/0': [], '/y/vs/0': null }));
		expect(a.empty).to.deep.equal(['/mode/vs/0', '/x/vs/0', '/y/vs/0']);
		expect(a.unmapped).to.deep.equal(['/course/vs/0', '/power/vs/0']);
		expect(a.paths).to.have.length(5);
	});
	it('names the protocol of the connection', () => {
		const report = makeReport();
		expect(buildAnswer({ report }, false).comment).to.include('| Connection | not named in the report |');
		expect(buildAnswer({ report: { ...report, protocol: 'udp' } }, false).comment).to.include('| Connection | UDP/DTLS |');
		expect(analyzeReport({ ...report, protocol: 'tcp' }).protocol).to.equal('TCP/TLS');
		expect(analyzeReport({ ...report, protocol: '@someone' }).protocol).to.equal('');
	});
	it('finds private data', () => {
		expect(analyzeReport(makeReport({ '/x/vs/0': { serialNum: 'ABC123DEF' } })).privateData).to.equal(true);
	});
	it('survives odd content', () => {
		const a = analyzeReport(makeReport({ '/oic/d': { rt: ['constructor', 5] }, '/information/vs/0': null }));
		expect(a).to.include({ family: null, supported: false });
		expect(analyzeReport({ version: 1, resources: {} }).paths).to.deep.equal([]);
	});
});

describe('deviceReportBot: buildAnswer', () => {
	it('cleans untrusted values', () => {
		expect(inlineCode('a`|<b>\n@user')).to.equal('`a   b  @user`');
		expect(inlineCode(undefined)).to.equal('-');
		const { comment } = buildAnswer({ report: makeReport({ '/oic/p': { mnmo: '`[x](http://evil)\n# big' } }) }, false);
		expect(comment).to.include('| `[x](http://evil) # big` |');
	});
	it('asks for a missing or damaged report', () => {
		expect(buildAnswer({}, false).labels).to.include('report: missing');
		expect(buildAnswer({ damaged: true }, true).comment).to.include('cut off');
	});
	it('explains a missing connection', () => {
		expect(buildAnswer({}, true).labels).to.deep.equal(['device-support', 'no connection']);
	});
	it('does not accept a report without data', () => {
		const report = { ...makeReport(), resources: { '/oic/d': { rt: ['oic.d.dryer'] } } };
		expect(buildAnswer({ report }, false).labels).to.include('report: missing');
	});
});

describe('deviceReportBot: issue form', () => {
	it('recognizes device issues only', () => {
		expect(isDeviceIssue({ body: BODY })).to.equal(true);
		expect(isDeviceIssue({ body: 'x', labels: [{ name: 'device-support' }] })).to.equal(true);
		expect(isDeviceIssue({ body: '### Describe the bug' })).to.equal(false);
		expect(isDeviceIssue({ body: BODY, pull_request: {} })).to.equal(false);
	});
	it('reads the answer about the connection', () => {
		expect(saysNoConnection(BODY)).to.equal(false);
		expect(saysNoConnection(BODY.replace('Yes', 'No'))).to.equal(true);
	});
	it('matches the texts of the form', () => {
		const form = require('node:fs').readFileSync(`${__dirname}/../.github/ISSUE_TEMPLATE/device_report.yml`, 'utf8');
		expect(form).to.include('label: Does the adapter connect to the appliance?');
		expect(form).to.match(/label: Device report\r?\n/);
	});
});

describe('deviceReportBot: run', () => {
	const author = { id: 1, type: 'User' };
	const json = JSON.stringify(makeReport());

	it('leaves other issues alone', async () => {
		expect(await runBot({ body: 'bug', user: author })).to.deep.include({ done: false, writes: [] });
	});
	it('answers and sets the labels', async () => {
		const { writes } = await runBot({ body: BODY + json, user: author, labels: [{ name: 'device-support' }] });
		expect(writes.map(w => `${w.method} ${w.path}`)).to.deep.equal(['POST issues/7/comments', 'POST issues/7/labels']);
		expect(writes[1].body.labels).to.deep.equal(['report: complete', 'type: dryer']);
	});
	it('updates its comment and status when the report arrives as an attachment', async () => {
		const url = 'https://github.com/user-attachments/files/123/report.json';
		const labels = ['device-support', 'report: missing', 'bug'].map(name => ({ name }));
		const comments = [
			{ id: 5, user: { id: 9, type: 'Bot' }, body: `${MARKER} old` },
			{ id: 6, user: author, body: `[report.json](${url})` },
		];
		const { writes } = await runBot({ body: BODY, user: author, labels }, comments, { [url]: json });
		expect(writes.map(w => `${w.method} ${w.path}`)).to.deep.equal([
			'PATCH issues/comments/5',
			'POST issues/7/labels',
			'DELETE issues/7/labels/report%3A%20missing',
		]);
	});
	it('ignores reports of other users and downloads only attachments', async () => {
		const comments = [
			{ id: 6, user: { id: 2, type: 'User' }, body: json },
			{ id: 7, user: author, body: 'https://evil.example/files/1/x.json' },
		];
		const { writes, downloads } = await runBot({ body: BODY, user: author }, comments);
		expect(downloads).to.deep.equal([]);
		expect(writes[1].body.labels).to.include('report: missing');
	});
	it('does nothing when nothing changed', async () => {
		const answer = buildAnswer({ report: makeReport() }, false);
		const comments = [{ id: 5, user: { id: 9, type: 'Bot' }, body: answer.comment }];
		const labels = answer.labels.map(name => ({ name }));
		const { writes } = await runBot({ body: BODY + json, user: author, labels }, comments);
		expect(writes).to.deep.equal([]);
	});
});
