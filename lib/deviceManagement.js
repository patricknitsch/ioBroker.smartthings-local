'use strict';

// ============================================================================
// Device Manager integration (@iobroker/dm-utils) for the appliances of this
// instance. Each configured device is one card: connection status, model,
// live indicators of its states, and an action per writable setting (a small
// dialog with the values the appliance reported as allowed). Writes go through
// the normal state (ack false), so the adapter posts them to the device.
// ============================================================================

const { DeviceManagement } = require('@iobroker/dm-utils');
const { deviceIndicators, instanceIndicators, icon } = require('./dmIndicators');

const NONE = { refresh: /** @type {const} */ ('none') };
const RELOAD = { refresh: /** @type {const} */ ('devices') };
const INFO_FONT_SIZE = 12;

/** Writable settings of a washer, each a card action with a select dialog. */
const WRITABLE_SETTINGS = [
	{
		key: 'waterTemperature',
		channel: 'config.washer',
		iconName: 'thermometer',
		label: { en: 'Water temperature', de: 'Waschtemperatur' },
	},
	{
		key: 'spinLevel',
		channel: 'config.washer',
		iconName: 'spin',
		label: { en: 'Spin level', de: 'Schleuderdrehzahl' },
	},
	{ key: 'rinseCycles', channel: 'config.washer', iconName: 'water', label: { en: 'Rinse cycles', de: 'Spülgänge' } },
];

/** Program selection, reused through the same select dialog as the settings. */
const PROGRAM_SETTING = {
	key: 'program',
	channel: 'control.course',
	iconName: 'washer',
	label: { en: 'Program', de: 'Programm' },
};

/**
 * Washer special functions: boolean toggles under `control.course`. Each is only
 * offered for appliances that report it (the state exists), and needs Smart
 * Control on to write, like the machine commands.
 */
const SPECIAL_FUNCTIONS = [
	{ id: 'bubbleSoak', iconName: 'bubble', label: { en: 'Bubble Soak', de: 'Blasen-Einweichen' } },
	{ id: 'preWash', iconName: 'water', label: { en: 'Pre-wash', de: 'Vorwäsche' } },
	{ id: 'intensive', iconName: 'bolt', label: { en: 'Intensive', de: 'Intensiv' } },
];

/** Machine-state commands (written to `sensors.operationalState.state`). */
const MACHINE_COMMANDS = [
	{ id: 'start', value: 'Run', iconName: 'play', label: { en: 'Start', de: 'Starten' } },
	{ id: 'pause', value: 'Pause', iconName: 'pause', label: { en: 'Pause', de: 'Pause' } },
	{ id: 'stop', value: 'Ready', iconName: 'stop', label: { en: 'Stop', de: 'Stoppen' } },
];

/** Info states shown in the details, relative to the device. */
const INFO_STATES = [
	{ id: 'info.deviceName', label: { en: 'Name', de: 'Name' } },
	{ id: 'info.model', label: { en: 'Model', de: 'Modell' } },
	{ id: 'info.manufacturer', label: { en: 'Manufacturer', de: 'Hersteller' } },
	{ id: 'info.firmwareVersion', label: { en: 'Firmware', de: 'Firmware' } },
	{ id: 'info.deviceId', label: { en: 'Device id', de: 'Geräte-ID' } },
	{ id: 'control.course.program', label: { en: 'Program', de: 'Programm' } },
	{ id: 'diagnostics.remoteControl.value', label: { en: 'Smart Control', de: 'Smart Control' } },
	{ id: 'sensors.operationalState.state', label: { en: 'State', de: 'Zustand' } },
	{ id: 'sensors.operationalState.progress', label: { en: 'Progress', de: 'Fortschritt' } },
	{ id: 'sensors.operationalState.progressPercentage', label: { en: 'Progress %', de: 'Fortschritt %' }, unit: ' %' },
	{ id: 'sensors.operationalState.remainingTime', label: { en: 'Remaining time', de: 'Restzeit' } },
	{ id: 'sensors.operationalState.delayEndTime', label: { en: 'Delay end', de: 'Startverzögerung bis' } },
	{ id: 'sensors.power.power', label: { en: 'Power', de: 'Betrieb' } },
	{ id: 'sensors.energy.instantaneousPower', label: { en: 'Current power', de: 'Aktuelle Leistung' }, unit: ' W' },
	{ id: 'sensors.energy.cumulativePower', label: { en: 'Energy total', de: 'Energie gesamt' }, unit: ' Wh' },
	{ id: 'sensors.kidsLock.kidsLock', label: { en: 'Child lock', de: 'Kindersicherung' } },
];

/**
 * Turns the `common.states` of a state into select options.
 *
 * @param {Record<string, string> | string[] | undefined} states - The state's `common.states`.
 * @returns {{label: string, value: string}[]} The options (empty when there are none).
 */
function toOptions(states) {
	if (Array.isArray(states)) {
		return states.map(v => ({ label: String(v), value: String(v) }));
	}
	if (states && typeof states === 'object') {
		return Object.entries(states).map(([value, label]) => ({ label: String(label), value: String(value) }));
	}
	return [];
}

/** Device Manager for the appliances of this instance. */
class SmartthingsDeviceManagement extends DeviceManagement {
	/** @returns {import('@iobroker/dm-utils').InstanceDetails} instance metadata */
	getInstanceInfo() {
		const base = /** @type {import('@iobroker/dm-utils').InstanceDetails} */ (super.getInstanceInfo());
		return {
			...base,
			smallCards: true,
			indicators: instanceIndicators(this.adapter.namespace),
		};
	}

	/**
	 * Forwards adapter message events to dm-utils message handling.
	 *
	 * @param {ioBroker.Message} obj - The adapter message.
	 */
	handleAdapterMessage(obj) {
		this['onMessage'](obj);
	}

	/**
	 * Loads the configured appliances as Device Manager cards.
	 *
	 * @param {import('@iobroker/dm-utils').DeviceLoadContext<string>} context - The load context.
	 */
	async loadDevices(context) {
		const ns = this.adapter.namespace;
		const devices = (await this.adapter.getDevicesAsync()).filter(d => d.native && d.native.host);
		context.setTotalDevices(devices.length);

		for (const device of devices) {
			const id = String(device._id).slice(ns.length + 1);
			const base = `${ns}.${id}`;
			const conn = await this.adapter.getStateAsync(`${base}.info.connection`);
			const online = !!(conn && conn.val);
			const powerObj = await this.adapter.getObjectAsync(`${base}.sensors.power.power`);
			const powerWritable = !powerObj || powerObj.common?.write !== false;
			// Bundle the special functions behind one icon so the card does not fill
			// up with toggles; the icon shows only when the appliance reports any.
			let hasSpecial = false;
			for (const fn of SPECIAL_FUNCTIONS) {
				if (await this.adapter.getObjectAsync(`${base}.control.course.${fn.id}`)) {
					hasSpecial = true;
					break;
				}
			}
			context.addDevice({
				id,
				name: String(device.common?.name || id),
				icon: icon('washer', online ? 'info' : 'inactive'),
				manufacturer: 'Samsung',
				model: { stateId: `${base}.info.model` },
				color: online ? undefined : '#fff',
				backgroundColor: online ? undefined : '#f44336',
				status: {
					connection: {
						stateId: `${base}.info.connection`,
						mapping: { true: 'connected', false: 'disconnected' },
					},
				},
				indicators: deviceIndicators(base),
				actions: [
					{
						id: 'smartControl',
						icon: icon('remote', online ? 'ok' : 'inactive'),
						description: { en: 'Smart Control on/off', de: 'Intelligente Steuerung ein/aus' },
						handler: (deviceId, ctx) => this._toggleSmartControl(deviceId, ctx),
					},
					...(powerWritable
						? [
								{
									id: 'power',
									icon: icon('power', online ? 'ok' : 'inactive'),
									description: { en: 'Power on/off', de: 'Ein-/Ausschalten' },
									handler: (/** @type {string} */ deviceId, /** @type {any} */ ctx) =>
										this._togglePower(deviceId, ctx),
								},
							]
						: []),
					...MACHINE_COMMANDS.map(c => ({
						id: c.id,
						icon: icon(/** @type {any} */ (c.iconName), online ? 'ok' : 'inactive'),
						description: c.label,
						handler: (deviceId, ctx) => this._machineCommand(deviceId, ctx, c),
					})),
					{
						id: 'program',
						icon: icon('washer', online ? 'info' : 'inactive'),
						description: { en: 'Program', de: 'Programm' },
						handler: (deviceId, ctx) => this._editSetting(deviceId, ctx, PROGRAM_SETTING),
					},
					...WRITABLE_SETTINGS.map(s => ({
						id: s.key,
						icon: icon(/** @type {any} */ (s.iconName), 'info'),
						description: s.label,
						handler: (deviceId, ctx) => this._editSetting(deviceId, ctx, s),
					})),
					...(hasSpecial
						? [
								{
									id: 'specialFunctions',
									icon: icon('bubble', online ? 'info' : 'inactive'),
									description: { en: 'Special functions', de: 'Sonderfunktionen' },
									handler: (/** @type {string} */ deviceId, /** @type {any} */ ctx) =>
										this._editSpecialFunctions(deviceId, ctx),
								},
							]
						: []),
					{
						id: 'rename',
						icon: icon('edit', 'info'),
						description: { en: 'Rename', de: 'Umbenennen' },
						handler: (deviceId, ctx) => this._rename(deviceId, ctx),
					},
				],
				hasDetails: true,
			});
		}
	}

	/**
	 * Compact details list: info states and the current sensor values.
	 *
	 * @param {string} deviceId - The device id.
	 * @returns {Promise<import('@iobroker/dm-utils').DeviceDetails<string>>} the details
	 */
	async getDeviceDetails(deviceId) {
		const base = `${this.adapter.namespace}.${deviceId}`;
		/** @type {Record<string, any>} */
		const items = {};
		for (const info of INFO_STATES) {
			const st = await this.adapter.getStateAsync(`${base}.${info.id}`);
			if (st && st.val !== null && st.val !== undefined && st.val !== '') {
				items[info.id.replace(/\./g, '_')] = {
					type: 'staticInfo',
					label: info.label,
					data: `${st.val}${info.unit || ''}`,
					addColon: true,
					size: INFO_FONT_SIZE,
					newLine: true,
				};
			}
		}
		return /** @type {import('@iobroker/dm-utils').DeviceDetails<string>} */ ({
			id: deviceId,
			schema: { type: 'panel', innerStyle: { maxWidth: 520 }, items },
		});
	}

	/**
	 * Toggles the appliance on or off. Power is a two-value setting (On/Off), so
	 * one click flips it instead of opening a dialog. Written with ack false, so
	 * the adapter posts it to the device.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards
	 */
	async _togglePower(deviceId, context) {
		const stateId = `${this.adapter.namespace}.${deviceId}.sensors.power.power`;
		const obj = await this.adapter.getObjectAsync(stateId);
		if (!obj) {
			await context.showMessage({
				en: 'Power is not available yet. Connect the appliance first.',
				de: 'Ein-/Ausschalten ist noch nicht verfügbar. Verbinde zuerst das Gerät.',
			});
			return NONE;
		}
		const st = await this.adapter.getStateAsync(stateId);
		const isOn = String(st && st.val).toLowerCase() === 'on';
		const next = isOn ? 'Off' : 'On';
		await this.adapter.setStateAsync(stateId, { val: next, ack: false });
		await context.showMessage({
			en: `Sent "${next}" to the appliance.`,
			de: `„${next}" an das Gerät gesendet.`,
		});
		return RELOAD;
	}

	/**
	 * Whether Smart Control (remote control) is known to be off.
	 *
	 * @param {string} base - The device's full id.
	 * @returns {Promise<boolean>} True only when the appliance reports it off.
	 */
	async _smartControlOff(base) {
		const st = await this.adapter.getStateAsync(`${base}.diagnostics.remoteControl.value`);
		return !!st && st.val === false;
	}

	/**
	 * Toggles Smart Control (remote control) on or off. Start, pause and stop are
	 * only accepted while it is on. Whether the appliance lets ioBroker switch it
	 * depends on the model; if the write is rejected, the state stays as it was.
	 * Written with ack false, so the adapter posts it to the device.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards
	 */
	async _toggleSmartControl(deviceId, context) {
		const stateId = `${this.adapter.namespace}.${deviceId}.diagnostics.remoteControl.value`;
		const obj = await this.adapter.getObjectAsync(stateId);
		if (!obj) {
			await context.showMessage({
				en: 'Smart Control is not available yet. Connect the appliance first.',
				de: 'Intelligente Steuerung ist noch nicht verfügbar. Verbinde zuerst das Gerät.',
			});
			return NONE;
		}
		const st = await this.adapter.getStateAsync(stateId);
		const next = !(st && st.val === true);
		await this.adapter.setStateAsync(stateId, { val: next, ack: false });
		await context.showMessage({
			en: `Sent Smart Control ${next ? 'on' : 'off'} to the appliance.`,
			de: `Intelligente Steuerung ${next ? 'ein' : 'aus'} an das Gerät gesendet.`,
		});
		return RELOAD;
	}

	/**
	 * Sends a machine-state command (start/pause/stop). All three need Smart
	 * Control on. Written with ack false, so the adapter posts it to the device.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @param {(typeof MACHINE_COMMANDS)[number]} command - The command to send.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards
	 */
	async _machineCommand(deviceId, context, command) {
		const base = `${this.adapter.namespace}.${deviceId}`;
		const stateId = `${base}.sensors.operationalState.state`;
		const obj = await this.adapter.getObjectAsync(stateId);
		if (!obj) {
			await context.showMessage({
				en: 'Control is not available yet. Connect the appliance first.',
				de: 'Steuerung ist noch nicht verfügbar. Verbinde zuerst das Gerät.',
			});
			return NONE;
		}
		if (await this._smartControlOff(base)) {
			await context.showMessage({
				en: 'Enable Smart Control (remote control) first.',
				de: 'Aktiviere zuerst die intelligente Steuerung (Fernsteuerung).',
			});
			return NONE;
		}
		await this.adapter.setStateAsync(stateId, { val: command.value, ack: false });
		await context.showMessage({
			en: `Sent "${command.label.en}" to the appliance.`,
			de: `„${command.label.de}" an das Gerät gesendet.`,
		});
		return RELOAD;
	}

	/**
	 * One dialog for all special functions the appliance reports (bubble soak,
	 * pre-wash, intensive), each a checkbox. They need Smart Control on, like the
	 * machine commands; the appliance also only accepts turning one on when the
	 * selected program supports it. Changed toggles are written with ack false,
	 * so the adapter posts them to the device.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards on a change
	 */
	async _editSpecialFunctions(deviceId, context) {
		const base = `${this.adapter.namespace}.${deviceId}`;
		/** @type {{fn: (typeof SPECIAL_FUNCTIONS)[number], on: boolean}[]} */
		const present = [];
		for (const fn of SPECIAL_FUNCTIONS) {
			if (!(await this.adapter.getObjectAsync(`${base}.control.course.${fn.id}`))) {
				continue;
			}
			const st = await this.adapter.getStateAsync(`${base}.control.course.${fn.id}`);
			present.push({ fn, on: !!(st && st.val === true) });
		}
		if (!present.length) {
			await context.showMessage({
				en: 'No special functions are available on this appliance.',
				de: 'Für dieses Gerät sind keine Sonderfunktionen verfügbar.',
			});
			return NONE;
		}
		if (await this._smartControlOff(base)) {
			await context.showMessage({
				en: 'Enable Smart Control (remote control) first.',
				de: 'Aktiviere zuerst die intelligente Steuerung (Fernsteuerung).',
			});
			return NONE;
		}
		/** @type {Record<string, any>} */
		const items = {};
		/** @type {Record<string, boolean>} */
		const data = {};
		for (const { fn, on } of present) {
			items[fn.id] = { type: 'checkbox', label: fn.label, newLine: true, xs: 12 };
			data[fn.id] = on;
		}
		const result = await context.showForm(/** @type {any} */ ({ type: 'panel', items }), {
			data,
			title: { en: 'Special functions', de: 'Sonderfunktionen' },
			buttons: [
				{ type: 'apply', label: { en: 'Apply', de: 'Anwenden' }, variant: 'contained', color: 'primary' },
				'cancel',
			],
			maxWidth: 'xs',
		});
		if (!result) {
			return NONE;
		}
		/** @type {string[]} */
		const changedEn = [];
		/** @type {string[]} */
		const changedDe = [];
		for (const { fn, on } of present) {
			const next = result[fn.id] === true;
			if (next !== on) {
				await this.adapter.setStateAsync(`${base}.control.course.${fn.id}`, { val: next, ack: false });
				changedEn.push(`${fn.label.en} ${next ? 'on' : 'off'}`);
				changedDe.push(`${fn.label.de} ${next ? 'ein' : 'aus'}`);
			}
		}
		if (!changedEn.length) {
			return NONE;
		}
		await context.showMessage({
			en: `Sent ${changedEn.join(', ')} to the appliance.`,
			de: `An das Gerät gesendet: ${changedDe.join(', ')}.`,
		});
		return RELOAD;
	}

	/**
	 * Dialog for a writable setting: a select of the values the appliance
	 * reported as allowed. The chosen value is written with ack false, so the
	 * adapter posts it to the device.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @param {(typeof WRITABLE_SETTINGS)[number]} setting - The setting.
	 * @returns {Promise<{refresh: 'none'}>} nothing to reload
	 */
	async _editSetting(deviceId, context, setting) {
		const stateId = `${this.adapter.namespace}.${deviceId}.${setting.channel}.${setting.key}`;
		const obj = await this.adapter.getObjectAsync(stateId);
		if (!obj) {
			await context.showMessage({
				en: 'This setting is not available yet. Connect the appliance first.',
				de: 'Diese Einstellung ist noch nicht verfügbar. Verbinde zuerst das Gerät.',
			});
			return NONE;
		}
		const st = await this.adapter.getStateAsync(stateId);
		const options = toOptions(/** @type {any} */ (obj.common?.states));
		const value = st && st.val !== null && st.val !== undefined ? String(st.val) : '';
		const item = options.length
			? { type: 'select', options, label: setting.label }
			: { type: 'text', label: setting.label };
		const result = await context.showForm(
			/** @type {any} */ ({ type: 'panel', items: { value: { ...item, newLine: true, xs: 12 } } }),
			{
				data: { value },
				title: setting.label,
				buttons: [
					{ type: 'apply', label: { en: 'Apply', de: 'Anwenden' }, variant: 'contained', color: 'primary' },
					'cancel',
				],
				maxWidth: 'xs',
			},
		);
		const chosen = result && result.value;
		if (chosen === undefined || chosen === null || chosen === '' || chosen === value) {
			return NONE;
		}
		await this.adapter.setStateAsync(stateId, { val: chosen, ack: false });
		await context.showMessage({
			en: `Sent "${chosen}" to the appliance.`,
			de: `„${chosen}" an das Gerät gesendet.`,
		});
		return NONE;
	}

	/**
	 * Renames the device (its object name).
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards on a change
	 */
	async _rename(deviceId, context) {
		const fullId = `${this.adapter.namespace}.${deviceId}`;
		const obj = await this.adapter.getObjectAsync(fullId);
		const value = String(obj?.common?.name || deviceId);
		const result = await context.showForm(
			{
				type: 'panel',
				items: {
					value: { type: 'text', label: { en: 'Name', de: 'Name' }, newLine: true, xs: 12, maxLength: 64 },
				},
			},
			{
				data: { value },
				title: { en: 'Rename', de: 'Umbenennen' },
				buttons: [
					{
						type: 'apply',
						label: { en: 'Rename', de: 'Umbenennen' },
						variant: 'contained',
						color: 'primary',
					},
					'cancel',
				],
				maxWidth: 'xs',
			},
		);
		const name = String(result?.value ?? '').trim();
		if (!result || !name || name === value) {
			return NONE;
		}
		await this.adapter.extendObjectAsync(fullId, { common: { name } });
		return RELOAD;
	}
}

module.exports = { SmartthingsDeviceManagement, toOptions };
