'use strict';

/* global describe, it */

const { expect } = require('chai');
const { svg, svgBadged, COLORS } = require('./icons');

describe('icons: svg', () => {
	it('builds an SVG with the icon path in the colour of a token', () => {
		const out = svg('washer', 'info');
		expect(out).to.contain('<svg');
		expect(out).to.contain(`fill="${COLORS.info}"`);
		expect(out).to.not.contain('<circle');
	});

	it('passes a raw CSS colour through unchanged', () => {
		expect(svg('washer', '#123456')).to.contain('fill="#123456"');
	});
});

describe('icons: svgBadged', () => {
	it('adds a corner badge circle in the badge colour, with a white outline', () => {
		const out = svgBadged('washer', 'info', 'ok');
		expect(out).to.contain(`<path fill="${COLORS.info}"`);
		expect(out).to.contain('<circle');
		expect(out).to.contain(`fill="${COLORS.ok}"`);
		expect(out).to.contain('stroke="#fff"');
	});

	it('uses the grey (inactive) badge for the offline state', () => {
		const out = svgBadged('washer', 'inactive', 'inactive');
		expect(out).to.contain(`<circle`);
		expect(out).to.contain(`fill="${COLORS.inactive}"`);
	});
});
