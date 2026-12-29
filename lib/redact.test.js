'use strict';

/* global describe, it */

const { expect } = require('chai');
const { REDACTED, isSensitiveKey, redact } = require('./redact');

const DA = 'x.com.samsung.da.';

describe('redact: isSensitiveKey', () => {
	it('finds private keys by name', () => {
		for (const key of [`${DA}serialNum`, 'macaddressWiFi', `${DA}otnDUID`, 'n', 'connectedApSsid', 'x.com.samsung.tv.sn']) {
			expect(isSensitiveKey(key), key).to.equal(true);
		}
	});
	it('keeps functional keys and resource paths', () => {
		for (const key of [`${DA}state`, 'machineStates', 'currentMachineState', `${DA}modelNum`, 'rt', '/UUID-1/mode/vs/0']) {
			expect(isSensitiveKey(key), key).to.equal(false);
		}
	});
});

describe('redact: redact', () => {
	it('removes private values and keeps the rest', () => {
		expect(redact({ n: 'Kitchen of Anna', [`${DA}serialNum`]: 'ABC123DEF', [`${DA}state`]: 'Run' })).to.deep.equal({
			n: REDACTED,
			[`${DA}serialNum`]: REDACTED,
			[`${DA}state`]: 'Run',
		});
	});
	it('keeps empty values and flags of private keys', () => {
		const rep = { serial: '', token: null, accountLinked: true };
		expect(redact(rep)).to.deep.equal(rep);
	});
	it('finds MAC, e-mail and network addresses by their shape', () => {
		expect(redact(['a AA:bb:CC:00:11:22', 'x.y@example.com', 'coaps://192.168.1.20:49154', 'coaps://[fe80::1%25eth0]:5'])).to.deep.equal([
			`a ${REDACTED}`,
			REDACTED,
			`coaps://${REDACTED}:49154`,
			`coaps://${REDACTED}:5`,
		]);
	});
	it('keeps times and versions', () => {
		const rep = ['00:45:00', '2026-12-29T10:11:12', '20233A.1.2.3'];
		expect(redact(rep)).to.deep.equal(rep);
	});
	it('finds an identifier repeated in another value, but not a placeholder', () => {
		expect(redact({ serialNum: 'ABC123DEF', info: 'id=ABC123DEF;' }).info).to.equal(`id=${REDACTED};`);
		expect(redact({ serialNum: '0000000000', info: '0000000000AB' }).info).to.equal('0000000000AB');
	});
	it('looks into embedded JSON', () => {
		expect(redact({ a: '{"serial":"ABC123DEF","ok":1}' }).a).to.equal(`{"serial":"${REDACTED}","ok":1}`);
		expect(redact({ a: '{ "ok": 1 }' }).a).to.equal('{ "ok": 1 }');
	});
	it('gives each UUID a stable placeholder, also in keys', () => {
		const id = '9d29a180-1111-2222-3333-444455556666';
		expect(redact({ di: id, [`/${id}/mode/vs/0`]: { a: 1 } })).to.deep.equal({ di: 'UUID-1', '/UUID-1/mode/vs/0': { a: 1 } });
	});
	it('returns only values JSON can hold', () => {
		const out = redact({ a: 10n, b: Buffer.from('ab'), c: undefined, d: new Map([['e', 1]]) });
		expect(JSON.parse(JSON.stringify(out))).to.deep.equal({ a: '10', b: '<binary, 2 bytes>', c: null, d: { e: 1 } });
	});
	it('does not change a redacted value again', () => {
		const once = redact({
			di: '9d29a180-1111-2222-3333-444455556666',
			'/9d29a180-1111-2222-3333-444455556666/mode/vs/0': { serial: 'ABC123DEF', x: '{"mac":"AA:BB:CC:00:11:22"}' },
		});
		expect(redact(once)).to.deep.equal(once);
	});
});
