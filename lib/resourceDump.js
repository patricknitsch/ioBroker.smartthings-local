'use strict';

/*
 * Helpers for the optional "resource dump" debug mode.
 *
 * Samsung appliances do not reliably advertise their functional resources in
 * /oic/res, and the writable local commands differ per model. To add support
 * for more functions (e.g. start/power), the raw resources of a real device
 * are needed. The device report (lib/deviceReport.js) GETs every path this
 * module lists; the debug mode writes the same report to the log.
 */

/** Marks a device report; it must not change, the check of the issues looks for it. */
const REPORT_FORMAT = 'smartthings-local-device-report';
const REPORT_VERSION = 1;

/** Where a report is posted (issue form .github/ISSUE_TEMPLATE/device_report.yml). */
const REPORT_ISSUE_URL =
	'https://github.com/patricknitsch/ioBroker.smartthings-local/issues/new?template=device_report.yml';

/** OCF device / platform / discovery meta resources, read first. */
const META_PATHS = ['oic/d', 'oic/p', 'oic/res', 'oic/mnt', 'oic/con'];

/**
 * Candidate functional resource paths commonly seen on Samsung appliances.
 * Probing a path that does not exist simply logs "not available", which is
 * itself useful information, so the list may be broader than any one model.
 */
const CANDIDATE_PATHS = [
	'operational/state/vs/0',
	'washer/vs/0',
	'kidslock/vs/0',
	'power/vs/0',
	'course/vs/0',
	'information/vs/0',
	'mode/vs/0',
	'remote/control/vs/0',
	'detergent/vs/0',
	'softener/vs/0',
	'energy/consumption/vs/0',
	'energy/vs/0',
	'temperature/vs/0',
	'water/vs/0',
	'spin/vs/0',
	'rinse/vs/0',
	'progress/vs/0',
	'door/vs/0',
	'audio/vs/0',
	'payload/vs/0',
	'hass/state/vs/0',
	'hass/command/vs/0',
	// Control and notification resources confirmed on real Samsung laundry
	// boards (see the LocalThings project): machine state, course selection,
	// remote-control (Smart Control) status, the live course list, the
	// "why did it not start" reason, alarms, and the model-setting flags.
	'remotectrl/0',
	'remotectrl/vs/0',
	'wm/editcourse/vs/0',
	'wm/jobbeginingstatus/vs/0',
	'wm/setinfo/vs/0',
	'wm/personalcourse/vs/0',
	'alarms/vs/0',
	'st/washercourse/vs/0',
	'kidslock/0',
	'power/0',
	// Resources seen on at least two appliances of other families (refrigerator,
	// air conditioner, dryer, dishwasher, oven, ...) in the captures of the
	// LocalThings project.
	'accessibility/vs/0',
	'actions/dhw/vs/0',
	'actions/zone1/vs/0',
	'airdresseroption/sanitize/vs/0',
	'airflow/0',
	'airflow/vs/0',
	'airlevelcheck/vs/0',
	'airqualitystandard/vs/0',
	'aisleep/vs/0',
	'anomalyload/vs/0',
	'autodoor/timer/vs/0',
	'autofill/vs/0',
	'automation/waterpurifier/vs/0',
	'availablecontrolsets/vs/0',
	'bespoke/vs/0',
	'bluetooth/hood/status/vs/0',
	'brand/recipe/info/vs/0',
	'buzzersound/vs/0',
	'cabinet/light/enhanced/vs/0',
	'cabinet/light/total/vs/0',
	'coffee/custom/recipe/vs/0',
	'component/station/dustbag/vs/0',
	'component/station/dustbagusage/vs/0',
	'configuration/vs/0',
	'connected/vs/0',
	'connectionconfig/vs/0',
	'cooktop/settings/status/vs/0',
	'cooktop/spec/vs/0',
	'cooktop/status/vs/0',
	'cooktopmonitoring/vs/0',
	'csi/absenceclean/vs/0',
	'csi/energysaving/vs/0',
	'csi/information/vs/0',
	'cycleinterface/vs/0',
	'da/softreset/vs/0',
	'defrost/block/vs/0',
	'defrost/delay/0',
	'defrost/delay/vs/0',
	'defrost/prediction/vs/0',
	'defrost/reservation/vs/0',
	'dginformation/vs/0',
	'diagnosis/vs/0',
	'dishwasher/vs/0',
	'display/vs/0',
	'dnd/autosleep/vs/0',
	'dnd/vs/0',
	'door/cooler/0',
	'door/cvroom/0',
	'door/freezer/0',
	'door/onedoorfreezer/vs/0',
	'doors/vs/0',
	'drlc/0',
	'drlc/vs/0',
	'ehscycle/vs/0',
	'ehsfsv/vs/0',
	'electriccurrent/vs/0',
	'energy/ailevel/vs/0',
	'energy/battery/vs/0',
	'energy/consumption/0',
	'energy/planner/vs/0',
	'favorite/capacity/vs/0',
	'favorite/coffee/vs/0',
	'favorite/hotwater/vs/0',
	'file/information/vs/0',
	'filter/airdustPM1filter/vs/0',
	'filter/airdustfilter/vs/0',
	'filter/hepafilter/vs/0',
	'filter/waterfilter/vs/0',
	'filterstatus/vs/0',
	'hood/fanspeed/vs/0',
	'humidity/0',
	'humidity/vs/0',
	'icemaker/nighttime/vs/0',
	'icemaker/one/vs/0',
	'icemaker/status/0',
	'icemaker/status/vs/0',
	'icemaker/two/vs/0',
	'keepnormalstate/vs/0',
	'lifestyle/survey/vs/0',
	'light/sensor/brightness/vs/0',
	'light/vs/0',
	'lighting/vs/0',
	'logtrigger/vs/0',
	'mds/absenceclean/vs/0',
	'mds/absencemonitoring/vs/0',
	'mds/absencepowersaving/vs/0',
	'mds/absencestate/vs/0',
	'mode/0',
	'mode/convenient/vs/0',
	'mode/dhw/vs/0',
	'notification/context/vs/0',
	'operational/state/0',
	'option/airpurify/vs/0',
	'option/autoclean/vs/0',
	'option/dhwdisplay/vs/0',
	'option/motiondetectwind/stateful/vs/0',
	'option/muteonce/vs/0',
	'option/outgoing/vs/0',
	'otninformation/vs/0',
	'outdoorsharing/vs/0',
	'oven/settings/status/vs/0',
	'oven/spec/vs/0',
	'oven/status/vs/0',
	'oven/vs/0',
	'panel/vs/0',
	'personality/presence/vs/0',
	'power/dhw/vs/0',
	'quickcontrol/info/vs/0',
	'realtimenotiforclient/vs/0',
	'recipe/coffee/deletion/vs/0',
	'recipe/coffee/vs/0',
	'recipe/cook/vs/0',
	'refrigeration/0',
	'refrigeration/vs/0',
	'remotedatacontrol/vs/0',
	'remotedeviceinfo/vs/0',
	'remotetemperature/vs/0',
	'report/vs/0',
	'reserverulesets/vs/0',
	'rm/control/vs/0',
	'rm/framemems/vs/0',
	'runn/vs/0',
	'runningmode/vs/0',
	'sabbath/vs/0',
	'sac/installationinfo/vs/0',
	'selfcheck/vs/0',
	'sensor/state/vs/0',
	'sensordatasinks/vs/0',
	'sensors/vs/0',
	'setting/dustbin/vs/0',
	'setting/vs/0',
	'setting/waterpurifier/vs/0',
	'settings/sound/alert/door/vs/0',
	'settings/sound/mode/vs/0',
	'settings/sound/output/vs/0',
	'settings/sound/tone/vs/0',
	'settings/sound/volume/vs/0',
	'sound/detection/vs/0',
	'st/airdressercourse/vs/0',
	'st/dryercourse/vs/0',
	'status/cleanstation/vs/0',
	'status/lock/vs/0',
	'status/pantry/one/vs/0',
	'status/waterpurifier/vs/0',
	'stepcontrol/vs/0',
	'subdevices/vs/0',
	'temperature/control/vs/0',
	'temperature/current/0',
	'temperature/current/cook/0',
	'temperature/current/cooler/0',
	'temperature/current/freezer/0',
	'temperature/current/prob/0',
	'temperature/definite/cooler/vs/0',
	'temperature/desired/0',
	'temperature/desired/cook/0',
	'temperature/desired/cooler/0',
	'temperature/desired/freezer/0',
	'temperature/desired/prob/0',
	'temperatures/dhw/vs/0',
	'temperatures/indoor/vs/0',
	'temperatures/vs/0',
	'timezone/vs/0',
	'uvled/vs/0',
	'ventilation/setting/vs/0',
	'water/consumption/vs/0',
	'welcome/humidity/vs/0',
	'welcome/temperature/vs/0',
	'wind/direction/vs/0',
	'wind/oscillation/vs/0',
	'wind/strength/vs/0',
	'wirelessinfo/vs/0',
	'wm/displaymode/state/vs/0',
	'wm/submode/vs/0',
	'wm/welcomemsg/vs/0',
];

/**
 * Resources that are never read: credentials, onboarding, the Wi-Fi setup,
 * mailboxes of apps, pictures and file transfers. They are of no use for the
 * adapter and hold private data.
 */
const PRIVATE_PATH =
	/^oic\/sec\/|token|pincode|provisioning|onboarding|accesspoint|userprofile|appdata|thumbnail|imagecapture|webrtc|camera|streaming|video\/|file\/transfer|^location\/|ConfResURI$|^EasySetupResURI$/i;

/** Samsung vendor property prefix on OCF resource representations. */
const PREFIX = 'x.com.samsung.da.';

/**
 * Normalize an OCF path for client.get: drop a leading slash and whitespace.
 *
 * @param {unknown} path - A path or href, possibly with a leading slash.
 * @returns {string} The normalized path, or '' when the input is unusable.
 */
function normalizePath(path) {
	if (typeof path !== 'string') {
		return '';
	}
	return path.trim().replace(/^\/+/, '');
}

/**
 * Whether a resource holds private data and must not be read.
 *
 * @param {string} path - The path, with or without a leading slash.
 * @returns {boolean} True for a private resource.
 */
function isPrivatePath(path) {
	return PRIVATE_PATH.test(normalizePath(path));
}

/**
 * The resources in the answer of a /device/<n> collection. An entry without
 * data yet ({ href } only) is left out, so that it is read on its own.
 *
 * @param {unknown} data - The decoded answer, a list of { href, rep }.
 * @returns {{ href: string, rep: Record<string, any> }[]} The resources, href without a leading slash.
 */
function parseBatch(data) {
	const out = [];
	for (const entry of Array.isArray(data) ? data : []) {
		const href = normalizePath(entry && entry.href);
		const rep = entry && entry.rep;
		if (!href || !rep || typeof rep !== 'object') {
			continue;
		}
		const keys = Object.keys(rep);
		const stub = keys.length === 1 && keys[0] === 'href';
		if (!stub && !(Array.isArray(rep.rt) && rep.rt.includes('oic.wk.col'))) {
			out.push({ href, rep });
		}
	}
	return out;
}

/**
 * The device types of an appliance from its /oic/res, for appliances that do
 * not answer /oic/d: the link to /oic/d carries the same "rt".
 *
 * @param {unknown} res - The representation of /oic/res.
 * @returns {string[] | undefined} The "rt" of the link to /oic/d.
 */
function deviceRtFromRes(res) {
	for (const entry of Array.isArray(res) ? res : []) {
		const links = Array.isArray(entry?.links) ? entry.links : [entry];
		const link = links.find((/** @type {any} */ l) => l?.href === '/oic/d');
		if (Array.isArray(link?.rt)) {
			return link.rt;
		}
	}
	return undefined;
}

/**
 * Build the ordered, de-duplicated list of resource paths to dump: the meta
 * resources, the hrefs discovered in /oic/res, the mapped resources of the
 * recognized device type, and the candidate paths.
 *
 * @param {unknown} resLinks - The links array of /oic/res (if any).
 * @param {import('./deviceTypes/shared').DeviceTypeDef | null} [deviceType] - The recognized device type.
 * @returns {string[]} The paths to GET, without a leading slash.
 */
function collectDumpPaths(resLinks, deviceType) {
	/** @type {string[]} */
	const paths = [];
	const seen = new Set();
	/** @param {unknown} p - Path to add. */
	const add = p => {
		const n = normalizePath(p);
		if (n && !seen.has(n) && !isPrivatePath(n)) {
			seen.add(n);
			paths.push(n);
		}
	};

	for (const p of META_PATHS) {
		add(p);
	}
	if (Array.isArray(resLinks)) {
		for (const link of resLinks) {
			if (!link || typeof link !== 'object') {
				continue;
			}
			// A link may carry an href directly, or be a collection ({di, links: [...]})
			// as /oic/res returns it; descend into the nested links in that case.
			add(/** @type {any} */ (link).href);
			const nested = /** @type {any} */ (link).links;
			if (Array.isArray(nested)) {
				for (const inner of nested) {
					if (inner && typeof inner === 'object') {
						add(/** @type {any} */ (inner).href);
					}
				}
			}
		}
	}
	if (deviceType && Array.isArray(deviceType.resources)) {
		for (const r of deviceType.resources) {
			add(r.path);
		}
	}
	for (const p of CANDIDATE_PATHS) {
		add(p);
	}
	return paths;
}

/**
 * Split a concatenated hex string into two-character pairs. A trailing odd
 * character is dropped, matching how the device encodes these lists.
 *
 * @param {unknown} codes - A hex string such as "1C1D21".
 * @returns {string[]} The two-character pairs, e.g. ['1C', '1D', '21'].
 */
function hexPairs(codes) {
	if (typeof codes !== 'string') {
		return [];
	}
	const out = [];
	for (let i = 0; i + 2 <= codes.length; i += 2) {
		out.push(codes.slice(i, i + 2));
	}
	return out;
}

/**
 * Read a `<prefix>_<value>` token out of an `x.com.samsung.da.options` array
 * and return its value. The device merges such tokens by prefix, so this is
 * how the selected course and every other option is read.
 *
 * @param {unknown} options - The options array of a resource representation.
 * @param {string} prefix - The token prefix, e.g. "Course".
 * @returns {string | null} The value after the first underscore, or null.
 */
function optionValue(options, prefix) {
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
 * Parse the device's live course list into course codes.
 *
 * @param {unknown} raw - The `x.com.samsung.da.editCourseList` value, e.g. "EditCourseList_1C1D21".
 * @returns {string[]} The course hex codes, e.g. ['1C', '1D', '21'].
 */
function parseEditCourseList(raw) {
	if (typeof raw !== 'string') {
		return [];
	}
	const underscore = raw.indexOf('_');
	if (underscore < 0) {
		return [];
	}
	return hexPairs(raw.slice(underscore + 1));
}

/**
 * Decide whether remote control (Smart Control) is enabled, from either the
 * OCF-standard resource (`/remotectrl/0`, boolean `value`) or the Samsung
 * vendor fallback (`/remotectrl/vs/0`, `x.com.samsung.da.remoteControlEnabled`).
 *
 * @param {unknown} generic - The `/remotectrl/0` representation (if any).
 * @param {unknown} vs - The `/remotectrl/vs/0` representation (if any).
 * @returns {boolean | null} True/false when known, null when neither reports it.
 */
function remoteControlOn(generic, vs) {
	if (generic && typeof generic === 'object' && 'value' in /** @type {any} */ (generic)) {
		return Boolean(/** @type {any} */ (generic).value);
	}
	if (vs && typeof vs === 'object') {
		const v = /** @type {any} */ (vs)[`${PREFIX}remoteControlEnabled`];
		if (v !== undefined) {
			return String(v).toLowerCase() === 'true';
		}
	}
	return null;
}

module.exports = {
	REPORT_FORMAT,
	REPORT_VERSION,
	REPORT_ISSUE_URL,
	META_PATHS,
	CANDIDATE_PATHS,
	PREFIX,
	normalizePath,
	isPrivatePath,
	parseBatch,
	deviceRtFromRes,
	collectDumpPaths,
	hexPairs,
	optionValue,
	parseEditCourseList,
	remoteControlOn,
};
