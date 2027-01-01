'use strict';

// ============================================================================
// Device Manager integration (@iobroker/dm-utils) for the appliances of this
// instance. Each configured device is one card: connection status, model,
// live indicators of its states, and an action per writable setting (a small
// dialog with the values the appliance reported as allowed). Writes go through
// the normal state (ack false), so the adapter posts them to the device.
// ============================================================================

const { DeviceManagement } = require('@iobroker/dm-utils');
const { REPORT_ISSUE_URL } = require('./resourceDump');
const { deviceIndicators, instanceIndicators, icon, iconBadged } = require('./dmIndicators');

const NONE = { refresh: /** @type {const} */ ('none') };
const RELOAD = { refresh: /** @type {const} */ ('devices') };
const INFO_FONT_SIZE = 12;

/** Channel with the settings, start and stop of an oven. */
const OVEN_CHANNEL = 'control.cooking';

/** Writable settings of a washer or dishwasher, each a card action with a select dialog. */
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
	{ key: 'sanitize', channel: 'config.dishwasher', iconName: 'bubble', label: { en: 'Sanitize', de: 'Hygiene' } },
	{
		key: 'speedBooster',
		channel: 'config.dishwasher',
		iconName: 'bolt',
		label: { en: 'Speed Booster', de: 'Speed Booster' },
	},
	{ key: 'selectedZone', channel: 'config.dishwasher', iconName: 'sliders', label: { en: 'Zone', de: 'Zone' } },
	{
		key: 'rinseLevel',
		channel: 'config.dishwasher',
		iconName: 'water',
		label: { en: 'Rinse aid level', de: 'Klarspülerstufe' },
	},
	{ key: 'mode', channel: OVEN_CHANNEL, iconName: 'sliders', label: { en: 'Mode', de: 'Betriebsart' } },
	{
		key: 'temperature',
		channel: OVEN_CHANNEL,
		iconName: 'thermometer',
		label: { en: 'Temperature (°C)', de: 'Temperatur (°C)' },
	},
	{ key: 'duration', channel: OVEN_CHANNEL, iconName: 'timer', label: { en: 'Duration (min)', de: 'Dauer (min)' } },
];

/** Program selection, reused through the same select dialog as the settings. */
const PROGRAM_SETTING = {
	key: 'program',
	channel: 'control.course',
	iconName: 'washer',
	label: { en: 'Program', de: 'Programm' },
};

/**
 * The everyday settings (program, temperature, spin, rinse) bundled behind one
 * icon so the card is not flooded with select icons. Each is a select of the
 * values the appliance reported as allowed.
 */
const GENERAL_SETTINGS = [PROGRAM_SETTING, ...WRITABLE_SETTINGS];

/**
 * Hint shown for Smart Control: it cannot be switched on over the network (the
 * appliance acknowledges the write but ignores it), it has to be enabled on the
 * appliance itself. Mirrors the hint of the Home Assistant integration.
 */
const SMART_CONTROL_HINT = {
	en: 'Remote control is switched off on this appliance. Check your appliance’s manual for how to enable remote control before ioBroker can control it.',
	de: 'Die Fernsteuerung ist bei diesem Gerät ausgeschaltet. Schauen Sie im Handbuch Ihres Geräts nach, wie Sie die Fernsteuerung aktivieren, bevor ioBroker es steuern kann.',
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
	{ id: 'extraRinse', iconName: 'water', label: { en: 'Extra rinse', de: 'Extra-Spülen' } },
	{ id: 'quickDrive', iconName: 'timer', label: { en: 'QuickDrive', de: 'QuickDrive' } },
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
	{ id: 'sensors.operationalState.delayStartTime', label: { en: 'Delay start', de: 'Startverzögerung' } },
	{ id: 'sensors.power.power', label: { en: 'Power', de: 'Betrieb' } },
	{ id: 'sensors.energy.instantaneousPower', label: { en: 'Current power', de: 'Aktuelle Leistung' }, unit: ' W' },
	{ id: 'sensors.energy.cumulativePower', label: { en: 'Energy total', de: 'Energie gesamt' }, unit: ' Wh' },
	{ id: 'sensors.water.cumulativeWater', label: { en: 'Water total', de: 'Wasser gesamt' }, unit: ' ml' },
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
			const scState = await this.adapter.getStateAsync(`${base}.diagnostics.remoteControl.value`);
			const scOn = !!(scState && scState.val === true);
			// Command colour: grey offline, otherwise green when actionable, red when not.
			const scColor = !online ? 'inactive' : scOn ? 'ok' : 'error';
			const powerObj = await this.adapter.getObjectAsync(`${base}.sensors.power.power`);
			const powerWritable = !powerObj || powerObj.common?.write !== false;
			const programObj = await this.adapter.getObjectAsync(`${base}.control.course.program`);
			// Start, pause and stop only for appliances whose machine state can be written.
			const stateObj = await this.adapter.getObjectAsync(`${base}.sensors.operationalState.state`);
			const isOven = !!(await this.adapter.getObjectAsync(`${base}.${OVEN_CHANNEL}.start`));
			const commands = isOven
				? MACHINE_COMMANDS.filter(c => c.id !== 'pause')
				: !stateObj || stateObj.common?.write !== false
					? MACHINE_COMMANDS
					: [];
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
				// Washer icon with an online/offline badge in the corner (green when
				// connected, grey when not), so the connection is visible at a glance.
				icon: iconBadged('washer', online ? 'info' : 'inactive', online ? 'ok' : 'inactive'),
				manufacturer: 'Samsung',
				model: { stateId: `${base}.info.model` },
				color: online ? undefined : '#fff',
				backgroundColor: online ? undefined : '#f44336',
				indicators: deviceIndicators(base, /** @type {any} */ (programObj?.common?.states)),
				actions: [
					{
						id: 'smartControl',
						icon: icon('remote', scColor),
						description: { en: 'Smart Control', de: 'Intelligente Steuerung' },
						handler: (deviceId, ctx) => this._smartControlInfo(deviceId, ctx),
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
					...commands.map(c => ({
						id: c.id,
						icon: icon(
							/** @type {any} */ (c.iconName),
							!online ? 'inactive' : c.id === 'start' ? scColor : c.id === 'stop' ? 'error' : 'info',
						),
						description: c.label,
						handler: (deviceId, ctx) =>
							isOven ? this._ovenCommand(deviceId, ctx, c.id) : this._machineCommand(deviceId, ctx, c),
					})),
					{
						id: 'generalFunctions',
						icon: icon('sliders', online ? 'info' : 'inactive'),
						description: { en: 'General functions', de: 'Allgemeine Funktionen' },
						handler: (deviceId, ctx) => this._editGeneralFunctions(deviceId, ctx),
					},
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
						id: 'deviceReport',
						icon: icon('report', online ? 'info' : 'inactive'),
						description: { en: 'Create device report', de: 'Gerätebericht erstellen' },
						handler: (deviceId, ctx) => this._deviceReport(deviceId, ctx),
					},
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
	 * Shows the Smart Control (remote control) status. It is read-only: the
	 * appliance does not let Smart Control be turned on over the network (a write
	 * is acknowledged but ignored), it has to be enabled on the appliance itself.
	 * When it is off, the hint explains that; start, pause, stop and the special
	 * functions stay blocked until it is on.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none'}>} nothing to reload
	 */
	async _smartControlInfo(deviceId, context) {
		const base = `${this.adapter.namespace}.${deviceId}`;
		const st = await this.adapter.getStateAsync(`${base}.diagnostics.remoteControl.value`);
		if (st && st.val === true) {
			await context.showMessage({
				en: 'Smart Control is on. The appliance can be controlled from ioBroker.',
				de: 'Intelligente Steuerung ist an. Das Gerät kann aus ioBroker gesteuert werden.',
			});
			return NONE;
		}
		await context.showMessage(SMART_CONTROL_HINT);
		return NONE;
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
	 * Start or stop an oven. A start is confirmed with the chosen settings first.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @param {string} command - 'start' or 'stop'.
	 * @returns {Promise<{refresh: 'none' | 'devices'}>} reload the cards after a command
	 */
	async _ovenCommand(deviceId, context, command) {
		const adapter = /** @type {any} */ (this.adapter);
		if (command === 'start') {
			const base = `${this.adapter.namespace}.${deviceId}.${OVEN_CHANNEL}`;
			const mode = (await this.adapter.getStateAsync(`${base}.mode`))?.val;
			const names = /** @type {any} */ ((await this.adapter.getObjectAsync(`${base}.mode`))?.common?.states);
			const temperature = (await this.adapter.getStateAsync(`${base}.temperature`))?.val;
			const duration = (await this.adapter.getStateAsync(`${base}.duration`))?.val;
			const text = `${names?.[String(mode)] || mode}, ${temperature} °C, ${duration} min`;
			if (!(await context.showConfirmation({ en: `Start the oven? ${text}`, de: `Backofen starten? ${text}` }))) {
				return NONE;
			}
		}
		const problem = await (command === 'start' ? adapter.startOven(deviceId) : adapter.stopOven(deviceId));
		await context.showMessage(
			problem
				? { en: `Not possible: ${problem.en}`, de: problem.de }
				: command === 'start'
					? { en: 'The start was sent to the oven.', de: 'Der Start wurde an den Backofen gesendet.' }
					: { en: 'The stop was sent to the oven.', de: 'Das Stoppen wurde an den Backofen gesendet.' },
		);
		return problem ? NONE : RELOAD;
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
		const result = await context.showForm(
			/** @type {any} */ ({ type: 'panel', items }),
			{
				data,
				title: { en: 'Special functions', de: 'Sonderfunktionen' },
				buttons: [
					{ type: 'apply', label: { en: 'Apply', de: 'Anwenden' }, variant: 'contained', color: 'primary' },
					'cancel',
				],
				maxWidth: 'xs',
			},
		);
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
	 * One dialog for the everyday settings (program, temperature, spin, rinse),
	 * each a select of the values the appliance reported as allowed, so the card
	 * is not flooded with icons. Only settings the appliance reports are shown.
	 * Changed values are written with ack false, so the adapter posts them.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none'}>} nothing to reload
	 */
	async _editGeneralFunctions(deviceId, context) {
		const base = `${this.adapter.namespace}.${deviceId}`;
		/** @type {{setting: (typeof GENERAL_SETTINGS)[number], value: string}[]} */
		const present = [];
		for (const setting of GENERAL_SETTINGS) {
			const stateId = `${base}.${setting.channel}.${setting.key}`;
			const obj = await this.adapter.getObjectAsync(stateId);
			if (!obj || obj.common?.write === false) {
				continue;
			}
			const st = await this.adapter.getStateAsync(stateId);
			present.push({ setting, value: st && st.val !== null && st.val !== undefined ? String(st.val) : '' });
		}
		if (!present.length) {
			await context.showMessage({
				en: 'These settings are not available yet. Connect the appliance first.',
				de: 'Diese Einstellungen sind noch nicht verfügbar. Verbinde zuerst das Gerät.',
			});
			return NONE;
		}
		/** @type {Record<string, any>} */
		const items = {};
		/** @type {Record<string, string>} */
		const data = {};
		for (const { setting, value } of present) {
			const stateId = `${base}.${setting.channel}.${setting.key}`;
			const obj = await this.adapter.getObjectAsync(stateId);
			const options = toOptions(/** @type {any} */ (obj?.common?.states));
			const { type, min, max } = /** @type {any} */ (obj?.common || {});
			items[setting.key] = options.length
				? { type: 'select', options, label: setting.label, newLine: true, xs: 12 }
				: type === 'number'
					? { type: 'number', min, max, label: setting.label, newLine: true, xs: 12 }
					: { type: 'text', label: setting.label, newLine: true, xs: 12 };
			data[setting.key] = value;
		}
		const result = await context.showForm(
			/** @type {any} */ ({ type: 'panel', items }),
			{
				data,
				title: { en: 'General functions', de: 'Allgemeine Funktionen' },
				buttons: [
					{ type: 'apply', label: { en: 'Apply', de: 'Anwenden' }, variant: 'contained', color: 'primary' },
					'cancel',
				],
				maxWidth: 'xs',
			},
		);
		if (!result) {
			return NONE;
		}
		/** @type {string[]} */
		const changed = [];
		const smartControlOff = await this._smartControlOff(base);
		for (const { setting, value } of present) {
			const chosen = result[setting.key];
			if (chosen !== undefined && chosen !== null && chosen !== '' && String(chosen) !== value) {
				if (
					smartControlOff &&
					/** @type {any} */ (this.adapter).needsSmartControl(`${base}.${setting.channel}.${setting.key}`)
				) {
					await context.showMessage(SMART_CONTROL_HINT);
					return NONE;
				}
				await this.adapter.setStateAsync(`${base}.${setting.channel}.${setting.key}`, {
					val: typeof items[setting.key].min === 'number' ? Number(chosen) : chosen,
					ack: false,
				});
				changed.push(String(chosen));
			}
		}
		if (!changed.length) {
			return NONE;
		}
		if (present.every(p => p.setting.channel === OVEN_CHANNEL)) {
			await context.showMessage({
				en: 'Saved for the next start. Nothing was sent to the oven yet.',
				de: 'Für den nächsten Start gespeichert. An den Backofen wurde noch nichts gesendet.',
			});
			return NONE;
		}
		await context.showMessage({
			en: `Sent ${changed.join(', ')} to the appliance.`,
			de: `An das Gerät gesendet: ${changed.join(', ')}.`,
		});
		return NONE;
	}

	/**
	 * Reads all resources of the appliance and shows them as a text to copy into
	 * a GitHub issue, so that support for the appliance can be added or extended.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {import('@iobroker/dm-utils').ActionContext} context - The action context.
	 * @returns {Promise<{refresh: 'none'}>} nothing to reload
	 */
	async _deviceReport(deviceId, context) {
		const progress = await context.openProgress(
			{ en: 'Creating device report', de: 'Gerätebericht wird erstellt' },
			{
				indeterminate: true,
				label: {
					en: 'Reading all data of the appliance. This can take up to two minutes.',
					de: 'Alle Daten des Geräts werden gelesen. Das kann bis zu zwei Minuten dauern.',
				},
			},
		);
		let report = null;
		try {
			report = await /** @type {any} */ (this.adapter).createDeviceReport(deviceId);
		} catch (error) {
			this.adapter.log.warn(
				`[${deviceId}] device report failed: ${error instanceof Error ? error.message : error}`,
			);
		} finally {
			await progress.close();
		}
		if (!report) {
			await context.showMessage({
				en: 'The report could not be created. The appliance must be connected; switch it on and try again.',
				de: 'Der Bericht konnte nicht erstellt werden. Das Gerät muss verbunden sein; schalte es ein und versuche es erneut.',
			});
			return NONE;
		}
		await context.showForm(
			{
				type: 'panel',
				items: {
					_hint: {
						type: 'staticText',
						text: {
							en: 'Copy the report and paste it into the form on GitHub. Serial numbers, network and account data were removed; please look through the text before you post it, the issue is public.',
							de: 'Kopiere den Bericht und füge ihn in das Formular auf GitHub ein. Seriennummern, Netzwerk- und Kontodaten wurden entfernt; bitte sieh den Text vor dem Absenden durch, das Issue ist öffentlich.',
						},
						newLine: true,
						xs: 12,
					},
					report: {
						type: 'text',
						label: { en: 'Device report', de: 'Gerätebericht' },
						readOnly: true,
						minRows: 8,
						maxRows: 16,
						newLine: true,
						xs: 12,
					},
					_link: {
						type: 'staticText',
						text: { en: 'Open the form on GitHub', de: 'Formular auf GitHub öffnen' },
						href: REPORT_ISSUE_URL,
						target: '_blank',
						button: true,
						newLine: true,
						xs: 12,
					},
				},
			},
			{
				data: { report: JSON.stringify(report) },
				title: { en: 'Device report', de: 'Gerätebericht' },
				buttons: [
					{
						type: 'copyToClipboard',
						label: { en: 'Copy', de: 'Kopieren' },
						copyToClipboardAttr: 'report',
						variant: 'contained',
						color: 'primary',
					},
					'close',
				],
				maxWidth: 'md',
			},
		);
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
