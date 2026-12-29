'use strict';

/* global describe, it */

const { expect } = require('chai');
const { createDeviceReport } = require('./deviceReport');
const { REPORT_FORMAT, REPORT_VERSION, CANDIDATE_PATHS } = require('./resourceDump');
const { washer } = require('./deviceTypes');

/** @type {{ adapterVersion: string, protocol: 'udp', deviceType: null }} */
const OPTIONS = { adapterVersion: '1.2.3', protocol: 'udp', deviceType: null };

/**
 * A client that answers from a table; missing paths are 4.04.
 *
 * @param {Record<string, any>} answers - Data by path (with "?query").
 */
function fakeClient(answers) {
	/** @type {string[]} */
	const requests = [];
	return /** @type {any} */ ({
		closed: false,
		requests,
		async get(path, opt = {}) {
			const id = opt.queries ? `${path}?${opt.queries.join('&')}` : path;
			requests.push(id);
			if (answers[id] instanceof Error) {
				throw answers[id];
			}
			return id in answers ? { code: 0x45, data: answers[id] } : { code: 0x84, data: null };
		},
	});
}

describe('deviceReport: createDeviceReport', () => {
	it('collects the batch, the advertised and the known resources', async () => {
		const client = fakeClient({
			'oic/d': { rt: ['oic.d.dryer'], n: 'My dryer' },
			'oic/res': [{ links: [{ href: '/special/vs/0' }] }],
			'device/0': [
				{ rep: { rt: ['oic.wk.col'] } },
				{ href: '/course/vs/0', rep: { a: 1 } },
				{ href: '/power/vs/0', rep: { href: '/power/vs/0' } },
			],
			'special/vs/0': { b: 2 },
			'power/vs/0': { c: 3 },
		});
		const report = await createDeviceReport(client, OPTIONS);
		expect(report).to.include({
			format: REPORT_FORMAT,
			version: REPORT_VERSION,
			adapterVersion: '1.2.3',
			protocol: 'udp',
			deviceType: null,
			complete: true,
		});
		expect(Object.keys(report)[0]).to.equal('format');
		expect(report.resources['/course/vs/0']).to.deep.equal({ a: 1 });
		expect(report.resources['/special/vs/0']).to.deep.equal({ b: 2 });
		// the batch had no data for it yet, so it was read on its own
		expect(report.resources['/power/vs/0']).to.deep.equal({ c: 3 });
		expect(report.resources['/oic/d'].n).to.not.equal('My dryer');
		expect(client.requests).to.not.include('course/vs/0');
		expect(report.unavailable['4.04']).to.include('/washer/vs/0');
	});

	it('asks for the batch when the collection answers with links', async () => {
		const client = fakeClient({
			'device/0': { links: [{ href: '/linked/vs/0' }] },
			'device/0?if=oic.if.b': [{ href: '/mode/vs/0', rep: { a: 1 } }],
			'linked/vs/0': { b: 1 },
		});
		const { resources } = await createDeviceReport(client, OPTIONS);
		expect(resources).to.have.all.keys('/mode/vs/0', '/linked/vs/0');
	});

	it('keeps the same path of a second part apart', async () => {
		const client = fakeClient({
			'device/0': [{ href: '/mode/vs/0', rep: { a: 1 } }],
			'device/1': [{ href: '/mode/vs/0', rep: { a: 2 } }],
		});
		const { resources } = await createDeviceReport(client, OPTIONS);
		expect(resources['/mode/vs/0']).to.deep.equal({ a: 1 });
		expect(resources['/device/1/mode/vs/0']).to.deep.equal({ a: 2 });
	});

	it('never reads or includes private resources', async () => {
		const client = fakeClient({
			'oic/res': [{ links: [{ href: '/oic/sec/cred' }, { href: '/smartthings/token/vs/0' }] }],
			'device/0': [{ href: '/smartthings/token/vs/0', rep: { a: 1 } }],
		});
		const { resources } = await createDeviceReport(client, OPTIONS);
		expect(Object.keys(resources)).to.deep.equal(['/oic/res']);
		expect(client.requests.join()).to.not.match(/token|sec\/cred/);
	});

	it('notes timeouts and names the device type', async () => {
		const client = fakeClient({ [CANDIDATE_PATHS[0]]: new Error('timeout on 0.01 /x') });
		const report = await createDeviceReport(client, { ...OPTIONS, deviceType: washer });
		expect(report.deviceType).to.equal('washer');
		expect(report.unavailable.timeout).to.deep.equal([`/${CANDIDATE_PATHS[0]}`]);
	});

	it('stops when the time is over', async () => {
		const report = await createDeviceReport(fakeClient({}), { ...OPTIONS, budgetMs: -1 });
		expect(report.complete).to.equal(false);
	});

	it('fails when the connection is lost', async () => {
		const client = fakeClient({});
		client.closed = true;
		let message = '';
		await createDeviceReport(client, OPTIONS).catch(error => (message = error.message));
		expect(message).to.match(/connection/);
	});
});
