'use strict';

/*
 * User-facing text of the appliance notifications, kept in one place.
 *
 * Each message is a small builder that takes the device name (and, where
 * relevant, a detail such as the new child-lock value) and returns the text
 * for a language. English and German are provided; any other language falls
 * back to English. The notification system shows one string, so the adapter
 * picks the text for its configured language.
 */

/**
 * @typedef {object} MessageData
 * @property {string} device - The device name shown to the user.
 * @property {string} [value] - Optional detail (e.g. the new child-lock value).
 */

/**
 * The notification categories the adapter raises. `severity` is the
 * js-controller notification severity; `config` is the instance-config flag
 * that enables the category.
 *
 * @type {Record<string, { severity: ('info'|'notify'|'alert'), config: string }>}
 */
const CATEGORIES = {
	programStarted: { severity: 'notify', config: 'notifyProgramStarted' },
	programFinished: { severity: 'notify', config: 'notifyProgramFinished' },
	deviceFault: { severity: 'alert', config: 'notifyDeviceFault' },
	deviceConnection: { severity: 'notify', config: 'notifyDeviceConnection' },
	childLock: { severity: 'notify', config: 'notifyChildLock' },
};

/**
 * Message builders keyed by message id and language. The message id is the
 * notification category, except that the connection category splits into
 * `deviceOnline` and `deviceOffline`.
 *
 * @type {Record<string, Record<string, (d: MessageData) => string>>}
 */
const MESSAGES = {
	programStarted: {
		en: d => (d.value ? `${d.device}: program started (runtime ${d.value}).` : `${d.device}: program started.`),
		de: d =>
			d.value ? `${d.device}: Programm gestartet (Laufzeit ${d.value}).` : `${d.device}: Programm gestartet.`,
	},
	programFinished: {
		en: d => `${d.device}: the program has finished.`,
		de: d => `${d.device}: Das Programm ist fertig.`,
	},
	deviceFault: {
		en: d => `${d.device}: reported an error or fault.`,
		de: d => `${d.device}: meldet einen Fehler oder eine Störung.`,
	},
	deviceOffline: {
		en: d => `${d.device}: is offline.`,
		de: d => `${d.device}: ist offline.`,
	},
	deviceOnline: {
		en: d => `${d.device}: is back online.`,
		de: d => `${d.device}: ist wieder online.`,
	},
	childLock: {
		en: d => `${d.device}: the child lock changed to ${d.value}.`,
		de: d => `${d.device}: Die Kindersicherung wurde auf ${d.value} geändert.`,
	},
};

/**
 * Build the text of a notification message.
 *
 * @param {string} messageId - The message id (see MESSAGES).
 * @param {string} lang - The target language (e.g. "de"); unknown falls back to English.
 * @param {MessageData} data - The values to fill in.
 * @returns {string} The localized message, or an empty string for an unknown id.
 */
function notificationMessage(messageId, lang, data) {
	const byLang = MESSAGES[messageId];
	if (!byLang) {
		return '';
	}
	const build = byLang[lang] || byLang.en;
	return build(data);
}

module.exports = {
	CATEGORIES,
	notificationMessage,
};
