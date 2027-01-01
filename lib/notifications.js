'use strict';

/*
 * Pure detection logic for appliance notifications.
 *
 * The adapter keeps a small snapshot of the notification-relevant fields per
 * device (program progress, child-lock value, whether a fault is active) and,
 * on every resource update, asks this module which notification events the
 * transition from the previous to the current snapshot should raise. Keeping
 * this free of any ioBroker dependency makes it unit-testable.
 *
 * Device connection (offline/online) is not resource-based and is handled
 * directly in the adapter, not here.
 */

const PREFIX = 'x.com.samsung.da.';

/**
 * Whether an alarms representation reports an active fault. The appliance
 * sends an empty object when nothing is wrong and fills the `items` array
 * when a fault is present. Some families also list hints there (e.g. "salt
 * empty" or "door open"); those are no faults.
 *
 * @param {unknown} rep - The `/alarms/vs/0` representation.
 * @param {string[]} [hints] - Alarm codes that are only hints.
 * @returns {boolean} True when at least one alarm item is reported that is not a hint.
 */
function alarmActive(rep, hints = []) {
	if (!rep || typeof rep !== 'object') {
		return false;
	}
	const items = /** @type {any} */ (rep)[`${PREFIX}items`];
	return Array.isArray(items) && items.some(item => !hints.includes(item?.[`${PREFIX}code`]));
}

/**
 * @typedef {object} NotifySnapshot
 * @property {string} [progress] - Last known program progress (e.g. "Wash", "Finish").
 * @property {string} [remainingTime] - Last known remaining time (used as the runtime of a start).
 * @property {string} [kidsLock] - Last known child-lock value.
 * @property {boolean} [alarmActive] - Whether a fault was last reported.
 */

/**
 * @typedef {object} NotifyEvent
 * @property {('programStarted'|'programFinished'|'deviceFault'|'childLock')} category - The notification category.
 * @property {string} [value] - Extra detail for the message (runtime of a start, or the new child-lock value).
 */

/**
 * Program-progress phases that mean a cycle is running (i.e. neither idle nor
 * finished). A transition from idle ("None") into one of these marks a start.
 */
const RUNNING_PHASES = new Set(['Weightsensing', 'Predrain', 'Prewash', 'Wash', 'Rinse', 'Spin', 'Drying']);

/**
 * Decide which notification events a transition raises. A field that is
 * `undefined` in the previous snapshot is treated as "not yet known", so the
 * first time a value is seen it only seeds the snapshot and raises nothing.
 *
 * @param {NotifySnapshot} prev - The previous snapshot.
 * @param {NotifySnapshot} next - The current snapshot.
 * @returns {NotifyEvent[]} The events to raise (possibly empty).
 */
function washerEvents(prev, next) {
	/** @type {NotifyEvent[]} */
	const events = [];

	if (prev.progress === 'None' && next.progress !== undefined && RUNNING_PHASES.has(next.progress)) {
		events.push({ category: 'programStarted', value: next.remainingTime });
	}

	if (prev.progress !== undefined && next.progress === 'Finish' && prev.progress !== 'Finish') {
		events.push({ category: 'programFinished' });
	}

	if (prev.alarmActive !== undefined && next.alarmActive === true && prev.alarmActive === false) {
		events.push({ category: 'deviceFault' });
	}

	if (prev.kidsLock !== undefined && next.kidsLock !== undefined && next.kidsLock !== prev.kidsLock) {
		events.push({ category: 'childLock', value: next.kidsLock });
	}

	return events;
}

module.exports = {
	PREFIX,
	RUNNING_PHASES,
	alarmActive,
	washerEvents,
};
