'use strict';

/* global describe, it */

const { expect } = require('chai');
const { encodeTcp, tryParseTcp, codeToString, pathToOptions, CF_CBOR } = require('./ocfTcpClient');

const OPT_URI_PATH = 11;
const OPT_ACCEPT = 17;

/**
 * Parse exactly one frame and fail the test if the buffer was incomplete.
 *
 * @param {Buffer} buf - Encoded frame.
 * @returns {{ frame: import('./ocfTcpClient').CoapFrame, consumed: number }} Parse result.
 */
function parse(buf) {
	const r = tryParseTcp(buf);
	if (!r) {
		throw new Error('expected a complete frame');
	}
	return r;
}

describe('ocfTcpClient codec', () => {
	describe('codeToString', () => {
		it('formats 2.05 Content', () => {
			expect(codeToString((2 << 5) | 5)).to.equal('2.05');
		});
		it('formats 2.04 Changed', () => {
			expect(codeToString((2 << 5) | 4)).to.equal('2.04');
		});
		it('formats 4.06 Not Acceptable', () => {
			expect(codeToString((4 << 5) | 6)).to.equal('4.06');
		});
		it('formats GET (0.01)', () => {
			expect(codeToString(0x01)).to.equal('0.01');
		});
	});

	describe('pathToOptions', () => {
		it('splits a path into Uri-Path options', () => {
			const opts = pathToOptions('operational/state/vs/0');
			expect(opts).to.have.length(4);
			expect(opts.every(o => o.number === OPT_URI_PATH)).to.equal(true);
			expect(opts.map(o => o.value.toString('utf8'))).to.deep.equal(['operational', 'state', 'vs', '0']);
		});
		it('ignores a leading slash and empty segments', () => {
			const opts = pathToOptions('/oic/d');
			expect(opts.map(o => o.value.toString('utf8'))).to.deep.equal(['oic', 'd']);
		});
	});

	describe('encodeTcp / tryParseTcp round-trip', () => {
		it('encodes and parses a GET with options and no payload', () => {
			const options = [...pathToOptions('oic/d'), { number: OPT_ACCEPT, value: Buffer.from([CF_CBOR]) }];
			const token = Buffer.from([0, 0, 0, 7]);
			const buf = encodeTcp({ code: 0x01, token, options });
			const { frame, consumed } = parse(buf);
			expect(consumed).to.equal(buf.length);
			expect(frame.code).to.equal(0x01);
			expect(frame.token.equals(token)).to.equal(true);
			expect(frame.payload).to.have.length(0);
			const paths = frame.options.filter(o => o.number === OPT_URI_PATH).map(o => o.value.toString('utf8'));
			expect(paths).to.deep.equal(['oic', 'd']);
			const accept = frame.options.find(o => o.number === OPT_ACCEPT);
			expect(accept && accept.value[0]).to.equal(CF_CBOR);
		});

		it('round-trips a payload (0xff marker handling)', () => {
			const payload = Buffer.from([0xa1, 0x61, 0x6e, 0x05]); // {"n":5} in CBOR
			const buf = encodeTcp({ code: 0x02, options: pathToOptions('washer/vs/0'), payload });
			const { frame } = parse(buf);
			expect(frame.payload.equals(payload)).to.equal(true);
		});

		it('round-trips a large payload via the extended Len field', () => {
			const payload = Buffer.alloc(1000, 0x42);
			const buf = encodeTcp({ code: 0x45, payload });
			const { frame, consumed } = parse(buf);
			expect(consumed).to.equal(buf.length);
			expect(frame.payload.length).to.equal(1000);
			expect(frame.payload.equals(payload)).to.equal(true);
		});

		it('encodes an empty CSM (code 0xe1)', () => {
			const buf = encodeTcp({ code: 0xe1 });
			const { frame } = parse(buf);
			expect(frame.code).to.equal(0xe1);
			expect(frame.options).to.have.length(0);
			expect(frame.payload).to.have.length(0);
		});
	});

	describe('tryParseTcp with incomplete input', () => {
		it('returns null on an empty buffer', () => {
			expect(tryParseTcp(Buffer.alloc(0))).to.equal(null);
		});
		it('returns null when the frame is not fully received yet', () => {
			const full = encodeTcp({ code: 0x45, payload: Buffer.alloc(500, 1) });
			expect(tryParseTcp(full.subarray(0, full.length - 10))).to.equal(null);
		});
		it('consumes only the first of two concatenated frames', () => {
			const a = encodeTcp({ code: 0x01, token: Buffer.from([1]), options: pathToOptions('oic/d') });
			const b = encodeTcp({ code: 0x01, token: Buffer.from([2]), options: pathToOptions('oic/p') });
			const { frame, consumed } = parse(Buffer.concat([a, b]));
			expect(consumed).to.equal(a.length);
			expect(frame.token[0]).to.equal(1);
		});
	});
});
