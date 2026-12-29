'use strict';

/* global describe, it */

const { expect } = require('chai');
const cbor = require('cbor');
const { CoapUdpSession, encodeUdp, parseUdp, encodeUint, TYPE_CON, TYPE_ACK, TYPE_NON, TYPE_RST } = require('./coapUdp');
const { createResponder } = require('../test/dtlsAppliance');

/**
 * A session connected to a simulated appliance.
 *
 * @param {Record<string, unknown>} resources - Representations by path.
 * @param {{ onNotify?: (path: string, data: unknown) => void }} [opt] - Options.
 */
function connect(resources, opt = {}) {
	/** @type {Buffer[]} */
	const sent = [];
	/** @type {any} */
	let responder;
	const session = new CoapUdpSession({
		paceMs: 0,
		...opt,
		send: datagram => {
			sent.push(datagram);
			responder.receive(datagram);
		},
	});
	responder = createResponder(resources, datagram => setImmediate(() => session.receive(datagram)));
	return { session, responder, sent };
}

/**
 * @param {Promise<unknown>} promise - Promise that must fail.
 * @returns {Promise<string>} The message of the error.
 */
async function failure(promise) {
	return promise.then(
		() => 'no error',
		error => error.message,
	);
}

const tick = () => new Promise(resolve => setTimeout(resolve, 20));

describe('coapUdp codec', () => {
	it('round-trips a message', () => {
		const token = Buffer.from([1, 2, 3, 4]);
		const options = [{ number: 11, value: Buffer.from('oic') }];
		const payload = Buffer.from([1, 2]);
		const msg = parseUdp(encodeUdp({ type: TYPE_CON, code: 1, mid: 0xabcd, token, options, payload }));
		expect(msg).to.deep.equal({ type: TYPE_CON, code: 1, mid: 0xabcd, token, options, payload });
	});
	it('rejects what is not CoAP', () => {
		expect(parseUdp(Buffer.alloc(3))).to.equal(null);
		expect(parseUdp(Buffer.from([0x00, 1, 0, 0]))).to.equal(null);
		expect(parseUdp(Buffer.from([0x49, 1, 0, 0]))).to.equal(null);
		expect(parseUdp(Buffer.from([0x40, 1, 0, 0, 0xe0, 1]))).to.equal(null);
	});
	it('encodes unsigned integers without leading zeros', () => {
		expect([0, 6, 0x16, 0x1234, 0x123456].map(v => encodeUint(v).toString('hex'))).to.deep.equal([
			'',
			'06',
			'16',
			'1234',
			'123456',
		]);
	});
});

describe('coapUdp session', () => {
	it('reads a resource whose response arrives separately and acknowledges it', async () => {
		const { session, sent } = connect({ 'oic/d': { n: 'x' } });
		const r = await session.get('oic/d');
		expect(r.code).to.equal(0x45);
		expect(r.data).to.deep.equal({ n: 'x' });
		expect(sent.map(d => parseUdp(d)?.type)).to.deep.equal([TYPE_CON, TYPE_ACK]);
	});
	it('joins the blocks of a large resource under one token', async () => {
		const data = { text: 'a'.repeat(5000) };
		const { session, sent } = connect({ 'device/0': data });
		expect((await session.get('device/0')).data).to.deep.equal(data);
		const requests = sent.map(d => parseUdp(d)).filter(m => m?.type === TYPE_CON);
		expect(requests).to.have.length(5);
		expect(new Set(requests.map(m => m?.token.toString('hex'))).size).to.equal(1);
		expect(new Set(requests.map(m => m?.mid)).size).to.equal(5);
	});
	it('sends one request at a time', async () => {
		const { session, responder } = connect({ a: 1, b: 2 });
		const reads = Promise.all([session.get('a'), session.get('b')]);
		await Promise.resolve();
		await Promise.resolve();
		expect(responder.requests.map(r => r.path)).to.not.include('b');
		expect((await reads).map(r => r.data)).to.deep.equal([1, 2]);
	});
	it('writes a CBOR object', async () => {
		const { session, responder } = connect({});
		expect((await session.post('power/vs/0', { value: 'On' })).code).to.equal(0x44);
		expect(responder.requests).to.deep.equal([{ code: 2, path: 'power/vs/0', body: { value: 'On' } }]);
	});
	it('fails without an answer, after a reset and after stop', async () => {
		const { session, responder, sent } = connect({ a: 1 });
		responder.silent = true;
		expect(await failure(session.get('a', { timeoutMs: 10 }))).to.include('timeout on 0.01 /a');
		const reset = failure(session.get('a'));
		await tick();
		const mid = /** @type {Buffer} */ (sent.at(-1)).readUInt16BE(2);
		session.receive(encodeUdp({ type: TYPE_RST, code: 0, mid }));
		expect(await reset).to.include('reset');
		const open = failure(session.get('a'));
		await tick();
		session.stop();
		expect(await open).to.equal('connection closed');
		expect(await failure(session.get('a'))).to.equal('not connected');
	});
	it('repeats a read without an answer but not a write', async () => {
		/** @type {Buffer[]} */
		const sent = [];
		/** @type {{ cb: () => void, ms: number }[]} */
		const timers = [];
		const session = new CoapUdpSession({
			paceMs: 0,
			send: d => sent.push(d),
			setTimeout: (cb, ms) => timers.push({ cb, ms }),
			clearTimeout: () => {},
		});
		const read = failure(session.get('a', { timeoutMs: 9000 }));
		await tick();
		timers.find(t => t.ms === 4000)?.cb();
		expect(sent).to.have.length(2);
		expect(sent[1].equals(sent[0])).to.equal(true);
		timers.find(t => t.ms === 9000)?.cb();
		expect(await read).to.include('timeout');
		timers.length = 0;
		session.post('a', { b: 1 }).catch(() => {});
		await tick();
		expect(timers.map(t => t.ms)).to.deep.equal([10000]);
		session.stop();
	});
	it('keeps the time between two requests', async () => {
		const { session } = connect({ a: 1 });
		session._paceMs = 60;
		const start = Date.now();
		await session.get('a');
		await session.get('a');
		expect(Date.now() - start).to.be.at.least(55);
	});

	describe('observe', () => {
		it('delivers changes, reads large ones as a whole', async () => {
			/** @type {unknown[]} */
			const seen = [];
			const resources = { a: /** @type {unknown} */ ({ v: 1 }) };
			const { session, responder } = connect(resources, { onNotify: (path, data) => seen.push([path, data]) });
			expect((await session.observe('a')).data).to.deep.equal({ v: 1 });
			expect(seen).to.deep.equal([]);
			resources.a = { v: 2 };
			responder.notify('a');
			await tick();
			resources.a = { v: 'x'.repeat(3000) };
			responder.notify('a');
			await tick();
			expect(seen).to.deep.equal([
				['a', { v: 2 }],
				['a', resources.a],
			]);
		});
		it('ignores repeated, overtaken and unknown notifications', async () => {
			/** @type {unknown[]} */
			const seen = [];
			const { session, sent } = connect({ a: 0 }, { onNotify: (_path, data) => seen.push(data) });
			await session.observe('a');
			const token = Buffer.from(/** @type {any} */ (parseUdp(sent[0])).token);
			const push = (/** @type {number} */ mid, /** @type {number} */ seq, /** @type {number} */ value, tok = token) =>
				session.receive(
					encodeUdp({
						type: TYPE_NON,
						code: 0x45,
						mid,
						token: tok,
						options: [{ number: 6, value: encodeUint(seq) }],
						payload: cbor.encode(value),
					}),
				);
			push(100, 10, 1);
			push(100, 10, 1);
			push(101, 9, 2);
			push(102, 11, 3);
			push(103, 12, 4, Buffer.from([9]));
			expect(seen).to.deep.equal([1, 3]);
		});
	});
});
