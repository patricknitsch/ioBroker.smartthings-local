'use strict';

/*
 * Shared building blocks for the per device-type modules in this folder.
 *
 * Each device module (e.g. ./washer.js) describes one Samsung appliance
 * family: the OCF resource types it answers to, the resources to read and
 * observe, the ioBroker channel each lives under, and metadata for the
 * properties. ./index.js collects the modules into a registry.
 *
 * The property keys are the raw CBOR keys reported by the device
 * (x.com.samsung.da.*). Any property not described in a module is still
 * created as a read-only state (strings as role "text", arrays/objects as
 * role "json").
 */

const PREFIX = 'x.com.samsung.da.';

/**
 * Display names of the object-tree groups. Each resource belongs to one group,
 * which becomes a folder between the device and the resource channel:
 * `<device>.<group>.<channel>.<state>`.
 *
 * @type {Record<string, ioBroker.StringOrTranslated>}
 */
const GROUPS = {
	sensors: { en: 'Sensors', de: 'Sensoren' },
	config: { en: 'Configuration', de: 'Konfiguration' },
	control: { en: 'Control', de: 'Steuerung' },
	diagnostics: { en: 'Diagnostics', de: 'Diagnose' },
};

/**
 * Operating states of an appliance that can be started, by the value it reports,
 * with their English names (translation keys of admin/i18n).
 *
 * @type {Record<string, string>}
 */
const MACHINE_STATES = { Ready: 'Ready', Run: 'Running', Pause: 'Paused' };

/**
 * Buttons below `control.operation` and the operating state each of them sends.
 *
 * @type {Record<string, string>}
 */
const MACHINE_BUTTONS = { start: 'Run', pause: 'Pause', stop: 'Ready' };

/**
 * @typedef {object} PropMeta
 * @property {string} id - ioBroker state id (leaf).
 * @property {string} role - ioBroker state role.
 * @property {('string'|'number'|'boolean'|'mixed')} type - State value type.
 * @property {string} [unit] - Optional unit.
 * @property {number} [min] - Lowest value.
 * @property {number} [max] - Highest value.
 * @property {boolean} [write] - Whether the property is writable (POST).
 * @property {string} [supported] - Key of the companion "supported values" list.
 * @property {string[]} [states] - Static allowed values, when the device sends no "supported" list.
 * @property {Record<string, string>} [stateLabels] - Explicit value->label map for `common.states`.
 * @property {string} [readToken] - Read the value as `<readToken>_<value>` out of an options array.
 * @property {string} [minutes] - Id of an additional number state with the time ("HH:MM:SS") in minutes.
 * @property {Record<string, string>} [buttons] - Buttons below `control.operation` and the value each of them writes.
 * @property {boolean} [list] - The device sends an array of texts; stored as one text, separated by commas.
 * @property {string} [noValue] - Placeholder the device sends when it has no value; stored as null.
 * @property {string} [writeToken] - Write the value wrapped as `["<writeToken>_<value>"]` into the key.
 * @property {boolean | 'model'} [requiresSmartControl] - Whether writing it needs Smart Control on; 'model': only on models that take no settings without it.
 * @property {Record<string, Partial<PropMeta>>} [models] - What differs on single models, by the name modelName() returns.
 */

/**
 * A boolean on/off switch that rides in a resource's `x.com.samsung.da.options`
 * array next to other tokens (e.g. the program). It reads `<token>_On` / `<token>_Off`
 * and writes a single `["<token>_On"]` / `["<token>_Off"]` entry back into the
 * options key. These are the washer "special functions" (bubble soak, pre-wash,
 * intensive); the appliance only reports the token on models that support it.
 *
 * @typedef {object} OptionSwitchDef
 * @property {string} id - ioBroker state id (leaf).
 * @property {string} token - Options token prefix, read as `<token>_On|Off`, written the same way.
 * @property {string} role - ioBroker state role (e.g. "switch").
 * @property {boolean} [requiresSmartControl] - Whether writing it needs Smart Control on.
 * @property {boolean} [readOnly] - Only show the option, do not offer it for writing.
 */

/**
 * A read-only sensor derived from one or more tokens of a resource's
 * `x.com.samsung.da.options` array (e.g. the drum-clean maintenance counters).
 * The state is only created when the appliance actually reports the tokens the
 * derivation needs, so unsupported models get no empty state.
 *
 * @typedef {object} OptionSensorDef
 * @property {string} id - ioBroker state id (leaf).
 * @property {('drumCleanRemaining'|'drumCleanLastCleaned')} derive - How to compute the value from the options array.
 * @property {string} role - ioBroker state role.
 * @property {('number'|'string')} type - State value type.
 * @property {string} [unit] - Optional unit.
 * @property {keyof typeof GROUPS} [group] - Group to place the state in (defaults to the resource group).
 * @property {string} [channel] - Channel to place the state in (defaults to the resource channel).
 */

/**
 * @typedef {object} ResourceDef
 * @property {string} path - OCF resource path (e.g. "operational/state/vs/0").
 * @property {string} channel - ioBroker channel id for this resource.
 * @property {keyof typeof GROUPS} group - Object-tree group this resource lives in.
 * @property {Record<string, PropMeta>} [props] - Known property metadata.
 * @property {boolean} [onlyKnownProps] - Create states only for keys listed in `props`.
 * @property {boolean} [firstItem] - The properties are in the first entry of the `items` list, not in the resource itself.
 * @property {OptionSwitchDef[]} [optionSwitches] - Boolean switches read from this resource's options array.
 * @property {OptionSensorDef[]} [optionSensors] - Read-only sensors derived from this resource's options array.
 * @property {boolean} [cooking] - The resource lists the modes an oven can be started in (see ../ovenCooking.js).
 * @property {boolean} [poll] - Re-read this resource periodically; for resources the appliance does not push OBSERVE updates for (e.g. remote control).
 */

/**
 * @typedef {object} DeviceTypeDef
 * @property {string} id - Internal id.
 * @property {string} name - Human readable name.
 * @property {string[]} rt - OCF device resource types (/oic/d "rt") this module answers to.
 * @property {ResourceDef[]} resources - Resources to read and observe.
 * @property {string} [settingsPath] - OCF path with model-setting flags, read once (not observed).
 * @property {string[]} [hintAlarms] - Codes of the alarms list that are hints, not faults (e.g. "salt empty").
 */

/** OCF resource path whose writes require Smart Control (remote control). */
const OPERATIONAL_PATH = 'operational/state/vs/0';

/**
 * Top-level channel segments directly under a device that are leftovers of the
 * old flat object tree. Resources used to live directly under the device (e.g.
 * `<device>.washer`); they now sit under a group folder. Anything directly below
 * the device that is neither the `info` channel nor a known group folder is such
 * a leftover.
 *
 * @param {string} base - Full device id (e.g. "smartthings-local.0.washer").
 * @param {string[]} ids - Full object ids under the device.
 * @returns {string[]} The leftover segments to remove (deduplicated).
 */
function legacyChannelSegments(base, ids) {
	const keep = new Set(['info', ...Object.keys(GROUPS)]);
	/** @type {Set<string>} */
	const legacy = new Set();
	for (const id of ids) {
		if (!id.startsWith(`${base}.`)) {
			continue;
		}
		const segment = id.slice(base.length + 1).split('.')[0];
		if (segment && !keep.has(segment)) {
			legacy.add(segment);
		}
	}
	return [...legacy];
}

/**
 * Read a `<prefix>_<value>` token out of an options array and return its value.
 *
 * @param {unknown} options - The options array of a resource representation.
 * @param {string} prefix - The token prefix, e.g. "Course".
 * @returns {string | null} The value after the first underscore, or null.
 */
function optionTokenValue(options, prefix) {
	if (!Array.isArray(options)) {
		return null;
	}
	for (const o of options) {
		if (typeof o === 'string' && o.startsWith(`${prefix}_`)) {
			return o.slice(prefix.length + 1);
		}
	}
	return null;
}

/**
 * Read an on/off option token out of an options array as a boolean.
 *
 * @param {unknown} options - The options array of a resource representation.
 * @param {string} token - The token prefix, e.g. "BubbleSoak".
 * @returns {boolean | null} True for `<token>_On`, false for any other value, null when absent.
 */
function optionSwitchValue(options, token) {
	const value = optionTokenValue(options, token);
	return value === null ? null : value === 'On';
}

/**
 * "Drum Clean+" maintenance: cycles remaining until a drum clean is recommended.
 * Both tokens ride in the same options array as the selected program:
 * `DrumCleanProposal_<N>` is the recommended interval, `WashingTimes_<N>` the
 * count since the last clean; the difference (clamped at 0) is the figure the
 * Samsung app shows. Returns null when either token is absent or not numeric.
 *
 * @param {unknown} options - The resource's `x.com.samsung.da.options` array.
 * @returns {number | null} Cycles remaining, or null when unavailable.
 */
function drumCleanCyclesRemaining(options) {
	const proposal = optionTokenValue(options, 'DrumCleanProposal');
	const washed = optionTokenValue(options, 'WashingTimes');
	if (proposal === null || washed === null) {
		return null;
	}
	const p = Number.parseInt(proposal, 10);
	const w = Number.parseInt(washed, 10);
	if (!Number.isFinite(p) || !Number.isFinite(w)) {
		return null;
	}
	return Math.max(p - w, 0);
}

/**
 * "Drum Clean+" maintenance: ISO timestamp of the last drum clean. The
 * `DrumCleanLog_` token carries one bare ISO datetime (washers) or a
 * `|`-joined history (other families); the last element is the newest entry.
 * Returns null when the token is absent or unparseable.
 *
 * @param {unknown} options - The resource's `x.com.samsung.da.options` array.
 * @returns {string | null} The last-cleaned ISO datetime, or null when unavailable.
 */
function drumCleanLastCleaned(options) {
	const raw = optionTokenValue(options, 'DrumCleanLog');
	if (!raw) {
		return null;
	}
	const last = raw.split('|').pop();
	if (!last || Number.isNaN(Date.parse(last))) {
		return null;
	}
	return last;
}

/**
 * Compute an option-sensor value from a resource's options array.
 *
 * @param {unknown} options - The resource's `x.com.samsung.da.options` array.
 * @param {OptionSensorDef['derive']} derive - Which derivation to apply.
 * @returns {number | string | null} The derived value, or null when unavailable.
 */
function optionSensorValue(options, derive) {
	if (derive === 'drumCleanRemaining') {
		return drumCleanCyclesRemaining(options);
	}
	if (derive === 'drumCleanLastCleaned') {
		return drumCleanLastCleaned(options);
	}
	return null;
}

/**
 * The first entry of the `items` list of a resource (e.g. temperatures, doors).
 *
 * @param {Record<string, any>} data - The resource representation.
 * @returns {Record<string, any>} The entry, empty when there is none.
 */
function firstItem(data) {
	const items = data[`${PREFIX}items`];
	const item = Array.isArray(items) ? items[0] : null;
	return item && typeof item === 'object' ? item : {};
}

/**
 * The value to store in a state for a raw device value, applying a `readToken`
 * (extract a token from an options array) when the property defines one. The
 * placeholder for "no value" (`noValue`) becomes null, a `list` one text and
 * the text "true"/"false" of a boolean property a boolean.
 *
 * @param {PropMeta | undefined} meta - Property metadata.
 * @param {unknown} rawValue - The raw value reported by the device.
 * @returns {unknown} The value to store (null when the token is absent or the device has no value).
 */
function readPropValue(meta, rawValue) {
	if (meta && meta.readToken) {
		return optionTokenValue(rawValue, meta.readToken);
	}
	if (meta && meta.noValue !== undefined && String(rawValue) === meta.noValue) {
		return null;
	}
	if (meta && meta.list && Array.isArray(rawValue)) {
		return rawValue.join(', ');
	}
	if (meta && meta.type === 'boolean' && typeof rawValue === 'string') {
		return rawValue.toLowerCase() === 'true';
	}
	return rawValue;
}

/**
 * Build the CBOR body to POST for a write. A property with a `writeToken`
 * wraps the value as a single `"<token>_<value>"` entry in an array (how the
 * device takes an options write); otherwise the value is sent as a string.
 *
 * @param {string} key - The device property key (e.g. "x.com.samsung.da.state").
 * @param {unknown} value - The value to write.
 * @param {string} [writeToken] - Options-token prefix, when the value is an options write.
 * @returns {Record<string, unknown>} The object to encode as CBOR and POST.
 */
function buildWriteBody(key, value, writeToken) {
	if (writeToken) {
		// A boolean rides as the On/Off option token (e.g. a special function);
		// any other value (e.g. a program code) is written as-is.
		const token = typeof value === 'boolean' ? (value ? 'On' : 'Off') : String(value);
		return { [key]: [`${writeToken}_${token}`] };
	}
	if (typeof value === 'boolean') {
		// OCF boolean field (e.g. remote control); keep it a boolean, not a string.
		return { [key]: value };
	}
	return { [key]: String(value) };
}

/**
 * The model name in the description of `/information/vs/0`, e.g. "DW8700B" in
 * "DA_DW_TP1_21_COMMON_DW8700B/DD92-0008041_0002".
 *
 * @param {unknown} rep - The `/information/vs/0` representation.
 * @returns {string} The name, empty when there is none.
 */
function modelName(rep) {
	const description = /** @type {any} */ (rep)?.[`${PREFIX}description`];
	return /_([A-Z0-9]+)\/DD\d/.exec(String(description))?.[1] || '';
}

/**
 * The metadata of a property on one model.
 *
 * @param {PropMeta | undefined} meta - Property metadata.
 * @param {string | undefined} model - The model name.
 * @returns {PropMeta | undefined} The metadata, with what differs on this model.
 */
function metaForModel(meta, model) {
	const own = meta && model ? meta.models?.[model] : undefined;
	return meta && own ? { ...meta, ...own } : meta;
}

/**
 * Whether the model takes changed settings only while Smart Control is on.
 *
 * @param {unknown} rep - The `/wm/setinfo/vs/0` representation.
 * @returns {boolean} True only when the model reports it.
 */
function settingsNeedSmartControl(rep) {
	const flag = /** @type {any} */ (rep)?.[`${PREFIX}isModelSettingWithoutSC`];
	return String(flag).toLowerCase() === 'false';
}

module.exports = {
	PREFIX,
	GROUPS,
	MACHINE_STATES,
	MACHINE_BUTTONS,
	OPERATIONAL_PATH,
	legacyChannelSegments,
	optionTokenValue,
	optionSwitchValue,
	optionSensorValue,
	drumCleanCyclesRemaining,
	drumCleanLastCleaned,
	firstItem,
	readPropValue,
	buildWriteBody,
	modelName,
	metaForModel,
	settingsNeedSmartControl,
};
