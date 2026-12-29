'use strict';

/*
 * Device report: every readable OCF resource of one appliance as one JSON text,
 * without private data, so that the owner can post it in an issue and support
 * for the appliance can be added. Only reads (GET), never writes.
 *
 * .github/workflows/device-report.yml checks the reports posted in issues
 * (scripts/deviceReportBot.js); a change of the structure needs a new
 * REPORT_VERSION.
 */

const { RESPONSE_2_05, codeToString } = require('./ocfTcpClient');
const { REPORT_FORMAT, REPORT_VERSION, collectDumpPaths, isPrivatePath, parseBatch } = require('./resourceDump');
const { redact } = require('./redact');

/** Collections that return all resources of an appliance (or of its second and third part) at once. */
const COLLECTION_PATHS = ['device/0', 'device/1', 'device/2'];

/** Existing resources answer in milliseconds, missing ones sometimes not at all. */
const READ_TIMEOUT_MS = 3000;

/** Longest time for one report. */
const REPORT_BUDGET_MS = 120000;

/**
 * @typedef {object} DeviceReport
 * @property {string} format - Always REPORT_FORMAT.
 * @property {number} version - REPORT_VERSION.
 * @property {string} adapterVersion - Version of the adapter.
 * @property {'tcp' | 'udp'} [protocol] - Protocol of the connection; missing in reports of 0.8.0.
 * @property {string | null} deviceType - Id of the recognized device type, null when unknown.
 * @property {boolean} complete - False when the time was over before all paths were read.
 * @property {Record<string, any>} resources - Representation by path (with leading slash).
 * @property {Record<string, string[]>} unavailable - Paths without data, by reason ("4.04", "timeout", ...).
 */

/**
 * Read all resources of a connected appliance.
 *
 * @param {Pick<InstanceType<typeof import('./ocfTcpClient').OcfTcpClient>, 'get' | 'closed'>} client - The connected client.
 * @param {object} options - Report options.
 * @param {string} options.adapterVersion - Version of the adapter.
 * @param {'tcp' | 'udp'} [options.protocol] - Protocol of the connection.
 * @param {import('./deviceTypes/shared').DeviceTypeDef | null} options.deviceType - The recognized device type.
 * @param {number} [options.budgetMs] - Longest time for the report.
 * @returns {Promise<DeviceReport>} The report without private data.
 */
async function createDeviceReport(client, { adapterVersion, protocol, deviceType, budgetMs = REPORT_BUDGET_MS }) {
	const deadline = Date.now() + budgetMs;
	/** @type {Record<string, any>} */
	const resources = {};
	/** @type {Record<string, string[]>} */
	const unavailable = {};

	/**
	 * @param {string} path - Path to read, without leading slash.
	 * @param {string[]} [queries] - Uri-Query values.
	 * @returns {Promise<unknown>} The representation, undefined when there is none.
	 */
	const read = async (path, queries) => {
		if (client.closed) {
			throw new Error('connection to the appliance lost');
		}
		let reason;
		try {
			const r = await client.get(path, { queries, timeoutMs: READ_TIMEOUT_MS });
			if (r.code === RESPONSE_2_05 && r.data !== null && r.data !== undefined) {
				return r.data;
			}
			reason = r.code === RESPONSE_2_05 ? 'no data' : codeToString(r.code);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			reason = message.startsWith('timeout') ? 'timeout' : 'error';
		}
		(unavailable[reason] = unavailable[reason] || []).push(`/${path}`);
		return undefined;
	};

	const resLinks = await read('oic/res');
	if (resLinks !== undefined) {
		resources['/oic/res'] = resLinks;
	}
	/** @type {unknown[]} */
	const links = Array.isArray(resLinks) ? [...resLinks] : [];
	for (const path of COLLECTION_PATHS) {
		let data = await read(path);
		if (data && !Array.isArray(data)) {
			links.push(data);
			// Some boards answer with links only, unless asked for the batch.
			data = await read(path, ['if=oic.if.b']);
		}
		for (const { href, rep } of parseBatch(data)) {
			if (!isPrivatePath(href)) {
				// The parts of an appliance may use the same paths.
				resources[`/${href}` in resources ? `/${path}/${href}` : `/${href}`] = rep;
			}
		}
	}

	let complete = true;
	for (const path of collectDumpPaths(links, deviceType)) {
		if (`/${path}` in resources || COLLECTION_PATHS.includes(path)) {
			continue;
		}
		if (Date.now() > deadline) {
			complete = false;
			break;
		}
		const data = await read(path);
		if (data !== undefined) {
			resources[`/${path}`] = data;
		}
	}

	return {
		format: REPORT_FORMAT,
		version: REPORT_VERSION,
		adapterVersion,
		protocol,
		deviceType: deviceType ? deviceType.id : null,
		complete,
		...redact({ resources, unavailable }),
	};
}

module.exports = { createDeviceReport };
