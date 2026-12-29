'use strict';

/*
 * Helpers for the multi-device configuration.
 *
 * The instance config holds a list of devices (native.devices); each device has
 * an optional name, a host (IP address or hostname), a port and a protocol. These helpers
 * normalize that list, keep backward compatibility with the former single-device
 * config (native.host / native.port), and derive a stable, unique ioBroker object
 * id for each device from its name (falling back to the host).
 */

const DEFAULT_PORT = 49154;

/**
 * Reduce an arbitrary string to a valid ioBroker object id leaf (A-Za-z0-9_-).
 *
 * @param {unknown} input - Raw name or host.
 * @returns {string} A non-empty id leaf.
 */
function sanitizeId(input) {
	const s = String(input === undefined || input === null ? '' : input).trim();
	const cleaned = s
		.replace(/[^A-Za-z0-9_-]/g, '_')
		.replace(/_+/g, '_')
		.replace(/^[_-]+|[_-]+$/g, '');
	return cleaned || 'device';
}

/**
 * @typedef {object} DeviceConfig
 * @property {boolean} enabled - Whether the device should be connected.
 * @property {string} name - Friendly name (may be empty).
 * @property {string} host - IP address or hostname.
 * @property {number} port - TLS port.
 * @property {'auto' | 'tcp' | 'udp'} protocol - TCP/TLS, UDP/DTLS or whichever works.
 */

/**
 * Build the effective device list from the adapter config, dropping entries
 * without a host. Falls back to the legacy single-device config when no device
 * list is present.
 *
 * @param {any} config - The adapter config (this.config).
 * @returns {DeviceConfig[]} Normalized device list.
 */
function normalizeDevices(config) {
	/** @type {DeviceConfig[]} */
	const out = [];
	const list = config && Array.isArray(config.devices) ? config.devices : [];
	if (list.length) {
		for (const d of list) {
			const host = String((d && d.host) || '').trim();
			if (!host) {
				continue;
			}
			out.push({
				enabled: !d || d.enabled !== false,
				name: String((d && d.name) || '').trim(),
				host,
				port: Number(d && d.port) || DEFAULT_PORT,
				protocol: d.protocol === 'tcp' || d.protocol === 'udp' ? d.protocol : 'auto',
			});
		}
	} else if (config && typeof config.host === 'string' && config.host.trim()) {
		// Legacy single-device configuration (before multi-device support).
		out.push({
			enabled: true,
			name: '',
			host: config.host.trim(),
			port: Number(config.port) || DEFAULT_PORT,
			protocol: 'auto',
		});
	}
	return out;
}

/**
 * Assign a unique ioBroker object id to each device (based on name or host).
 * Colliding ids get a numeric suffix (-2, -3, ...).
 *
 * @param {DeviceConfig[]} devices - Normalized devices.
 * @returns {(DeviceConfig & { id: string })[]} Devices with a unique id.
 */
function assignIds(devices) {
	/** @type {Map<string, number>} */
	const used = new Map();
	return devices.map(d => {
		const base = sanitizeId(d.name || d.host);
		const count = used.get(base) || 0;
		used.set(base, count + 1);
		const id = count === 0 ? base : `${base}-${count + 1}`;
		return { ...d, id };
	});
}

module.exports = { DEFAULT_PORT, sanitizeId, normalizeDevices, assignIds };
