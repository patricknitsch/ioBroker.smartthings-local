'use strict';

/**
 * Answer to the message `getHealth` of admin (page "System health", common.supportedMessages.health):
 * what only this adapter knows is wrong, as a list of findings.
 *
 * A finding is a condition, not an event: it is in the answer as long as it is true. The answer is built
 * from what the adapter already knows; it sends no request to an appliance. An appliance without connection
 * (`<device>.info.connection`) and `info.connection` = false are not reported here: admin sees them itself.
 *
 * See https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterhealth.md
 */

const COMMAND = 'getHealth';

/** Where an unsupported appliance is reported, so that a resource map can be added. */
const ISSUES_URL = 'https://github.com/patricknitsch/ioBroker.smartthings-local/issues';

/**
 * The findings, in the shape of `ioBroker.HealthFinding` (types of js-controller newer than 8.0.2):
 * `check` (kind, never changed between versions), `severity`, `lens` (area of the score), `subject` (without: the
 * instance), `title` (heading of all findings of a kind), `message`, both in English and German, and `link`.
 *
 * The status is what main.js knows: `noDevices` (no appliance is configured, the adapter does nothing),
 * `certificateFailed` (the client certificate could not be created or read, no appliance can be reached),
 * `unsupported` (names of connected appliances of an unknown type: only their device information is read) and
 * `faults` (names of connected appliances that report an active fault in `/alarms/vs/0`).
 *
 * @param {{ noDevices?: boolean, certificateFailed?: boolean, unsupported?: string[], faults?: string[] } | undefined}
 *   status what the adapter knows
 * @returns {{ check: string, severity: string, lens: string, subject?: string, link?: string,
 *   title: Record<string, string>, message: Record<string, string> }[]} the findings; empty when all is well
 */
function collectHealth(status) {
	const findings = [];
	if (!status) {
		return findings;
	}
	if (status.noDevices) {
		findings.push({
			check: 'noDevices',
			severity: 'error',
			lens: 'config',
			title: { en: 'No appliance configured', de: 'Kein Gerät eingerichtet' },
			message: {
				en: 'No appliance is configured, so the adapter does nothing. Add an appliance (IP address or hostname) in the settings.',
				de: 'Es ist kein Gerät eingerichtet, deshalb tut der Adapter nichts. Bitte ein Gerät (IP-Adresse oder Hostname) in den Einstellungen hinzufügen.',
			},
		});
	}
	if (status.certificateFailed) {
		findings.push({
			check: 'certificateFailed',
			severity: 'error',
			lens: 'running',
			title: { en: 'No client certificate', de: 'Kein Client-Zertifikat' },
			message: {
				en: 'The client certificate could not be created or read (see the log), so no appliance can be reached. Check the instance data directory and restart the instance.',
				de: 'Das Client-Zertifikat konnte nicht erzeugt oder gelesen werden (siehe Log), deshalb ist kein Gerät erreichbar. Bitte das Datenverzeichnis der Instanz prüfen und die Instanz neu starten.',
			},
		});
	}
	for (const name of status.unsupported || []) {
		findings.push({
			check: 'unsupportedDevice',
			severity: 'warning',
			lens: 'devices',
			subject: String(name).slice(0, 200),
			title: { en: 'Appliances of an unknown type', de: 'Geräte eines unbekannten Typs' },
			message: {
				en: `"${name}" is connected, but its type is not known yet: only its device information is read. Please report it with a resource dump (debug setting) so it can be supported.`,
				de: `„${name}“ ist verbunden, aber sein Typ ist noch unbekannt: Nur die Geräteinformationen werden gelesen. Bitte mit einem Ressourcen-Dump (Debug-Einstellung) melden, damit es unterstützt werden kann.`,
			},
			link: ISSUES_URL,
		});
	}
	for (const name of status.faults || []) {
		findings.push({
			check: 'deviceFault',
			severity: 'error',
			lens: 'devices',
			subject: String(name).slice(0, 200),
			title: { en: 'Appliances reporting a fault', de: 'Geräte mit Störung' },
			message: {
				en: `"${name}" reports a fault. Check the appliance and its display; the details are in the alarm states of the device.`,
				de: `„${name}“ meldet eine Störung. Bitte das Gerät und seine Anzeige prüfen; Details stehen in den Alarm-Datenpunkten des Geräts.`,
			},
		});
	}
	return findings;
}

module.exports = { COMMAND, collectHealth };
