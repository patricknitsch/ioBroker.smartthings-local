'use strict';

/*
 * Checks the device reports posted in issues (.github/workflows/device-report.yml).
 *
 * Runs in GitHub Actions without installed npm packages. The text of an issue is
 * untrusted: it is only parsed as JSON, never executed, and a value is written
 * into the answer only after inlineCode() cleaned it.
 */

const { readFile } = require('node:fs/promises');
const { fromDeviceRt } = require('../lib/deviceTypes');
const { REPORT_FORMAT, REPORT_VERSION, deviceRtFromRes, isPrivatePath } = require('../lib/resourceDump');
const { redact } = require('../lib/redact');

/** Marks the comment of the bot, so that it is updated and not repeated. */
const MARKER = '<!-- device-report-bot -->';

const LABEL_DEVICE = 'device-support';
const LABEL_OK = 'report: complete';
const LABEL_MISSING = 'report: missing';
const LABEL_PRIVATE = 'report: private data';
const LABEL_NO_CONNECTION = 'no connection';

/** Labels the bot sets and removes itself; all others stay untouched. */
const STATUS_LABELS = [LABEL_OK, LABEL_MISSING, LABEL_PRIVATE, LABEL_NO_CONNECTION];
const TYPE_LABEL_PREFIX = 'type: ';

/** Attachments of an issue; nothing else is downloaded. */
const ATTACHMENT = /https:\/\/github\.com\/user-attachments\/files\/\d+\/[\w.%-]+\.(?:json|txt|log)\b/g;
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

/** A real appliance has more functional resources than this. */
const MIN_RESOURCES = 3;

/**
 * Appliance families by the OCF device type in /oic/d. Source: the device
 * types of the LocalThings project (MIT).
 *
 * @type {Record<string, string>}
 */
const FAMILY_BY_RT = {
	'oic.d.airconditioner': 'air conditioner',
	'oic.d.airpurifier': 'air purifier',
	'oic.d.cooktop': 'cooktop',
	'oic.d.dishwasher': 'dishwasher',
	'oic.d.dryer': 'dryer',
	'oic.d.krefrigerator': 'refrigerator',
	'oic.d.microwave': 'microwave',
	'oic.d.networkaudio': 'soundbar',
	'oic.d.oven': 'oven',
	'oic.d.range': 'range',
	'oic.d.refrigerator': 'refrigerator',
	'oic.d.robotcleaner': 'robot vacuum',
	'oic.d.tv': 'tv',
	'oic.d.washer': 'washer',
	'x.com.st.d.airqualitysensor': 'air monitor',
	'x.com.st.d.dehumidifier': 'dehumidifier',
	'x.com.st.d.hood': 'range hood',
	'x.com.st.d.microfiberfilter': 'microfiber filter',
	'x.com.st.d.monitor': 'monitor',
	'x.com.st.d.steamcloset': 'air dresser',
	'x.com.st.d.stickcleaner': 'vacuum station',
	'x.com.st.d.winecellar': 'refrigerator',
};

/**
 * @typedef {object} Analysis
 * @property {string | null} family - The appliance family, null when unknown.
 * @property {boolean} supported - Whether the adapter has a module for it.
 * @property {string[]} deviceTypes - The rt values of /oic/d.
 * @property {string} model - The model.
 * @property {string} adapterVersion - Version of the adapter that made the report.
 * @property {string} protocol - Protocol of the connection, empty when the report does not name it.
 * @property {string[]} paths - The functional resources.
 * @property {string[]} empty - Functional resources without content.
 * @property {string[]} unmapped - Functional resources with content the adapter does not use yet.
 * @property {boolean} complete - Whether all paths were read.
 * @property {boolean} privateData - Whether private data is left in the report.
 */

/**
 * Clean an untrusted value for the answer: no Markdown, no mentions, one line.
 *
 * @param {unknown} value - The value.
 * @returns {string} The value as inline code.
 */
function inlineCode(value) {
	const text = String(value ?? '')
		.replace(/[^\x20-\x7e]|[`<>|]/g, ' ')
		.trim()
		.slice(0, 100);
	return text ? `\`${text}\`` : '-';
}

/**
 * The end of the JSON object that starts at a position.
 *
 * @param {string} text - The text.
 * @param {number} start - Position of the opening brace.
 * @returns {number} Position after the closing brace, -1 when it is cut off.
 */
function objectEnd(text, start) {
	let depth = 0;
	let inString = false;
	for (let i = start; i < text.length; i++) {
		const c = text[i];
		if (inString) {
			if (c === '\\') {
				i++;
			} else if (c === '"') {
				inString = false;
			}
		} else if (c === '"') {
			inString = true;
		} else if (c === '{') {
			depth++;
		} else if (c === '}' && --depth === 0) {
			return i + 1;
		}
	}
	return -1;
}

/**
 * Find a device report in a text; it may stand alone, in a code block or
 * between other text.
 *
 * @param {unknown} text - Text of an issue, a comment or an attachment.
 * @returns {{ report?: any, damaged?: boolean }} The report, or damaged when there is one that cannot be read.
 */
function findReport(text) {
	const source = String(text ?? '');
	const match = new RegExp(`\\{\\s*"format"\\s*:\\s*"${REPORT_FORMAT}"`).exec(source);
	if (!match) {
		return {};
	}
	const end = objectEnd(source, match.index);
	try {
		const report = JSON.parse(source.slice(match.index, end < 0 ? undefined : end));
		const isObject = (/** @type {unknown} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);
		return report.version === REPORT_VERSION && isObject(report.resources) ? { report } : { damaged: true };
	} catch {
		return { damaged: true };
	}
}

/** Names of the protocols a report can hold. */
const PROTOCOLS = new Map([
	['tcp', 'TCP/TLS'],
	['udp', 'UDP/DTLS'],
]);

/**
 * Whether a representation has no content.
 *
 * @param {unknown} rep - The representation.
 * @returns {boolean} True for null, {} and [].
 */
function isEmpty(rep) {
	return rep === null || (typeof rep === 'object' && !Object.keys(rep).length);
}

/**
 * Evaluate a report.
 *
 * @param {any} report - A report found by findReport().
 * @returns {Analysis} What the report says.
 */
function analyzeReport(report) {
	const { resources } = report;
	const rt = resources['/oic/d']?.rt || deviceRtFromRes(resources['/oic/res']);
	const deviceTypes = Array.isArray(rt) ? rt.filter(t => typeof t === 'string') : [];
	const known = deviceTypes.find(t => Object.hasOwn(FAMILY_BY_RT, t));
	const definition = fromDeviceRt(deviceTypes.filter(t => Object.hasOwn(FAMILY_BY_RT, t)));
	const mapped = new Set((definition ? definition.resources : []).map(r => `/${r.path}`));
	const paths = Object.keys(resources)
		.filter(p => !p.startsWith('/oic/'))
		.sort();
	const empty = paths.filter(p => isEmpty(resources[p]));
	const modelNum = resources['/information/vs/0']?.['x.com.samsung.da.modelNum'];
	return {
		family: known ? FAMILY_BY_RT[known] : null,
		supported: !!definition,
		deviceTypes,
		model: String(resources['/oic/p']?.mnmo || String(modelNum || '').split('|')[0]),
		adapterVersion: String(report.adapterVersion || ''),
		protocol: PROTOCOLS.get(report.protocol) || '',
		paths,
		empty,
		unmapped: paths.filter(p => !mapped.has(p) && !empty.includes(p)),
		complete: report.complete === true,
		privateData:
			JSON.stringify(redact(resources)) !== JSON.stringify(resources) ||
			Object.keys(resources).some(isPrivatePath),
	};
}

/**
 * The answer and the labels for an issue.
 *
 * @param {{ report?: any, damaged?: boolean }} found - Result of the search for a report.
 * @param {boolean} noConnection - Whether the author says that the adapter does not connect.
 * @returns {{ labels: string[], comment: string }} Labels to set and text of the comment.
 */
function buildAnswer(found, noConnection) {
	const lines = [MARKER, '### Device report check', ''];
	const labels = [LABEL_DEVICE];
	if (!found.report) {
		if (noConnection && !found.damaged) {
			labels.push(LABEL_NO_CONNECTION);
			lines.push(
				'Thank you! The adapter does not connect to this appliance, so a device report is not possible yet. Please check:',
				'',
				'- The appliance is switched on, connected to Wi-Fi and has the IP address set in the adapter.',
				'- The protocol is set to `Automatic`, so that the adapter tries both TCP/TLS and UDP/DTLS.',
				'- The port. The default is `49154`, some appliances use another one.',
				'',
				'Appliances that offer only the older interface on port 8888, or that require a pre-shared key, are not supported yet. Please add the exact model and the lines of the adapter log about the connection.',
			);
		} else {
			labels.push(LABEL_MISSING);
			lines.push(
				found.damaged
					? 'There is a device report in this issue, but it is cut off or was changed, so it cannot be read.'
					: 'Thank you! The device report is still missing in this issue.',
				'',
				'1. Open the **Device Manager** of the adapter in ioBroker and wait until the appliance is connected.',
				'2. Click **Create device report** on the card of the appliance, then **Copy**.',
				'3. Paste the whole text into a comment here, or attach it as a `.json` or `.txt` file.',
				'',
				'It is checked again automatically.',
			);
		}
		return { labels, comment: lines.join('\n') };
	}

	const a = analyzeReport(found.report);
	const enough = a.paths.length >= MIN_RESOURCES;
	labels.push(enough ? LABEL_OK : LABEL_MISSING);
	if (a.family) {
		labels.push(`${TYPE_LABEL_PREFIX}${a.family}`);
	}
	if (a.privateData) {
		labels.push(LABEL_PRIVATE);
		lines.push(
			'> [!WARNING]',
			'> The report still seems to contain private data (e.g. a serial number, a MAC address or an e-mail address). Please check it, remove the data and also delete the old version in the edit history of the issue or comment.',
			'',
		);
	}
	lines.push(
		enough
			? 'Thank you! The report is readable and contains the data of the appliance.'
			: 'The report is readable, but it contains almost no data. Please switch the appliance on, wait until it is connected and create the report again.',
		'',
		'| | |',
		'| --- | --- |',
		`| Appliance | ${a.family || 'unknown'} |`,
		`| Device type (\`/oic/d\`) | ${a.deviceTypes.slice(0, 5).map(inlineCode).join(', ') || '-'} |`,
		`| Model | ${inlineCode(a.model)} |`,
		`| Adapter version | ${inlineCode(a.adapterVersion)} |`,
		`| Connection | ${a.protocol || 'not named in the report'} |`,
		`| Supported by the adapter | ${a.supported ? 'yes' : 'not yet'} |`,
		`| Resources | ${a.paths.length}, of these ${a.unmapped.length} with data that is not used yet and ${a.empty.length} empty |`,
		`| All paths read | ${a.complete ? 'yes' : 'no, the time was over before the end'} |`,
	);
	if (a.unmapped.length) {
		lines.push(
			'',
			'<details><summary>Resources the adapter does not use yet</summary>',
			'',
			...a.unmapped.slice(0, 300).map(p => `- ${inlineCode(p)}`),
			'',
			'</details>',
		);
	}
	return { labels, comment: lines.join('\n') };
}

/**
 * Whether an issue was opened with the device form.
 *
 * @param {any} issue - The issue.
 * @returns {boolean} True for a device issue.
 */
function isDeviceIssue(issue) {
	return (
		!issue.pull_request &&
		((issue.labels || []).some((/** @type {any} */ l) => l.name === LABEL_DEVICE) ||
			/^### Device report\s*$/m.test(String(issue.body || '')))
	);
}

/**
 * Whether the author chose "No" for the connection in the form.
 *
 * @param {unknown} body - Text of the issue.
 * @returns {boolean} True when the adapter does not connect.
 */
function saysNoConnection(body) {
	return /^### Does the adapter connect to the appliance\?\s+No\b/m.test(String(body || ''));
}

/**
 * Download an attachment, up to the size limit.
 *
 * @param {string} url - An address that matches ATTACHMENT.
 * @param {typeof fetch} fetchFn - The fetch function.
 * @returns {Promise<string>} The text, empty when it cannot be read.
 */
async function readAttachment(url, fetchFn) {
	try {
		const response = await fetchFn(url, { signal: AbortSignal.timeout(30000) });
		if (!response.ok || !response.body) {
			return '';
		}
		const chunks = [];
		let size = 0;
		for await (const chunk of response.body) {
			size += chunk.length;
			if (size > MAX_ATTACHMENT_BYTES) {
				return '';
			}
			chunks.push(chunk);
		}
		return Buffer.concat(chunks).toString('utf8');
	} catch {
		return '';
	}
}

/**
 * Check the issue of an event: answer with one comment and set the labels.
 *
 * @param {object} options - Options.
 * @param {any} options.event - The event of GitHub (issues or issue_comment).
 * @param {string} options.repo - "owner/name".
 * @param {string} options.token - Token of the workflow.
 * @param {typeof fetch} [options.fetchFn] - The fetch function.
 * @returns {Promise<boolean>} False when the event is not about a device issue.
 */
async function run({ event, repo, token, fetchFn = fetch }) {
	/**
	 * @param {string} method - HTTP method.
	 * @param {string} path - Path below the repository.
	 * @param {unknown} [body] - JSON body.
	 * @returns {Promise<any>} The decoded answer.
	 */
	const api = async (method, path, body) => {
		const response = await fetchFn(`https://api.github.com/repos/${repo}/${path}`, {
			method,
			headers: {
				authorization: `Bearer ${token}`,
				accept: 'application/vnd.github+json',
				'user-agent': 'device-report-bot',
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		if (!response.ok) {
			throw new Error(`${method} ${path} failed: HTTP ${response.status}`);
		}
		return response.status === 204 ? null : response.json();
	};

	const number = Number(event.issue?.number);
	if (!number) {
		return false;
	}
	// The event may be older than the issue is now.
	const issue = await api('GET', `issues/${number}`);
	if (!isDeviceIssue(issue)) {
		return false;
	}
	/** @type {any[]} */
	const comments = [];
	for (let page = 1; page <= 10; page++) {
		const part = await api('GET', `issues/${number}/comments?per_page=100&page=${page}`);
		comments.push(...part);
		if (part.length < 100) {
			break;
		}
	}

	// The newest report of the author counts.
	const texts = [issue, ...comments.filter(c => c.user?.id === issue.user?.id)].map(c => String(c.body || ''));
	/** @type {ReturnType<typeof findReport>} */
	let found = {};
	let downloads = 0;
	for (const text of texts.reverse()) {
		let current = findReport(text);
		for (const url of text.match(ATTACHMENT) || []) {
			if (current.report || ++downloads > 10) {
				break;
			}
			const attached = findReport(await readAttachment(url, fetchFn));
			current = attached.report || attached.damaged ? attached : current;
		}
		if (current.report) {
			found = current;
			break;
		}
		found = found.damaged ? found : current;
	}

	const { labels, comment } = buildAnswer(found, saysNoConnection(issue.body));
	const own = comments.find(c => c.user?.type === 'Bot' && String(c.body || '').startsWith(MARKER));
	if (!own) {
		await api('POST', `issues/${number}/comments`, { body: comment });
	} else if (own.body !== comment) {
		await api('PATCH', `issues/comments/${own.id}`, { body: comment });
	}

	const present = (issue.labels || []).map((/** @type {any} */ l) => String(l.name));
	const missing = labels.filter(l => !present.includes(l));
	if (missing.length) {
		await api('POST', `issues/${number}/labels`, { labels: missing });
	}
	// A type set by hand stays as long as the report names none.
	const hasType = labels.some(l => l.startsWith(TYPE_LABEL_PREFIX));
	for (const label of present) {
		const isOwn = STATUS_LABELS.includes(label) || (hasType && label.startsWith(TYPE_LABEL_PREFIX));
		if (isOwn && !labels.includes(label)) {
			await api('DELETE', `issues/${number}/labels/${encodeURIComponent(label)}`);
		}
	}
	return true;
}

if (require.main === module) {
	readFile(String(process.env.GITHUB_EVENT_PATH), 'utf8')
		.then(text =>
			run({
				event: JSON.parse(text),
				repo: String(process.env.GITHUB_REPOSITORY),
				token: String(process.env.GITHUB_TOKEN),
			}),
		)
		.then(done => console.log(done ? 'Issue checked' : 'Not a device issue, nothing to do'))
		.catch(error => {
			console.error(error);
			process.exitCode = 1;
		});
}

module.exports = { MARKER, inlineCode, findReport, analyzeReport, buildAnswer, isDeviceIssue, saysNoConnection, run };
