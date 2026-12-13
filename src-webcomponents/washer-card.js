// Web component <iob-smartthings-local-washer-card>: one appliance as a card in
// the look of the small Device Manager card: header with icon, name and status
// icons, the values as small rows and one icon per writable setting, each with
// its own small dialog. Bundled by scripts/build-webcomponents.mjs into
// admin/webcomponents/washer-card.js; its manifest is next to it.
//
// The card shows the known states. Writes go to the config states with ack
// false, so the adapter posts them to the appliance (the same path as the
// Device Manager action). Dialogs read their state once when they open, so the
// card subscribes only what it shows.

import { IobWebComponent, defineWebComponent, getThemeCssVariables } from '@iobroker/web-components/element';
import { svg } from '../lib/icons.js';
import { WASHER_COURSES_TABLE_02 } from '../lib/deviceTypes/index.js';

const ADAPTER = 'smartthings-local';
const TAG = 'iob-smartthings-local-washer-card';
/** How long an icon shows that its command is being sent */
const BUSY_MS = 2500;

/** States of an appliance the card shows, relative to the device */
const STATES = [
	'info.connection',
	'sensors.operationalState.state',
	'sensors.operationalState.remainingTime',
	'sensors.operationalState.progress',
	'sensors.operationalState.progressPercentage',
	'sensors.power.power',
	'sensors.energy.instantaneousPower',
	'sensors.kidsLock.kidsLock',
	'config.washer.waterTemperature',
	'config.washer.spinLevel',
	'config.washer.rinseCycles',
	'control.course.program',
	'control.course.bubbleSoak',
	'control.course.preWash',
	'control.course.intensive',
	'diagnostics.remoteControl.value',
];

/** Shown in the editor of a host while no appliance is chosen */
const SAMPLE = {
	'info.connection': true,
	'sensors.operationalState.state': 'run',
	'sensors.operationalState.remainingTime': '01:12',
	'sensors.operationalState.progress': 'washing',
	'sensors.operationalState.progressPercentage': 42,
	'sensors.power.power': 'On',
	'sensors.energy.instantaneousPower': 500,
	'sensors.kidsLock.kidsLock': 'Ready',
	'config.washer.waterTemperature': '40',
	'config.washer.spinLevel': '1200',
	'config.washer.rinseCycles': '2',
	'control.course.program': '1C',
	'control.course.bubbleSoak': false,
	'control.course.preWash': false,
	'control.course.intensive': false,
	'diagnostics.remoteControl.value': true,
};

const T = {
	washer: { en: 'Washer', de: 'Waschmaschine' },
	connected: { en: 'Connected', de: 'Verbunden' },
	disconnected: { en: 'Disconnected', de: 'Getrennt' },
	locked: { en: 'Child lock on', de: 'Kindersicherung an' },
	unlocked: { en: 'Child lock off', de: 'Kindersicherung aus' },
	on: { en: 'On', de: 'An' },
	off: { en: 'Off', de: 'Aus' },
	state: { en: 'State', de: 'Zustand' },
	start: { en: 'Start', de: 'Starten' },
	pause: { en: 'Pause', de: 'Pause' },
	stop: { en: 'Stop', de: 'Stoppen' },
	program: { en: 'Program', de: 'Programm' },
	specialFunctions: { en: 'Special functions', de: 'Sonderfunktionen' },
	bubbleSoak: { en: 'Bubble Soak', de: 'Blasen-Einweichen' },
	preWash: { en: 'Pre-wash', de: 'Vorwäsche' },
	intensive: { en: 'Intensive', de: 'Intensiv' },
	smartControl: { en: 'Smart Control', de: 'Intelligente Steuerung' },
	smartControlOn: { en: 'Smart Control is on', de: 'Intelligente Steuerung ist an' },
	smartControlOff: { en: 'Smart Control is off', de: 'Intelligente Steuerung ist aus' },
	smartControlToggle: { en: 'Smart Control on/off', de: 'Intelligente Steuerung ein/aus' },
	power: { en: 'Power', de: 'Betrieb' },
	remainingTime: { en: 'Remaining time', de: 'Restzeit' },
	progress: { en: 'Progress', de: 'Fortschritt' },
	currentPower: { en: 'Power draw', de: 'Leistung' },
	energyTotal: { en: 'Energy total', de: 'Energie gesamt' },
	waterTemperature: { en: 'Water temperature', de: 'Waschtemperatur' },
	spinLevel: { en: 'Spin level', de: 'Schleuderdrehzahl' },
	rinseCycles: { en: 'Rinse cycles', de: 'Spülgänge' },
	childLock: { en: 'Child lock', de: 'Kindersicherung' },
	rename: { en: 'Rename', de: 'Umbenennen' },
	name: { en: 'Name', de: 'Name' },
	model: { en: 'Model', de: 'Modell' },
	manufacturer: { en: 'Manufacturer', de: 'Hersteller' },
	firmware: { en: 'Firmware', de: 'Firmware' },
	deviceId: { en: 'Device id', de: 'Geräte-ID' },
	apply: { en: 'Apply', de: 'Anwenden' },
	cancel: { en: 'Cancel', de: 'Abbrechen' },
	moreInfo: { en: 'Appliance information', de: 'Geräteinformationen' },
	noWasher: { en: 'No appliance found', de: 'Kein Gerät gefunden' },
	readOnly: { en: 'Appliance offline – settings disabled', de: 'Gerät offline – Einstellungen gesperrt' },
	noInfo: { en: 'No information yet', de: 'Noch keine Informationen' },
	nameOf: { en: 'Name of the appliance', de: 'Name des Geräts' },
};

/**
 * Writable settings of the card, one icon each, as on the Device Manager card.
 *
 * @type {{action: string, state: string, icon: Parameters<typeof svg>[0], label: {en: string, de: string}}[]}
 */
const SETTINGS = [
	{ action: 'power', state: 'sensors.power.power', icon: 'power', label: T.power },
	{ action: 'program', state: 'control.course.program', icon: 'washer', label: T.program },
	{
		action: 'waterTemperature',
		state: 'config.washer.waterTemperature',
		icon: 'thermometer',
		label: T.waterTemperature,
	},
	{ action: 'spinLevel', state: 'config.washer.spinLevel', icon: 'spin', label: T.spinLevel },
	{ action: 'rinseCycles', state: 'config.washer.rinseCycles', icon: 'water', label: T.rinseCycles },
];

/**
 * Machine-state command buttons (written to the operational state).
 *
 * @type {{action: string, value: string, icon: Parameters<typeof svg>[0], label: {en: string, de: string}, sc: boolean}[]}
 */
const COMMANDS = [
	{ action: 'start', value: 'Run', icon: 'play', label: T.start, sc: true },
	{ action: 'pause', value: 'Pause', icon: 'pause', label: T.pause, sc: true },
	{ action: 'stop', value: 'Ready', icon: 'stop', label: T.stop, sc: true },
];

/**
 * Special functions, grouped behind one icon so the card is not flooded with
 * toggles. Each is a boolean state under `control.course`; it is offered only
 * when the appliance reports it, and needs Smart Control on to write.
 *
 * @type {{action: string, state: string, label: {en: string, de: string}}[]}
 */
const SPECIAL = [
	{ action: 'bubbleSoak', state: 'control.course.bubbleSoak', label: T.bubbleSoak },
	{ action: 'preWash', state: 'control.course.preWash', label: T.preWash },
	{ action: 'intensive', state: 'control.course.intensive', label: T.intensive },
];

/**
 * Rows of the info dialog, read when it opens; `sub`: detail of the row above, small and dimmed
 *
 * @type {{state: string, label: {en: string, de: string}, sub?: boolean}[]}
 */
const INFO_ROWS = [
	{ state: 'info.deviceName', label: T.name },
	{ state: 'info.model', label: T.model },
	{ state: 'info.manufacturer', label: T.manufacturer },
	{ state: 'info.firmwareVersion', label: T.firmware },
	{ state: 'info.deviceId', label: T.deviceId },
	{ state: 'sensors.operationalState.state', label: T.state },
	{ state: 'control.course.program', label: T.program },
	{ state: 'sensors.operationalState.progressPercentage', label: T.progress },
	{ state: 'sensors.operationalState.remainingTime', label: T.remainingTime },
	{ state: 'sensors.power.power', label: T.power },
	{ state: 'sensors.energy.instantaneousPower', label: T.currentPower },
	{ state: 'sensors.energy.cumulativePower', label: T.energyTotal, sub: true },
	{ state: 'sensors.kidsLock.kidsLock', label: T.childLock },
	{ state: 'config.washer.waterTemperature', label: T.waterTemperature },
	{ state: 'config.washer.spinLevel', label: T.spinLevel },
	{ state: 'config.washer.rinseCycles', label: T.rinseCycles },
];

const STYLE = `
:host { display: block; width: 100%; height: 100%; }
* { box-sizing: border-box; }
.card {
	container-type: size;
	width: 100%; height: 100%;
	display: flex; flex-direction: column;
	overflow: hidden;
	background: var(--iob-paper);
	color: var(--iob-text);
	font-family: var(--iob-font-family);
	font-size: var(--iob-font-size);
	border: 1px solid var(--iob-divider);
	border-radius: calc(var(--iob-border-radius) * 2);
}
.header {
	display: flex; align-items: center; gap: 8px;
	padding: 6px 8px 6px 10px;
	background: var(--iob-primary); color: var(--iob-primary-contrast);
}
.header.offline { background: #f44336; color: #fff; }
.header .pic { width: 32px; height: 32px; border-radius: 50%; background: #fff; flex: none; display: inline-flex; align-items: center; justify-content: center; }
.header .pic svg { width: 22px; height: 22px; }
.title { flex: 1; min-width: 0; }
.name { font-size: 1em; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.status { display: flex; align-items: center; gap: 4px; flex: none; }
.status .ico { display: inline-flex; align-items: center; padding: 2px; border-radius: 10px; background: rgba(255,255,255,.92); }
.status svg { width: 14px; height: 14px; }
.info-btn {
	width: 26px; height: 26px; padding: 3px; flex: none; border: 0; border-radius: 50%;
	background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
}
.info-btn:hover { background: rgba(255,255,255,.2); }
.info-btn svg { width: 20px; height: 20px; }
.values {
	flex: 1; min-height: 0; overflow: auto; padding: 6px 10px;
	display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0 12px; align-content: start;
}
.value { display: flex; justify-content: space-between; gap: 6px; padding: 2px 0; font-size: 12px; opacity: .7; white-space: nowrap; }
.value .label { overflow: hidden; text-overflow: ellipsis; }
.actions { display: flex; flex-wrap: wrap; gap: 2px; padding: 2px 6px; border-top: 1px solid var(--iob-divider); }
.action {
	width: 34px; height: 34px; padding: 6px; border: 0; border-radius: 50%;
	background: transparent; cursor: pointer;
	display: inline-flex; align-items: center; justify-content: center;
}
.action:hover { background: var(--iob-divider); }
.action svg { width: 22px; height: 22px; }
.action.busy { animation: pulse 1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .5; } }
button:disabled { cursor: default; opacity: .4; }
.empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--iob-text-secondary); padding: 12px; text-align: center; }
.edit button { pointer-events: none; }
`;

/** Styles of the info dialog: its element is moved into the dialog of the host, outside the card */
const INFO_STYLE = `
:host { display: block; color: var(--iob-text); font-family: var(--iob-font-family); font-size: var(--iob-font-size); }
.blocks { columns: 2 220px; column-gap: 24px; }
.block { break-inside: avoid; }
.row { padding: 2px 0; font-size: .9em; word-break: break-word; }
.row b { font-weight: 600; }
.empty { color: var(--iob-text-secondary); }
`;

/** Styles of the setting dialogs: a coloured bar, one field, buttons at the bottom */
const DIALOG_STYLE = `
:host { display: block; color: var(--iob-text); font-family: var(--iob-font-family); font-size: var(--iob-font-size); }
* { box-sizing: border-box; }
.bar {
	margin: 0 0 8px; padding: 4px 10px; border-radius: var(--iob-border-radius);
	background: var(--iob-primary); color: var(--iob-primary-contrast);
	font-size: .8em; font-weight: 600; text-transform: uppercase; letter-spacing: .04em;
}
label { display: flex; flex-direction: column; gap: 2px; font-size: .75em; color: var(--iob-text-secondary); min-width: 0; }
select, input {
	width: 100%; min-width: 0; padding: 5px 6px; font: inherit; font-size: 1.15em;
	color: var(--iob-text); background: transparent;
	border: 1px solid var(--iob-divider); border-radius: var(--iob-border-radius);
}
.buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.buttons button {
	padding: 6px 14px; font-family: inherit; font-size: .85em; font-weight: 600; text-transform: uppercase;
	border: 0; border-radius: var(--iob-border-radius); background: transparent; color: var(--iob-primary); cursor: pointer;
}
.buttons button.primary { background: var(--iob-primary); color: var(--iob-primary-contrast); }
`;

/** Extra styles for the checkbox dialog (special functions) */
const CHECK_STYLE = `
.check { flex-direction: row; align-items: center; gap: 8px; padding: 5px 2px; font-size: 1em; color: var(--iob-text); cursor: pointer; }
.check input { width: auto; min-width: 0; }
`;

/**
 * @param {unknown} value text
 * @returns {string} HTML-escaped text
 */
function esc(value) {
	return String(value ?? '').replace(
		/[&<>"']/g,
		c =>
			/** @type {Record<string, string>} */ ({
				'&': '&amp;',
				'<': '&lt;',
				'>': '&gt;',
				'"': '&quot;',
				"'": '&#39;',
			})[c],
	);
}

/**
 * Turns the `common.states` of a state into select options.
 *
 * @param {Record<string, string> | string[] | undefined} states the state's `common.states`
 * @returns {{label: string, value: string}[]} the options (empty when there are none)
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

/** One appliance as a card, in the look of the small Device Manager card. */
class WasherCard extends IobWebComponent {
	/** @type {string} appliance found without a setting: the first of the instance */
	#autoBase = '';

	/** @type {string} instance the automatic search ran for */
	#searched = '';

	/** @type {string} setting being sent */
	#busy = '';

	/** @type {ReturnType<typeof setTimeout> | undefined} */
	#busyTimer;

	/** Builds the shadow root and the click handler. */
	constructor() {
		super();
		const root = this.attachShadow({ mode: 'open' });
		root.innerHTML = `<style>${STYLE}</style><div class="card"></div>`;
		root.addEventListener('click', e => this.#onClick(/** @type {Event} */ (e)));
	}

	/** Clears the busy timer when the card leaves the DOM. */
	disconnectedCallback() {
		super.disconnectedCallback();
		clearTimeout(this.#busyTimer);
		this.#busy = '';
	}

	/** @returns {string} instance of the settings, `smartthings-local.0` if none */
	get #instance() {
		const instance = String(this.settings.instance || '').replace(/^system\.adapter\./, '');
		return instance || `${ADAPTER}.0`;
	}

	/** @returns {string} full id of the appliance device, empty while unknown */
	get #base() {
		return String(this.settings.washer || '') || this.#autoBase;
	}

	/**
	 * @param {Record<string, unknown>} settings settings of the host
	 * @returns {string[]} states of the appliance the card shows
	 */
	getStateIds(settings) {
		const base = String(settings.washer || '') || this.#autoBase;
		return base ? STATES.map(s => `${base}.${s}`) : [];
	}

	/**
	 * @param {Record<string, unknown>} settings settings of the host
	 * @returns {string[]} the device, for its name
	 */
	getObjectIds(settings) {
		const base = String(settings.washer || '') || this.#autoBase;
		return base ? [base, `${base}.sensors.power.power`] : [];
	}

	/** @returns {boolean} the appliance acts on power on/off (read-only otherwise) */
	#powerWritable() {
		const obj = this.objects[`${this.#base}.sensors.power.power`];
		return !obj || obj.common?.write !== false;
	}

	/** @returns {typeof SPECIAL} the special functions this appliance reports */
	#specialPresent() {
		if (this.editMode) {
			return SPECIAL;
		}
		return SPECIAL.filter(s => {
			const value = this.#val(s.state);
			return value !== null && value !== undefined;
		});
	}

	/** Without a chosen appliance, take the first one of the instance */
	#findWasher() {
		const instance = this.#instance;
		if (!this.socket || this.settings.washer || this.#searched === instance) {
			return;
		}
		this.#searched = instance;
		this.socket
			.getObjectViewSystem('device', `${instance}.`, `${instance}.香`)
			.then(devices => {
				const ids = Object.keys(devices || {})
					.filter(id => id.slice(instance.length + 1).indexOf('.') === -1)
					.sort();
				if (ids[0] && this.#instance === instance) {
					this.#autoBase = ids[0];
					// the setter subscribes the states of the new appliance
					this.settings = { ...this.settings };
				}
			})
			.catch(() => {});
	}

	/**
	 * @param {string} state state id relative to the appliance
	 * @returns {unknown} its value; sample data in the editor
	 */
	#val(state) {
		const base = this.#base;
		if (!base) {
			return /** @type {Record<string, unknown>} */ (SAMPLE)[state];
		}
		return this.states[`${base}.${state}`]?.val;
	}

	/** @returns {boolean} the appliance is connected and takes commands */
	#writable() {
		if (this.editMode || !this.socket || !this.#base) {
			return false;
		}
		return this.#val('info.connection') !== false;
	}

	/** Draws the card: header, the values as small rows and the icons of the settings */
	render() {
		const card = /** @type {HTMLElement} */ (this.shadowRoot?.querySelector('.card'));
		this.#findWasher();
		const base = this.#base;
		// no appliance and not in the editor: say so instead of showing made-up values
		if (!base && this.socket && !this.editMode) {
			card.className = 'card';
			card.innerHTML = `<div class="empty">${esc(this.text(T.noWasher))}</div>`;
			return;
		}
		const online = this.#val('info.connection') !== false;
		const name = String(this.text(/** @type {any} */ (this.objects[base]?.common?.name)) || base || 'Washer');

		card.className = `card${this.editMode ? ' edit' : ''}`;
		card.innerHTML = `
			<div class="header${online ? '' : ' offline'}">
				<span class="pic">${svg('washer', 'info')}</span>
				<div class="title">
					<div class="name" title="${esc(name)}">${esc(name)}</div>
				</div>
				<div class="status">${this.#statusIcons(online)}</div>
				<button class="info-btn" data-info="1" title="${esc(this.text(T.moreInfo))}">${svg('info', 'info')}</button>
			</div>
			<div class="values">${this.#values()}</div>
			${this.#actions()}`;
	}

	/**
	 * Status icons as on the Device Manager card: connection, power, child lock
	 *
	 * @param {boolean} online appliance connected
	 * @returns {string} HTML
	 */
	#statusIcons(online) {
		const icons = [
			`<span class="ico" title="${esc(this.text(online ? T.connected : T.disconnected))}">${svg(online ? 'home' : 'cloud', online ? 'ok' : 'error')}</span>`,
		];
		const sc = this.#val('diagnostics.remoteControl.value');
		if (sc !== null && sc !== undefined) {
			const on = sc === true;
			icons.push(
				`<span class="ico" title="${esc(this.text(on ? T.smartControlOn : T.smartControlOff))}">${svg('remote', on ? 'ok' : 'inactive')}</span>`,
			);
		}
		const power = String(this.#val('sensors.power.power') || '');
		if (power) {
			const on = power === 'on' || power === 'true';
			icons.push(
				`<span class="ico" title="${esc(this.text(on ? T.on : T.off))}">${svg('power', on ? 'ok' : 'inactive')}</span>`,
			);
		}
		const lock = String(this.#val('sensors.kidsLock.kidsLock') || '');
		if (lock) {
			const locked = lock === 'locked' || lock === 'on' || lock === 'true';
			icons.push(
				`<span class="ico" title="${esc(this.text(locked ? T.locked : T.unlocked))}">${svg(locked ? 'lock' : 'lockOpen', locked ? 'warning' : 'inactive')}</span>`,
			);
		}
		return icons.join('');
	}

	/** @returns {string} the values of the card: small, dimmed rows */
	#values() {
		const percent = this.#val('sensors.operationalState.progressPercentage');
		const watts = this.#val('sensors.energy.instantaneousPower');
		const rows = [
			[T.state, this.#val('sensors.operationalState.state')],
			[T.program, this.#programLabel(this.#val('control.course.program'))],
			[T.power, this.#val('sensors.power.power')],
			[T.remainingTime, this.#val('sensors.operationalState.remainingTime')],
			[T.progress, percent === null || percent === undefined || percent === '' ? '' : `${percent} %`],
			[T.currentPower, watts === null || watts === undefined || watts === '' ? '' : `${watts} W`],
			[T.waterTemperature, this.#val('config.washer.waterTemperature')],
			[T.spinLevel, this.#val('config.washer.spinLevel')],
		];
		return rows
			.filter(([, value]) => value !== null && value !== undefined && value !== '')
			.map(
				([label, value]) =>
					`<div class="value"><span class="label">${esc(this.text(/** @type {{en: string, de: string}} */ (label)))}</span><span>${esc(value)}</span></div>`,
			)
			.join('');
	}

	/** @returns {string} one icon per writable setting, plus rename */
	#actions() {
		const writable = this.#writable();
		const offline = !writable && this.#base && !this.editMode && this.socket;
		const scOn = this.#val('diagnostics.remoteControl.value') === true;
		const scOff = this.#val('diagnostics.remoteControl.value') === false;
		const scTitle = offline
			? `${this.text(T.smartControlToggle)} – ${this.text(T.readOnly)}`
			: this.text(T.smartControlToggle);
		const buttons = [
			`<button class="action${this.#busy === 'smartControl' ? ' busy' : ''}" data-action="smartControl" title="${esc(scTitle)}" ${writable || this.editMode ? '' : 'disabled'}>${svg('remote', scOn ? 'ok' : 'inactive')}</button>`,
			...COMMANDS.map(c => {
				const needsSc = c.sc && scOff && !this.editMode;
				const label = this.text(c.label);
				const title = needsSc
					? `${label} – ${this.text(T.smartControlOff)}`
					: offline
						? `${label} – ${this.text(T.readOnly)}`
						: label;
				return `<button class="action${this.#busy === c.action ? ' busy' : ''}" data-action="${c.action}" title="${esc(title)}" ${(writable && !needsSc) || this.editMode ? '' : 'disabled'}>${svg(c.icon, 'info')}</button>`;
			}),
			...SETTINGS.filter(s => s.action !== 'power' || this.#powerWritable()).map(s => {
				const label = this.text(s.label);
				const title = offline ? `${label} – ${this.text(T.readOnly)}` : label;
				return `<button class="action${this.#busy === s.action ? ' busy' : ''}" data-action="${s.action}" title="${esc(title)}" ${writable || this.editMode ? '' : 'disabled'}>${svg(s.icon, 'info')}</button>`;
			}),
			...(this.#specialPresent().length
				? (() => {
						const needsSc = scOff && !this.editMode;
						const label = this.text(T.specialFunctions);
						const title = needsSc
							? `${label} – ${this.text(T.smartControlOff)}`
							: offline
								? `${label} – ${this.text(T.readOnly)}`
								: label;
						return [
							`<button class="action${this.#busy === 'specialFunctions' ? ' busy' : ''}" data-action="specialFunctions" title="${esc(title)}" ${(writable && !needsSc) || this.editMode ? '' : 'disabled'}>${svg('bubble', 'info')}</button>`,
						];
					})()
				: []),
			`<button class="action" data-action="rename" title="${esc(this.text(T.rename))}" ${this.editMode ? 'disabled' : ''}>${svg('edit', 'info')}</button>`,
		];
		return `<div class="actions">${buttons.join('')}</div>`;
	}

	/** @param {Event} e click somewhere in the card */
	#onClick(e) {
		if (this.editMode) {
			return;
		}
		const target = /** @type {HTMLElement} */ (e.target).closest('button');
		if (!target || target.hasAttribute('disabled')) {
			return;
		}
		if (target.dataset.info) {
			// read-only: also while the appliance is offline
			this.#showInfo().catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		const action = target.dataset.action;
		if (action === 'rename') {
			this.#rename().catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		if (COMMANDS.some(c => c.action === action) && this.#writable()) {
			this.#machineCommand(action).catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		if (action === 'smartControl' && this.#writable()) {
			this.#toggleSmartControl().catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		if (action === 'power' && this.#writable()) {
			this.#togglePower().catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		if (action === 'specialFunctions' && this.#writable()) {
			this.#editSpecialFunctions().catch(err => console.warn(`<${TAG}>: ${err}`));
			return;
		}
		if (action && this.#writable()) {
			this.#editSetting(action).catch(err => console.warn(`<${TAG}>: ${err}`));
		}
	}

	/** Info dialog as the Device Manager details: points bold, in blocks over the width */
	async #showInfo() {
		const base = this.#base;
		if (!base || !this.socket) {
			return;
		}
		const socket = this.socket;
		const values = await Promise.all(INFO_ROWS.map(r => socket.getState(`${base}.${r.state}`).catch(() => null)));
		const blocks = INFO_ROWS.map((r, i) => {
			let val = values[i]?.val;
			if (r.state === 'control.course.program') {
				val = this.#programLabel(val);
			}
			if (val === null || val === undefined || val === '') {
				return '';
			}
			return `<div class="block"><div class="row"><b>${esc(this.text(r.label))}:</b> ${esc(val)}</div></div>`;
		}).filter(Boolean);
		const element = this.#themed();
		element.attachShadow({ mode: 'open' }).innerHTML =
			`<style>${INFO_STYLE}</style>${blocks.length ? `<div class="blocks">${blocks.join('')}</div>` : `<div class="empty">${esc(this.text(T.noInfo))}</div>`}`;
		const name = String(this.text(/** @type {any} */ (this.objects[base]?.common?.name)) || base);
		await this.openDialog({ title: name, element, width: 560 });
	}

	/** @returns {HTMLElement} element of a dialog that takes the theme along: it leaves the card */
	#themed() {
		const element = document.createElement('div');
		for (const [name, value] of Object.entries(getThemeCssVariables(this.theme))) {
			element.style.setProperty(name, value);
		}
		return element;
	}

	/**
	 * Toggles the appliance on or off. Power has only On/Off, so one click flips it.
	 * Written with ack false, so the adapter posts it to the appliance.
	 */
	async #togglePower() {
		const base = this.#base;
		if (!base) {
			return;
		}
		const next = String(this.#val('sensors.power.power')).toLowerCase() === 'on' ? 'Off' : 'On';
		this.#markBusy('power');
		await this.setState(`${base}.sensors.power.power`, next);
	}

	/**
	 * Toggles Smart Control (remote control) on or off, written with ack false so
	 * the adapter posts it to the appliance. Whether the appliance accepts it
	 * depends on the model.
	 */
	async #toggleSmartControl() {
		const base = this.#base;
		if (!base) {
			return;
		}
		const next = this.#val('diagnostics.remoteControl.value') !== true;
		this.#markBusy('smartControl');
		await this.setState(`${base}.diagnostics.remoteControl.value`, next);
	}

	/**
	 * One dialog with a checkbox per special function the appliance reports
	 * (bubble soak, pre-wash, intensive). Changed toggles are written with ack
	 * false, so the adapter posts them to the appliance (which needs Smart
	 * Control on and only accepts an "on" the selected program supports).
	 */
	async #editSpecialFunctions() {
		const base = this.#base;
		const present = this.#specialPresent();
		if (!base || !present.length) {
			return;
		}
		const current = present.map(s => ({ fn: s, on: this.#val(s.state) === true }));
		const chosen = await this.#checkboxDialog(
			T.specialFunctions,
			current.map(c => ({ label: this.text(c.fn.label), value: c.fn.action, checked: c.on })),
		);
		if (chosen === null) {
			return;
		}
		let wrote = false;
		for (const c of current) {
			const next = chosen.includes(c.fn.action);
			if (next !== c.on) {
				wrote = true;
				await this.setState(`${base}.${c.fn.state}`, next);
			}
		}
		if (wrote) {
			this.#markBusy('specialFunctions');
		}
	}

	/**
	 * A small dialog with a list of checkboxes, rendered by the card so it looks
	 * the same in every host.
	 *
	 * @param {{en: string, de: string}} label dialog bar label
	 * @param {{label: string, value: string, checked: boolean}[]} items the checkboxes
	 * @returns {Promise<string[] | null>} the values that are checked, null if cancelled
	 */
	async #checkboxDialog(label, items) {
		const element = this.#themed();
		const root = element.attachShadow({ mode: 'open' });
		const rows = items
			.map(
				i =>
					`<label class="check"><input type="checkbox" name="${esc(i.value)}" ${i.checked ? 'checked' : ''}><span>${esc(i.label)}</span></label>`,
			)
			.join('');
		root.innerHTML = `<style>${DIALOG_STYLE}${CHECK_STYLE}</style><form><div class="bar">${esc(this.text(label))}</div>${rows}<div class="buttons"><button type="button" data-close="1">${esc(this.text(T.cancel))}</button><button type="submit" class="primary">${esc(this.text(T.apply))}</button></div></form>`;
		const form = /** @type {HTMLFormElement} */ (root.querySelector('form'));
		const close = (/** @type {unknown} */ detail) =>
			element.dispatchEvent(new CustomEvent('iob-dialog-close', { detail, bubbles: true, composed: true }));
		form.addEventListener('submit', e => {
			e.preventDefault();
			const checked = [...form.querySelectorAll('input[type=checkbox]')]
				.filter(i => /** @type {HTMLInputElement} */ (i).checked)
				.map(i => /** @type {HTMLInputElement} */ (i).name);
			close(checked);
		});
		root.querySelector('[data-close]')?.addEventListener('click', () => close(null));
		const result = await this.openDialog({ title: label, element, width: 360 });
		return Array.isArray(result) ? result : null;
	}

	/**
	 * Sends a machine-state command (start/pause/stop) by writing the operational
	 * state with ack false, so the adapter posts it to the appliance.
	 *
	 * @param {string} action data-action of the button
	 */
	async #machineCommand(action) {
		const base = this.#base;
		const command = COMMANDS.find(c => c.action === action);
		if (!base || !command) {
			return;
		}
		this.#markBusy(action);
		await this.setState(`${base}.sensors.operationalState.state`, command.value);
	}

	/**
	 * Dialog of a writable setting: a select of the values the appliance reported as allowed (a text field when
	 * it reported none). The chosen value is written with ack false, so the adapter posts it to the appliance.
	 *
	 * @param {string} action data-action of the icon
	 */
	async #editSetting(action) {
		const base = this.#base;
		const setting = SETTINGS.find(s => s.action === action);
		if (!base || !setting || !this.socket) {
			return;
		}
		const stateId = `${base}.${setting.state}`;
		const obj = await this.socket.getObject(stateId).catch(() => null);
		const state = await this.socket.getState(stateId).catch(() => null);
		const options = toOptions(/** @type {any} */ (obj?.common?.states));
		const value = state && state.val !== null && state.val !== undefined ? String(state.val) : '';
		const chosen = await this.#dialog(setting.label, options, value);
		if (chosen === null || chosen === '' || chosen === value) {
			return;
		}
		this.#markBusy(action);
		await this.setState(stateId, chosen);
	}

	/**
	 * A small select/text dialog, rendered by the card so it looks the same in every host.
	 *
	 * @param {{en: string, de: string}} label label of the field and dialog bar
	 * @param {{label: string, value: string}[]} options select options, empty for a free text field
	 * @param {string} value current value
	 * @returns {Promise<string | null>} the chosen value, null if cancelled
	 */
	async #dialog(label, options, value) {
		const element = this.#themed();
		const root = element.attachShadow({ mode: 'open' });
		const field = options.length
			? `<select name="value">${options.map(o => `<option value="${esc(o.value)}" ${o.value === value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
			: `<input type="text" name="value" value="${esc(value)}">`;
		root.innerHTML = `<style>${DIALOG_STYLE}</style><form><div class="bar">${esc(this.text(label))}</div><label>${esc(this.text(label))}${field}</label><div class="buttons"><button type="button" data-close="1">${esc(this.text(T.cancel))}</button><button type="submit" class="primary">${esc(this.text(T.apply))}</button></div></form>`;
		const form = /** @type {HTMLFormElement} */ (root.querySelector('form'));
		const close = (/** @type {unknown} */ detail) =>
			element.dispatchEvent(new CustomEvent('iob-dialog-close', { detail, bubbles: true, composed: true }));
		form.addEventListener('submit', e => {
			e.preventDefault();
			const input = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (
				form.querySelector('[name=value]')
			);
			close(String(input?.value ?? '').trim());
		});
		root.querySelector('[data-close]')?.addEventListener('click', () => close(null));
		const result = await this.openDialog({ title: label, element, width: 360 });
		return typeof result === 'string' ? result : null;
	}

	/** Rename dialog: writes the object name */
	async #rename() {
		const base = this.#base;
		if (!base || !this.socket || this.editMode) {
			return;
		}
		const obj = await this.socket.getObject(base).catch(() => null);
		const current = String(this.text(/** @type {any} */ (obj?.common?.name)) || base);
		const name = await this.#dialog(T.nameOf, [], current);
		if (name === null || !name || name === current) {
			return;
		}
		await this.socket.extendObject(base, { common: { name } }).catch(err => console.warn(`<${TAG}>: ${err}`));
	}

	/**
	 * The readable program name for a course code.
	 *
	 * @param {unknown} code a course hex code
	 * @returns {string} its program name, or the raw code
	 */
	#programLabel(code) {
		if (code === null || code === undefined || code === '') {
			return '';
		}
		return /** @type {Record<string, string>} */ (WASHER_COURSES_TABLE_02)[String(code)] || String(code);
	}

	/**
	 * Shows the icon of a setting as busy for a moment after a write.
	 *
	 * @param {string} action data-action of the icon
	 */
	#markBusy(action) {
		this.#busy = action;
		clearTimeout(this.#busyTimer);
		this.#busyTimer = setTimeout(() => {
			this.#busy = '';
			this.render();
		}, BUSY_MS);
		this.render();
	}
}

defineWebComponent(TAG, WasherCard);

export { WasherCard, toOptions };
