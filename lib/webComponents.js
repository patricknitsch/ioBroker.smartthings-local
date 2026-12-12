'use strict';

// ============================================================================
// Backend side of the web components (admin/webcomponents/*): answers the
// `getWashers` request of the settings (selectSendTo) with the appliance
// devices of this instance.
// ============================================================================

/**
 * @param {ioBroker.StringOrTranslated | undefined} name - Object name.
 * @param {string} fallback - Used when empty.
 * @returns {string} Plain name.
 */
function nameOf(name, fallback) {
	if (name && typeof name === 'object') {
		return String(name.en || Object.values(name)[0] || fallback);
	}
	return String(name || fallback);
}

/**
 * Appliance devices of the instance as options of a `selectSendTo`.
 *
 * @param {Pick<ioBroker.Adapter, 'getDevicesAsync' | 'namespace'>} adapter - Adapter instance.
 * @returns {Promise<{value: string, label: string}[]>} Options; `value` is the full device id.
 */
async function getWasherOptions(adapter) {
	const devices = (await adapter.getDevicesAsync()).filter(d => d.native && d.native.host);
	const ns = adapter.namespace;
	return devices
		.map(device => {
			const id = String(device._id).slice(ns.length + 1);
			return { value: String(device._id), label: nameOf(device.common?.name, id) };
		})
		.sort((a, b) => a.label.localeCompare(b.label));
}

module.exports = { getWasherOptions };
