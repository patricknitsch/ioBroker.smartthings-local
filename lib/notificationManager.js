'use strict';

// ============================================================================
// Notification dispatcher for the configured messaging providers (Telegram,
// Pushover, WhatsApp, Email, Signal, Matrix, Synology Chat).
//
// This is the "pick your own provider" path next to the ioBroker notification
// system: the adapter sends the message text directly to a chosen messaging
// adapter instance via adapter.sendToAsync / setForeignStateAsync.
//
// Instance resolution per provider:
//   1. If the user selected a specific instance in the admin UI, use it.
//   2. Otherwise auto-detect the first alive instance of that adapter.
// This is especially useful when several instances of a messaging adapter run.
// ============================================================================

/** Prefix prepended to every dispatched message. */
const LABEL = 'SmartThings Local';

/**
 * The instance id (e.g. "telegram.0") of the first alive instance of the given
 * adapter, or null when none runs.
 *
 * @param {any} adapter - The ioBroker adapter instance.
 * @param {string} adapterName - The messaging adapter name, e.g. "telegram".
 * @returns {Promise<string|null>} Instance id when found; otherwise null.
 */
async function getAliveInstanceId(adapter, adapterName) {
	try {
		const states = await adapter.getForeignStatesAsync(`system.adapter.${adapterName}.*.alive`);
		const aliveKey = Object.keys(states)
			.filter(k => states[k] && states[k].val === true)
			.sort((a, b) => {
				const aMatch = a.match(/\.(\d+)\.alive$/);
				const bMatch = b.match(/\.(\d+)\.alive$/);
				const aNum = aMatch ? Number(aMatch[1]) : Number.MAX_SAFE_INTEGER;
				const bNum = bMatch ? Number(bMatch[1]) : Number.MAX_SAFE_INTEGER;
				if (aNum !== bNum) {
					return aNum - bNum;
				}
				return a.localeCompare(b);
			})[0];
		if (!aliveKey) {
			return null;
		}
		return aliveKey.replace(/^system\.adapter\./, '').replace(/\.alive$/, '');
	} catch (e) {
		adapter.log.debug(`getAliveInstanceId(${adapterName}) error: ${(e && e.message) || e}`);
		return null;
	}
}

/**
 * Resolve the instance id to use for a provider: the one configured in the
 * admin UI, or the first alive instance when none is configured.
 *
 * @param {any} adapter - The ioBroker adapter instance.
 * @param {string} adapterName - The messaging adapter name, e.g. "telegram".
 * @param {unknown} configuredId - The configured instance id (e.g. "telegram.0" or "").
 * @returns {Promise<string|null>} The instance id, or null when none is available.
 */
async function resolveInstance(adapter, adapterName, configuredId) {
	if (configuredId && typeof configuredId === 'string' && configuredId.trim() !== '') {
		return configuredId.trim();
	}
	return getAliveInstanceId(adapter, adapterName);
}

/**
 * Send a text notification to every enabled provider. Does nothing when the
 * master switch `notifyEnabled` is off. Each provider is independent; a failure
 * of one is logged and does not stop the others.
 *
 * @param {any} adapter - The ioBroker adapter instance.
 * @param {string} text - The message text to send.
 */
async function sendNotification(adapter, text) {
	const cfg = adapter.config;
	if (!cfg || !cfg.notifyEnabled) {
		return;
	}
	const notificationText = `${LABEL}:\n ${text}`;

	// ── Telegram ────────────────────────────────────────────────────────────
	if (cfg.notifyUseTelegram) {
		try {
			const instanceId = await resolveInstance(adapter, 'telegram', cfg.notifyInstanceTelegram);
			if (instanceId) {
				/** @type {Record<string, unknown>} */
				const payload = { text: notificationText };
				if (cfg.notifyUserTelegram) {
					payload.user = cfg.notifyUserTelegram;
				}
				await adapter.sendToAsync(instanceId, 'send', payload);
				adapter.log.debug(`Notification sent via Telegram (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no telegram instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Telegram error: ${(e && e.message) || e}`);
		}
	}

	// ── Pushover ──────────────────────────────────────────────────────────────
	if (cfg.notifyUsePushover) {
		try {
			const instanceId = await resolveInstance(adapter, 'pushover', cfg.notifyInstancePushover);
			if (instanceId) {
				/** @type {Record<string, unknown>} */
				const payload = {
					message: notificationText,
					title: cfg.notifyTitlePushover || LABEL,
				};
				if (cfg.notifyDevicePushover) {
					payload.device = cfg.notifyDevicePushover;
				}
				await adapter.sendToAsync(instanceId, 'send', payload);
				adapter.log.debug(`Notification sent via Pushover (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no pushover instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Pushover error: ${(e && e.message) || e}`);
		}
	}

	// ── WhatsApp (whatsapp-cmb) ───────────────────────────────────────────────
	if (cfg.notifyUseWhatsapp) {
		try {
			const instanceId = await resolveInstance(adapter, 'whatsapp-cmb', cfg.notifyInstanceWhatsapp);
			if (instanceId) {
				/** @type {Record<string, unknown>} */
				const payload = { text: notificationText };
				if (cfg.notifyPhoneWhatsapp) {
					payload.phone = cfg.notifyPhoneWhatsapp;
				}
				await adapter.sendToAsync(instanceId, 'send', payload);
				adapter.log.debug(`Notification sent via WhatsApp (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no whatsapp-cmb instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification WhatsApp error: ${(e && e.message) || e}`);
		}
	}

	// ── Email ─────────────────────────────────────────────────────────────────
	if (cfg.notifyUseEmail) {
		try {
			const instanceId = await resolveInstance(adapter, 'email', cfg.notifyInstanceEmail);
			if (instanceId) {
				/** @type {Record<string, unknown>} */
				const payload = {
					text: notificationText,
					subject: cfg.notifyEmailSubject || LABEL,
				};
				if (cfg.notifyEmailTo) {
					payload.sendTo = cfg.notifyEmailTo;
				}
				await adapter.sendToAsync(instanceId, 'send', payload);
				adapter.log.debug(`Notification sent via Email (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no email instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Email error: ${(e && e.message) || e}`);
		}
	}

	// ── Signal (signal-cmb) ───────────────────────────────────────────────────
	if (cfg.notifyUseSignal) {
		try {
			const instanceId = await resolveInstance(adapter, 'signal-cmb', cfg.notifyInstanceSignal);
			if (instanceId) {
				/** @type {Record<string, unknown>} */
				const payload = { text: notificationText };
				if (cfg.notifyPhoneSignal) {
					payload.phone = cfg.notifyPhoneSignal;
				}
				await adapter.sendToAsync(instanceId, 'send', payload);
				adapter.log.debug(`Notification sent via Signal (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no signal-cmb instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Signal error: ${(e && e.message) || e}`);
		}
	}

	// ── Matrix (matrix-org) ───────────────────────────────────────────────────
	if (cfg.notifyUseMatrix) {
		try {
			const instanceId = await resolveInstance(adapter, 'matrix-org', cfg.notifyInstanceMatrix);
			if (instanceId) {
				await adapter.sendToAsync(instanceId, 'send', { text: notificationText });
				adapter.log.debug(`Notification sent via Matrix (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no matrix-org instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Matrix error: ${(e && e.message) || e}`);
		}
	}

	// ── Synology Chat (synochat) ──────────────────────────────────────────────
	if (cfg.notifyUseSynoChat) {
		try {
			const instanceId = await resolveInstance(adapter, 'synochat', cfg.notifyInstanceSynoChat);
			if (instanceId) {
				const channel = cfg.notifyChannelSynoChat;
				if (channel) {
					await adapter.setForeignStateAsync(`${instanceId}.${channel}.message`, notificationText);
				} else {
					await adapter.setForeignStateAsync(`${instanceId}.#.message`, notificationText);
				}
				adapter.log.debug(`Notification sent via Synology Chat (${instanceId})`);
			} else {
				adapter.log.warn('sendNotification: no synochat instance found/configured.');
			}
		} catch (e) {
			adapter.log.warn(`sendNotification Synology Chat error: ${(e && e.message) || e}`);
		}
	}
}

module.exports = { sendNotification, resolveInstance, getAliveInstanceId, LABEL };
