'use strict';

/*
 * Starting an oven: which modes it lets the network start (`modeSpec` of
 * /mode/vs/0), the checks before a start and the write that starts it.
 *
 * Mode, temperature, duration and the start command go out as one write to the
 * collection /device/0; written one by one, ovens accept them but do nothing.
 * Measured by LocalThings on a NV7000BS oven (docs/investigations/oven-cycle-start.md).
 */

const { PREFIX, firstItem } = require('./deviceTypes/shared');
const { remoteControlOn } = require('./resourceDump');

/** Collection the start is written to. */
const START_PATH = 'device/0';

/** Resources read right before a start. */
const CHECK_PATHS = {
	remoteControl: 'remotectrl/vs/0',
	doors: 'doors/vs/0',
	operational: 'operational/state/vs/0',
	mode: 'mode/vs/0',
};

/**
 * English names of the modes (translation keys of admin/i18n), for `common.states`.
 *
 * @type {Record<string, string>}
 */
const MODE_NAMES = {
	Convection: 'Fan heat',
	TopHeatPluseConvection: 'Top heat + fan',
	Conventional: 'Top and bottom heat',
	LargeGrill: 'Large grill',
	SmallGrill: 'Small grill',
	BottomHeatPluseConvection: 'Bottom heat + fan',
	PlateWarm: 'Plate warming',
	KeepWarm: 'Keep warm',
	Bottom: 'Bottom heat',
	EcoConvection: 'Eco fan heat',
	FanGrill: 'Fan grill',
	Defrost: 'Defrost',
};

/**
 * @typedef {object} ModeSpec
 * @property {number} tempMin - Lowest temperature (°C).
 * @property {number} tempMax - Highest temperature (°C).
 * @property {number} tempStep - Step of the temperature (°C).
 * @property {number} tempDefault - Default temperature (°C).
 * @property {number} timeMin - Shortest duration (minutes).
 * @property {number} timeMax - Longest duration (minutes).
 * @property {number} timeDefault - Default duration (minutes).
 */

/**
 * @typedef {object} CookingSettings
 * @property {unknown} mode - The mode.
 * @property {unknown} temperature - The temperature (°C).
 * @property {unknown} duration - The duration (minutes).
 */

/**
 * @param {unknown} text - A time as "HH:MM:SS".
 * @returns {number} Minutes, NaN when it is no time.
 */
function toMinutes(text) {
	const m = /^(\d+):(\d\d):\d\d$/.exec(String(text));
	return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/**
 * The modes the oven lets the network start, with their limits. A mode without
 * complete limits in °C is left out.
 *
 * @param {unknown} rep - The `/mode/vs/0` representation.
 * @returns {Record<string, ModeSpec>} The limits by mode.
 */
function startableModes(rep) {
	const data = /** @type {any} */ (rep) || {};
	const supported = data[`${PREFIX}supportedModes`];
	let list;
	try {
		list = JSON.parse(data[`${PREFIX}modeSpec`]);
	} catch {
		return {};
	}
	/** @type {Record<string, ModeSpec>} */
	const modes = {};
	for (const spec of Array.isArray(list) ? list : []) {
		if (spec?.control !== 'Start&Setting' || !Array.isArray(supported) || !supported.includes(spec.mode)) {
			continue;
		}
		const limits = {
			tempMin: Number(spec.tempMinC),
			tempMax: Number(spec.tempMaxC),
			tempStep: Number(spec.tempIntervalC),
			tempDefault: Number(spec.tempDefaultC),
			timeMin: toMinutes(spec.timeMin),
			timeMax: toMinutes(spec.timeMax),
			timeDefault: toMinutes(spec.timeDefault),
		};
		if (Object.values(limits).every(Number.isFinite) && limits.tempStep > 0) {
			modes[spec.mode] = limits;
		}
	}
	return modes;
}

/**
 * Why the settings cannot be started, for the log and the Device Manager.
 *
 * @param {Record<string, ModeSpec>} modes - The startable modes.
 * @param {CookingSettings} settings - The chosen settings.
 * @returns {{ en: string, de: string } | null} The reason, null when they are fine.
 */
function checkSettings(modes, settings) {
	const name = String(settings.mode);
	const spec = Object.hasOwn(modes, name) ? modes[name] : null;
	if (!spec) {
		return {
			en: `the oven cannot be started remotely in the mode "${name}"`,
			de: `Die Betriebsart „${name}“ lässt sich nicht aus der Ferne starten.`,
		};
	}
	const { temperature, duration } = settings;
	if (
		typeof temperature !== 'number' ||
		!(temperature >= spec.tempMin && temperature <= spec.tempMax) ||
		(temperature - spec.tempMin) % spec.tempStep !== 0
	) {
		return {
			en: `the temperature must be ${spec.tempMin} to ${spec.tempMax} °C in steps of ${spec.tempStep} in the mode ${name}`,
			de: `Die Temperatur muss bei dieser Betriebsart zwischen ${spec.tempMin} und ${spec.tempMax} °C liegen, in Schritten von ${spec.tempStep}.`,
		};
	}
	if (!Number.isInteger(duration) || !(Number(duration) >= spec.timeMin && Number(duration) <= spec.timeMax)) {
		return {
			en: `the duration must be ${spec.timeMin} to ${spec.timeMax} whole minutes`,
			de: `Die Dauer muss zwischen ${spec.timeMin} und ${spec.timeMax} ganzen Minuten liegen.`,
		};
	}
	return null;
}

/**
 * Why the oven must not be started now. Anything it does not report clearly counts as a reason.
 *
 * @param {Record<keyof typeof CHECK_PATHS, any>} reps - Representations just read.
 * @returns {{ en: string, de: string } | null} The reason, null when it is ready.
 */
function checkReady(reps) {
	if (remoteControlOn(reps.remoteControl, reps.remoteControl) !== true) {
		return {
			en: 'switch on remote control at the oven first',
			de: 'Schalte zuerst die Fernsteuerung am Backofen ein.',
		};
	}
	if (firstItem(reps.doors || {})[`${PREFIX}openState`] !== 'Close') {
		return { en: 'the door is not closed', de: 'Die Tür ist nicht geschlossen.' };
	}
	const modes = reps.mode?.[`${PREFIX}modes`];
	if (
		reps.operational?.[`${PREFIX}state`] !== 'Ready' ||
		!Array.isArray(modes) ||
		modes.some(mode => mode !== 'NoOperation')
	) {
		return { en: 'the oven is already in use', de: 'Der Backofen ist bereits in Betrieb.' };
	}
	return null;
}

/**
 * The write that starts the oven.
 *
 * @param {CookingSettings} settings - Checked settings.
 * @returns {Record<string, unknown>[]} The body for START_PATH.
 */
function startBody({ mode, temperature, duration }) {
	const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
	const minutes = Number(duration);
	return [
		{ href: '/devices/0' },
		{ href: '/mode/vs/0', rep: { [`${PREFIX}modes`]: [String(mode)] } },
		{
			href: '/temperatures/vs/0',
			rep: {
				[`${PREFIX}items`]: [
					{ [`${PREFIX}desired`]: String(temperature), [`${PREFIX}id`]: '0', [`${PREFIX}unit`]: 'Celsius' },
				],
			},
		},
		{
			href: '/operational/state/vs/0',
			rep: {
				[`${PREFIX}operationTime`]: `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}:00`,
				[`${PREFIX}state`]: 'Run',
			},
		},
	];
}

module.exports = {
	START_PATH,
	CHECK_PATHS,
	MODE_NAMES,
	toMinutes,
	startableModes,
	checkSettings,
	checkReady,
	startBody,
};
