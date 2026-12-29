'use strict';

// ============================================================================
// Icons shared by the Device Manager indicators and (later) the web component,
// so both views look alike. Material Design icon paths in fixed colours.
// No Node-only APIs here, so the web component can bundle this file.
// ============================================================================

const COLORS = {
	ok: '#4caf50',
	info: '#2196f3',
	warning: '#ff9800',
	error: '#f44336',
	inactive: '#9e9e9e',
};

const PATHS = {
	washer: 'M18 2.01 6 2c-1.11 0-2 .89-2 2v16c0 1.11.89 2 2 2h12c1.11 0 2-.89 2-2V4c0-1.11-.89-1.99-2-1.99zM6 4h12v2.01H6V4zm12 16H6V8h12v12zm-6-2c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm-2.5-5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5-2.5-1.12-2.5-2.5z',
	power: 'M16.56 5.44l-1.45 1.45C16.84 7.8 18 9.79 18 12c0 3.31-2.69 6-6 6s-6-2.69-6-6c0-2.21 1.16-4.2 2.88-5.11L7.44 5.44C5.36 6.88 4 9.28 4 12c0 4.42 3.58 8 8 8s8-3.58 8-8c0-2.72-1.36-5.12-3.44-6.56zM13 3h-2v10h2V3z',
	lock: 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z',
	lockOpen:
		'M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z',
	thermometer:
		'M15 13V5c0-1.66-1.34-3-3-3S9 3.34 9 5v8c-1.21.91-2 2.37-2 4 0 2.76 2.24 5 5 5s5-2.24 5-5c0-1.63-.79-3.09-2-4zm-4-8c0-.55.45-1 1-1s1 .45 1 1h-1v1h1v2h-1v1h1v2h-2V5z',
	water: 'M12 2c-5.33 4.55-8 8.48-8 11.8 0 4.98 3.8 8.2 8 8.2s8-3.22 8-8.2c0-3.32-2.67-7.25-8-11.8zm0 18c-3.35 0-6-2.57-6-6.2 0-2.34 1.95-5.44 6-9.14 4.05 3.7 6 6.79 6 9.14 0 3.63-2.65 6.2-6 6.2z',
	spin: 'M12 6v3l4-4-4-4v3c-4.42 0-8 3.58-8 8 0 1.57.46 3.03 1.24 4.26L6.7 14.8c-.45-.83-.7-1.79-.7-2.8 0-3.31 2.69-6 6-6zm6.76 1.74L17.3 9.2c.44.84.7 1.79.7 2.8 0 3.31-2.69 6-6 6v-3l-4 4 4 4v-3c4.42 0 8-3.58 8-8 0-1.57-.46-3.03-1.24-4.26z',
	timer: 'M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61 1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0 0 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9 9-4.03 9-9c0-2.12-.74-4.07-1.97-5.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z',
	gauge: 'M19.46 10l-1.39.75c.26.74.42 1.53.47 2.35H20c-.05-1.09-.26-2.13-.54-3.1zm-9.4 7.42c.63.29 1.32.44 2.03.44 2.52 0 4.56-2.04 4.56-4.56 0-1.76-1.01-3.28-2.47-4.03l-7.92-3.86 3.86 7.92c.27.56.75 1.03 1.31 1.31zm1.98-7.12c1.16 0 2.1.94 2.1 2.1s-.94 2.1-2.1 2.1-2.1-.94-2.1-2.1.94-2.1 2.1-2.1zM3.08 11l-.54.1c.05.97.26 2.01.54 3.1l1.39-.75c-.26-.74-.42-1.53-.47-2.35H3.08z',
	info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
	report: 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
	home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
	cloud: 'M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z',
	edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
	bolt: 'M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66.19-.34.05-.08.07-.12C8.48 10.94 10.42 7.54 13 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15C12.96 17.55 11 21 11 21z',
	play: 'M8 5v14l11-7z',
	pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
	stop: 'M6 6h12v12H6z',
	remote: 'M15 9H9c-.55 0-1 .45-1 1v12c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V10c0-.55-.45-1-1-1zm-3 12c-.83 0-1.5-.67-1.5-1.5S11.17 18 12 18s1.5.67 1.5 1.5S12.83 21 12 21zM7.05 6.05l1.41 1.41C9.37 6.56 10.62 6 12 6s2.63.56 3.54 1.46l1.41-1.41C15.68 4.78 13.93 4 12 4s-3.68.78-4.95 2.05zM12 0C8.96 0 6.21 1.23 4.22 3.22l1.41 1.41C7.26 3 9.51 2 12 2s4.74 1 6.36 2.64l1.41-1.41C17.79 1.23 15.04 0 12 0z',
	bubble: 'M7.2 11.2a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zm7.6 2.4a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM15.6 4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z',
	sliders:
		'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
};

/**
 * SVG markup of an icon.
 *
 * @param {keyof typeof PATHS} name icon name
 * @param {keyof typeof COLORS | string} color colour token or CSS colour
 * @returns {string} SVG markup
 */
function svg(name, color) {
	const fill = COLORS[/** @type {keyof typeof COLORS} */ (color)] || color;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${fill}" d="${PATHS[name]}"/></svg>`;
}

/**
 * SVG markup of an icon with a small status badge in the bottom-right corner
 * (a filled circle with a white outline). Used for the device icon so the card
 * shows an online/offline dot on the appliance icon itself.
 *
 * @param {keyof typeof PATHS} name icon name
 * @param {keyof typeof COLORS | string} color colour token or CSS colour of the icon
 * @param {keyof typeof COLORS | string} badgeColor colour token or CSS colour of the badge
 * @returns {string} SVG markup
 */
function svgBadged(name, color, badgeColor) {
	const fill = COLORS[/** @type {keyof typeof COLORS} */ (color)] || color;
	const badge = COLORS[/** @type {keyof typeof COLORS} */ (badgeColor)] || badgeColor;
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
		`<path fill="${fill}" d="${PATHS[name]}"/>` +
		`<circle cx="18.5" cy="18.5" r="5" fill="${badge}" stroke="#fff" stroke-width="1.6"/>` +
		`</svg>`
	);
}

module.exports = { COLORS, PATHS, svg, svgBadged };
