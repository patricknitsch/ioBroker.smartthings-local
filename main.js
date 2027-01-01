'use strict';

/*
 * ioBroker adapter: smartthings-local
 * Local control of Samsung SmartThings home appliances via OCF (CoAP over
 * TLS/TCP or DTLS/UDP), without the SmartThings cloud. One instance handles any
 * number of devices (configured as a list of IP addresses / hostnames). See
 * lib/ocfClient.js for the protocol and lib/deviceTypes/ for the per-device
 * resource maps.
 */

const path = require('node:path');
const utils = require('@iobroker/adapter-core');
const { OcfClient } = require('./lib/ocfClient');
const { RESPONSE_2_05, RESPONSE_2_04, codeToString } = require('./lib/ocfTcpClient');
const cert = require('./lib/cert');
const {
	MAX_REJECTIONS,
	REJECTED_WAIT_SECONDS,
	isHandshakeRejected,
	isIssuerRejected,
	reconnectSeconds,
} = require('./lib/handshake');
const deviceTypes = require('./lib/deviceTypes');
const { normalizeDevices, assignIds } = require('./lib/devices');
const { getAdapterHelp } = require('./lib/help');
const health = require('./lib/health');
const stateUsages = require('./lib/stateUsages');
const { createDeviceReport } = require('./lib/deviceReport');
const { CHANNEL_NAMES, stateName, commonChanges } = require('./lib/objectMeta');
const ovenCooking = require('./lib/ovenCooking');
const { PREFIX, deviceRtFromRes, optionValue, parseEditCourseList, remoteControlOn } = require('./lib/resourceDump');
const { SmartthingsDeviceManagement } = require('./lib/deviceManagement');
const { getWasherOptions } = require('./lib/webComponents');
const notifications = require('./lib/notifications');
const { CATEGORIES, notificationMessage } = require('./lib/notificationMessages');
const { sendNotification } = require('./lib/notificationManager');

const DEFAULT_UUID = 'ab0b0ac4-aae9-4958-a04d-8ec36fe1b2f9';

/** How often resources marked `poll` are re-read (ms). */
const POLL_INTERVAL_MS = 10000;

/** Time after which an oven must have left the idle state once it was started (ms). */
const START_CHECK_MS = 5000;

/**
 * @typedef {import('./lib/devices').DeviceConfig & { id: string }} Device
 */

/**
 * @typedef {object} Conn
 * @property {Device} dev - Device configuration (with its object id).
 * @property {InstanceType<typeof OcfClient> | null} client - Active client or null.
 * @property {'tcp' | 'udp'} [protocol] - Protocol of the last connection (kept for the reconnect).
 * @property {number} rejections - Handshakes the appliance rejected in a row.
 * @property {ioBroker.Timeout | undefined} reconnectTimer - Pending reconnect.
 * @property {ioBroker.Interval | undefined} pollTimer - Periodic re-read of `poll` resources.
 * @property {Map<string, import('./lib/deviceTypes/shared').ResourceDef>} resourceByPath - Observed resources.
 * @property {import('./lib/deviceTypes/shared').DeviceTypeDef | null} deviceType - Resolved device type.
 * @property {boolean} [remoteControlOn] - Last known Smart Control status (undefined = unknown).
 * @property {string} [model] - Model name of the appliance description (see modelName in lib/deviceTypes/shared.js).
 * @property {boolean} [settingsNeedSmartControl] - Whether this model takes changed settings only while Smart Control is on.
 * @property {boolean} [powerWritable] - Whether this model acts on power on/off writes (undefined = assume yes).
 * @property {Record<string, import('./lib/ovenCooking').ModeSpec>} [cookingModes] - Modes this oven can be started in.
 * @property {import('./lib/ovenCooking').CookingSettings} [cooking] - Chosen settings for the next start of the oven.
 * @property {object | null} [cookingStart] - The start of the oven in progress; a stop clears it.
 * @property {ioBroker.Timeout | undefined} [startCheckTimer] - Pending check whether the oven has started.
 * @property {import('./lib/notifications').NotifySnapshot} notify - Snapshot of the notification-relevant fields.
 */

class SmartthingsLocal extends utils.Adapter {
	/**
	 * @param {Partial<utils.AdapterOptions>} [options] - Adapter options
	 */
	constructor(options) {
		super({
			...options,
			name: 'smartthings-local',
		});

		this.closing = false;
		/** @type {Buffer | null} */
		this.clientCert = null;
		/** @type {Buffer | null} */
		this.clientKey = null;

		/** @type {Map<string, Conn>} device id -> connection state */
		this.conns = new Map();
		/**
		 * stateId (with namespace) -> write target for writable states.
		 *
		 * @type {Map<string, {deviceId: string, path: string, key: string, writeToken?: string, value?: string, requiresSmartControl?: boolean}>}
		 */
		this.writeMap = new Map();
		/**
		 * stateId (with namespace) -> what a command state of an oven does (see ensureCooking).
		 *
		 * @type {Map<string, {deviceId: string, leaf: 'mode' | 'temperature' | 'duration' | 'start' | 'stop'}>}
		 */
		this.cookingMap = new Map();
		/** @type {Set<string>} ids of currently connected devices */
		this.connectedDevices = new Set();
		/** @type {Map<string, boolean>} deviceId -> last connection state reported as a notification */
		this.connKnown = new Map();
		/** Conditions of the start for the answer to getHealth (lib/health.js) */
		this.startProblems = { noDevices: false, certificateFailed: false };

		/** @type {InstanceType<typeof SmartthingsDeviceManagement>} */
		this.deviceManagement = new SmartthingsDeviceManagement(this);

		this.on('ready', this.onReady.bind(this));
		this.on('stateChange', this.onStateChange.bind(this));
		this.on('message', this.onMessage.bind(this));
		this.on('unload', this.onUnload.bind(this));
	}

	/**
	 * Answer adapter messages: "help" for agents (common.supportedMessages.help), "getHealth" and "getStateUsages"
	 * for admin, "getWashers" for the web component and the Device Manager messages.
	 *
	 * @param {ioBroker.Message} obj - The incoming message.
	 */
	onMessage(obj) {
		if (obj?.command === 'help') {
			// description of the instance for agents (common.supportedMessages.help, e.g. pi-agent adapter_help)
			if (obj.callback) {
				this.sendTo(
					obj.from,
					obj.command,
					getAdapterHelp(this.namespace, /** @type {any} */ (this.config)),
					obj.callback,
				);
			}
			return;
		}
		if (obj?.command === health.COMMAND) {
			// system health of admin (common.supportedMessages.health): conditions only the adapter knows
			if (obj.callback) {
				this.sendTo(obj.from, obj.command, health.collectHealth(this.healthStatus()), obj.callback);
			}
			return;
		}
		if (obj?.command === stateUsages.COMMAND) {
			// objects tab "Used in" of admin (common.supportedMessages.stateUsages)
			if (obj.callback) {
				this.sendTo(
					obj.from,
					obj.command,
					stateUsages.collectStateUsages(this.namespace, this.config, obj.message),
					obj.callback,
				);
			}
			return;
		}
		if (obj?.command === 'getWashers') {
			// settings of the web component (selectSendTo)
			getWasherOptions(this)
				.catch(error => {
					this.log.warn(`Listing appliances failed: ${this.errMsg(error)}`);
					return [];
				})
				.then(options => obj.callback && this.sendTo(obj.from, obj.command, options, obj.callback));
			return;
		}
		// dm:* is answered by dm-utils itself: DeviceManagement listens to 'message' on its own
		if (!String(obj?.command || '').startsWith('dm:')) {
			// every message with a callback gets an answer, also an unknown command (adapterhelp.md)
			if (obj?.callback) {
				this.sendTo(obj.from, obj.command, { error: `Unknown command: ${obj.command}` }, obj.callback);
			}
		}
	}

	/**
	 * The status for the answer to getHealth: the problems of the start and the connected appliances of an unknown
	 * type or with an active fault.
	 *
	 * @returns {Parameters<typeof health.collectHealth>[0]} status
	 */
	healthStatus() {
		const unsupported = [];
		const faults = [];
		for (const conn of this.conns.values()) {
			if (!this.connectedDevices.has(conn.dev.id)) {
				continue;
			}
			const name = conn.dev.name || conn.dev.host || conn.dev.id;
			if (!conn.deviceType) {
				unsupported.push(name);
			}
			if (conn.notify.alarmActive) {
				faults.push(name);
			}
		}
		return { ...this.startProblems, unsupported, faults };
	}

	/**
	 * Is called when databases are connected and adapter received configuration.
	 */
	async onReady() {
		await this.setState('info.connection', false, true);
		await this.setState('info.connectedDevices', 0, true);

		await utils.I18n.init(path.join(__dirname, 'admin'), this); // names of the objects

		const uuid = (this.config.uuid || '').trim() || DEFAULT_UUID;
		const devices = assignIds(normalizeDevices(/** @type {any} */ (this.config)));
		if (!devices.length) {
			this.log.error(
				'No devices configured. Please add at least one device (IP address or hostname) in the instance settings.',
			);
			this.startProblems.noDevices = true;
			return;
		}

		// Prepare (or generate once) the self-signed client certificate (shared by all devices).
		const dataDir = utils.getAbsoluteInstanceDataDir(this);
		try {
			const c = cert.loadOrCreate(dataDir, uuid);
			this.clientCert = c.cert;
			this.clientKey = c.key;
			if (c.created) {
				this.log.info(`Generated self-signed client certificate for OCF UUID ${uuid}`);
			}
		} catch (error) {
			this.log.error(`Could not prepare client certificate: ${this.errMsg(error)}`);
			this.startProblems.certificateFailed = true;
			return;
		}

		this.subscribeStates('*');

		let active = 0;
		for (const dev of devices) {
			await this.ensureDeviceObject(dev);
			if (!dev.enabled) {
				this.log.info(`Device "${dev.id}" (${dev.host}) is disabled, skipping`);
				await this.setDeviceConnection(dev.id, false);
				continue;
			}
			/** @type {Conn} */
			const conn = {
				dev,
				client: null,
				rejections: 0,
				reconnectTimer: undefined,
				pollTimer: undefined,
				resourceByPath: new Map(),
				deviceType: null,
				notify: {},
			};
			this.conns.set(dev.id, conn);
			this.connectDevice(conn);
			active++;
		}
		if (!active) {
			this.log.warn('All configured devices are disabled.');
		}
	}

	/**
	 * Open a connection to one appliance.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	connectDevice(conn) {
		if (this.closing) {
			return;
		}
		const { dev } = conn;
		this.log.info(`[${dev.id}] connecting to ${dev.host}:${dev.port} ...`);

		const client = new OcfClient({
			host: dev.host,
			port: dev.port,
			protocol: conn.protocol || dev.protocol,
			cert: /** @type {Buffer} */ (this.clientCert),
			key: /** @type {Buffer} */ (this.clientKey),
			// Use the adapter's managed timers so pending request/observe
			// timeouts are cleared automatically when the adapter unloads.
			setTimeout: (cb, ms) => this.setTimeout(cb, ms),
			clearTimeout: handle => this.clearTimeout(handle),
		});
		conn.client = client;

		client.on('ready', () => {
			conn.rejections = 0;
			conn.protocol = client.protocol === 'udp' ? 'udp' : 'tcp';
			this.log.debug(`[${dev.id}] connection over ${conn.protocol}, port ${client.port}`);
			this.onConnected(conn).catch(error => {
				this.log.warn(`[${dev.id}] setup after connect failed: ${this.errMsg(error)}`);
				this.scheduleReconnect(conn);
			});
		});
		client.on('notify', (path, data) => this.onNotify(conn, path, data));
		client.on('error', error => {
			const message = this.errMsg(error);
			this.log.warn(`[${dev.id}] connection error: ${message}`);
			const before = conn.rejections;
			if (isIssuerRejected(message)) {
				conn.rejections = MAX_REJECTIONS; // will not change, no need to try again soon
			} else {
				conn.rejections = isHandshakeRejected(message) ? before + 1 : 0;
			}
			if (before < MAX_REJECTIONS && conn.rejections >= MAX_REJECTIONS) {
				this.log.warn(
					`[${dev.id}] ${
						isIssuerRejected(message)
							? 'The appliance does not accept self-signed certificates and is not supported. Please disable or remove it in the instance settings.'
							: 'The appliance rejects every connection, it may be blocked. Please disconnect other integrations from it (e.g. Home Assistant), unplug it for 30 seconds and restart the instance.'
					} The adapter now tries to connect only every ${REJECTED_WAIT_SECONDS / 60} minutes.`,
				);
			}
			this.scheduleReconnect(conn);
		});
		client.on('close', () => {
			this.log.warn(`[${dev.id}] connection closed`);
			this.scheduleReconnect(conn);
		});

		client.connect();
	}

	/**
	 * Tear down one device connection and schedule a reconnect.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	scheduleReconnect(conn) {
		if (conn.client) {
			conn.client.close();
			conn.client = null;
		}
		if (conn.pollTimer) {
			this.clearInterval(conn.pollTimer);
			conn.pollTimer = undefined;
		}
		this.setDeviceConnection(conn.dev.id, false);
		if (this.closing || conn.reconnectTimer) {
			return;
		}
		const seconds = reconnectSeconds(conn.rejections, this.config.reconnectInterval || 15);
		conn.reconnectTimer = this.setTimeout(() => {
			conn.reconnectTimer = undefined;
			this.connectDevice(conn);
		}, seconds * 1000);
	}

	/**
	 * Runs once the connection to one device is established.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async onConnected(conn) {
		if (!conn.client) {
			return;
		}
		const { dev } = conn;
		// Read device and platform info.
		let d;
		try {
			d = await conn.client.get('oic/d');
		} catch (error) {
			this.log.debug(`[${dev.id}] /oic/d not read: ${this.errMsg(error)}`);
		}
		const p = await conn.client.get('oic/p');
		const dInfo = /** @type {any} */ (d?.data) || {};
		const pInfo = /** @type {any} */ (p.data) || {};

		if (!dInfo.rt) {
			// some appliances do not always answer /oic/d; /oic/res names the type too
			dInfo.rt = deviceRtFromRes((await conn.client.get('oic/res')).data);
		}
		conn.deviceType = deviceTypes.fromDeviceRt(dInfo.rt);

		if (d) {
			await this.setInfoState(dev, 'deviceName', 'Device name', dInfo.n, 'info.name');
			await this.setInfoState(dev, 'deviceId', 'Device id', dInfo.di);
		}
		await this.setInfoState(dev, 'model', 'Model', pInfo.mnmo, 'info.model');
		await this.setInfoState(dev, 'manufacturer', 'Manufacturer', pInfo.mnmn);
		await this.setInfoState(dev, 'firmwareVersion', 'Firmware version', pInfo.mnfv, 'info.firmware');

		if (!conn.deviceType) {
			this.log.warn(
				`[${dev.id}] unknown device type (rt=${JSON.stringify(dInfo.rt)}). Only device information is available. ` +
					`Please create a device report in the Device Manager and post it on GitHub, so that support can be added.`,
			);
		} else {
			this.log.info(`[${dev.id}] connected to ${dInfo.n || conn.deviceType.name} (type ${conn.deviceType.id})`);
		}

		if (this.config.resourceDump) {
			await this.dumpResources(conn);
		}

		await this.setDeviceConnection(dev.id, true);
		await this.setupResources(conn);
	}

	/**
	 * Whether a state is only sent to the appliance while Smart Control is on.
	 *
	 * @param {string} id - Full state id.
	 * @returns {boolean} True when it needs Smart Control.
	 */
	needsSmartControl(id) {
		const target = this.writeMap.get(id);
		return target?.path === deviceTypes.OPERATIONAL_PATH || target?.requiresSmartControl === true;
	}

	/**
	 * Read every OCF resource of a connected appliance for an issue, without
	 * private data (see lib/deviceReport.js). Used by the Device Manager.
	 *
	 * @param {string} deviceId - The device id.
	 * @returns {Promise<import('./lib/deviceReport').DeviceReport | null>} The report, null when not connected.
	 */
	async createDeviceReport(deviceId) {
		const conn = this.conns.get(deviceId);
		if (!conn || !conn.client || !this.connectedDevices.has(deviceId)) {
			return null;
		}
		return createDeviceReport(conn.client, {
			adapterVersion: this.version || '',
			protocol: conn.protocol,
			deviceType: conn.deviceType,
		});
	}

	/**
	 * Debug mode: write the device report to the log, one line per resource, so
	 * an unsupported device can be reported. Opt-in via the "resourceDump"
	 * setting; runs once per connect.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async dumpResources(conn) {
		if (!conn.client) {
			return;
		}
		this.log.info(`[${conn.dev.id}] resource dump start -- please copy the lines below`);
		const report = await createDeviceReport(conn.client, {
			adapterVersion: this.version || '',
			protocol: conn.protocol,
			deviceType: conn.deviceType,
		});
		this.log.info(`[${conn.dev.id}] DUMP protocol: ${report.protocol}`);
		for (const [path, data] of Object.entries(report.resources)) {
			this.log.info(`[${conn.dev.id}] DUMP ${path} => ${JSON.stringify(data)}`);
		}
		for (const [reason, paths] of Object.entries(report.unavailable)) {
			this.log.info(`[${conn.dev.id}] DUMP not available (${reason}): ${paths.join(', ')}`);
		}
		this.log.info(`[${conn.dev.id}] resource dump end`);
		await this.controlProbe(conn);
	}

	/**
	 * Debug probe for local control. Reports the machine state, Smart Control
	 * (remote control) status and the live course list, then writes the
	 * current* machine state back to /operational/state/vs/0 unchanged. That
	 * write requests no state transition, so it is safe whether the appliance
	 * is idle or running, and its response code tells us whether this
	 * transport accepts control writes (start/pause/stop) at all. Runs only in
	 * the opt-in resource-dump mode, right after the dump.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async controlProbe(conn) {
		const client = conn.client;
		if (!client) {
			return;
		}
		this.log.info(`[${conn.dev.id}] control probe start`);
		/**
		 * Read one resource, returning its representation or null.
		 *
		 * @param {string} path - OCF path to read.
		 * @returns {Promise<Record<string, unknown> | null>} The representation, or null.
		 */
		const read = async path => {
			try {
				const r = await client.get(path);
				return r.code === RESPONSE_2_05 && r.data && typeof r.data === 'object'
					? /** @type {Record<string, unknown>} */ (r.data)
					: null;
			} catch {
				return null;
			}
		};

		const rc = remoteControlOn(await read('remotectrl/0'), await read('remotectrl/vs/0'));
		this.log.info(
			`[${conn.dev.id}] PROBE smart-control (remote control) = ${rc === null ? 'not reported' : rc ? 'ON' : 'OFF'}`,
		);

		const course = await read('course/vs/0');
		const current = course ? optionValue(course[`${PREFIX}options`], 'Course') : null;
		const codes = parseEditCourseList((await read('wm/editcourse/vs/0'))?.[`${PREFIX}editCourseList`]);
		this.log.info(
			`[${conn.dev.id}] PROBE current course = ${current || 'unknown'}, selectable courses = ${codes.length ? codes.join(', ') : 'none reported'}`,
		);

		const op = await read('operational/state/vs/0');
		const state = op ? op[`${PREFIX}state`] : undefined;
		if (typeof state !== 'string') {
			this.log.info(`[${conn.dev.id}] PROBE operational state not readable -- skipping safe write-back`);
			this.log.info(`[${conn.dev.id}] control probe end`);
			return;
		}
		this.log.info(
			`[${conn.dev.id}] PROBE machine state = ${state}; writing it back unchanged (no-op) to test control writes`,
		);
		try {
			const w = await client.post('operational/state/vs/0', { [`${PREFIX}state`]: state });
			const ok = w.code === RESPONSE_2_04 || w.code === RESPONSE_2_05;
			this.log.info(
				`[${conn.dev.id}] PROBE write /operational/state/vs/0 => ${codeToString(w.code)} -- ${ok ? 'ACCEPTED: local start/pause/stop should work' : 'rejected'}`,
			);
		} catch (error) {
			this.log.info(`[${conn.dev.id}] PROBE write /operational/state/vs/0 => failed (${this.errMsg(error)})`);
		}
		this.log.info(`[${conn.dev.id}] control probe end`);
	}

	/**
	 * Read, create objects for and observe all mapped resources of one device.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async setupResources(conn) {
		conn.resourceByPath.clear();
		if (conn.pollTimer) {
			this.clearInterval(conn.pollTimer);
			conn.pollTimer = undefined;
		}
		if (!conn.deviceType || !conn.client) {
			return;
		}
		await this.readCapabilities(conn);
		for (const res of conn.deviceType.resources) {
			let r;
			try {
				r = await conn.client.get(res.path);
			} catch (error) {
				this.log.debug(`[${conn.dev.id}] resource /${res.path} not read: ${this.errMsg(error)}`);
				continue;
			}
			if (r.code !== RESPONSE_2_05 || !r.data || typeof r.data !== 'object') {
				this.log.debug(`[${conn.dev.id}] resource /${res.path} -> ${codeToString(r.code)} (skipped)`);
				continue;
			}
			conn.resourceByPath.set(res.path, res);
			await this.ensureFolder(`${conn.dev.id}.${res.group}`, deviceTypes.GROUPS[res.group] || res.group);
			await this.ensureChannel(`${conn.dev.id}.${res.group}.${res.channel}`, res.channel);
			await this.applyResource(conn, res, /** @type {Record<string, any>} */ (r.data), true);
			try {
				await conn.client.observe(res.path);
			} catch (error) {
				this.log.debug(`[${conn.dev.id}] could not observe /${res.path}: ${this.errMsg(error)}`);
			}
		}
		// Some resources (e.g. remote control) are not pushed via OBSERVE; poll
		// them so their states follow changes made on the appliance.
		const polled = [...conn.resourceByPath.values()].some(res => res.poll);
		if (polled) {
			conn.pollTimer = this.setInterval(() => {
				this.pollResources(conn).catch(error =>
					this.log.debug(`[${conn.dev.id}] poll failed: ${this.errMsg(error)}`),
				);
			}, POLL_INTERVAL_MS);
		}
	}

	/**
	 * Re-read the `poll` resources of a device and update their states. Used for
	 * resources the appliance does not push OBSERVE notifications for.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async pollResources(conn) {
		if (!conn.client || !conn.deviceType) {
			return;
		}
		for (const res of conn.resourceByPath.values()) {
			if (!res.poll || !conn.client) {
				continue;
			}
			let r;
			try {
				r = await conn.client.get(res.path);
			} catch (error) {
				this.log.debug(`[${conn.dev.id}] poll /${res.path} not read: ${this.errMsg(error)}`);
				continue;
			}
			if (r.code === RESPONSE_2_05 && r.data && typeof r.data === 'object') {
				await this.applyResource(conn, res, /** @type {Record<string, any>} */ (r.data), false);
			}
		}
	}

	/**
	 * Read the device's model and model-setting flags once (not observed) to learn
	 * which capabilities to expose: whether power on/off actually works on this
	 * model (a model that ignores it keeps the power state read-only) and whether
	 * it takes changed settings without Smart Control.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async readCapabilities(conn) {
		conn.powerWritable = true;
		conn.settingsNeedSmartControl = false;
		const path = conn.deviceType && conn.deviceType.settingsPath;
		if (!path || !conn.client) {
			return;
		}
		try {
			const r = await conn.client.get(path);
			if (r.code === RESPONSE_2_05 && r.data && typeof r.data === 'object') {
				conn.settingsNeedSmartControl = deviceTypes.settingsNeedSmartControl(r.data);
				conn.powerWritable = deviceTypes.powerControllable(r.data);
				if (!conn.powerWritable) {
					this.log.info(`[${conn.dev.id}] model ignores power on/off; keeping the power state read-only`);
				}
			}
		} catch (error) {
			this.log.debug(`[${conn.dev.id}] could not read capabilities /${path}: ${this.errMsg(error)}`);
		}
		try {
			conn.model = deviceTypes.modelName((await conn.client.get('information/vs/0')).data) || conn.model;
		} catch (error) {
			this.log.debug(`[${conn.dev.id}] could not read the model: ${this.errMsg(error)}`);
		}
	}

	/**
	 * Handle an OBSERVE notification: update (and if needed create) states.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {string} path - Resource path the notification is for.
	 * @param {unknown} data - Decoded CBOR representation (may be partial).
	 */
	onNotify(conn, path, data) {
		const res = conn.resourceByPath.get(path);
		if (!res || !data || typeof data !== 'object') {
			return;
		}
		this.applyResource(conn, res, /** @type {Record<string, any>} */ (data), true).catch(error =>
			this.log.debug(`[${conn.dev.id}] apply notification for /${path} failed: ${this.errMsg(error)}`),
		);
	}

	/**
	 * Create/update ioBroker states from a resource representation.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - Resource definition.
	 * @param {Record<string, any>} data - Decoded representation.
	 * @param {boolean} createObjects - Whether to create missing objects.
	 */
	async applyResource(conn, res, data, createObjects) {
		for (const [key, value] of Object.entries(res.firstItem ? deviceTypes.firstItem(data) : data)) {
			if (key === 'rt' || key === 'if' || key === 'n') {
				continue; // OCF meta keys
			}
			const meta = deviceTypes.metaForModel(res.props ? res.props[key] : undefined, conn.model);
			if (res.onlyKnownProps && !meta) {
				continue; // this resource only exposes the properties it declares
			}
			// Power is writable only on models that act on it; others keep it read-only.
			const writable = !!(meta && meta.write) && !(res.channel === 'power' && conn.powerWritable === false);
			const leaf = meta ? meta.id : this.sanitizeLeaf(key);
			const stateId = `${conn.dev.id}.${res.group}.${res.channel}.${leaf}`;
			const isObject = value !== null && typeof value === 'object';

			if (createObjects) {
				/** @type {ioBroker.StateCommon} */
				const common = meta
					? {
							name: stateName(res.channel, leaf, utils.I18n.getTranslatedObject),
							type: /** @type {ioBroker.CommonType} */ (meta.type === 'mixed' ? 'mixed' : meta.type),
							role: meta.role,
							read: true,
							write: writable,
						}
					: {
							name: stateName(res.channel, leaf, utils.I18n.getTranslatedObject),
							type: 'string',
							role: isObject ? 'json' : 'text',
							read: true,
							write: false,
						};
				if (meta && meta.unit) {
					common.unit = meta.unit;
				}
				if (meta && meta.min !== undefined) {
					common.min = meta.min;
				}
				if (meta && meta.max !== undefined) {
					common.max = meta.max;
				}
				const allowed =
					meta && meta.supported && Array.isArray(data[meta.supported])
						? data[meta.supported]
						: meta && meta.states
							? meta.states
							: undefined;
				if (meta && meta.stateLabels) {
					common.states = this.translateLabels(meta.stateLabels);
				} else if (writable && allowed) {
					/** @type {Record<string, string>} */
					const states = {};
					for (const v of allowed) {
						states[String(v)] = String(v);
					}
					common.states = states;
				}
				await this.ensureState(stateId, common, leaf);
				if (writable) {
					// Reconcile an object created read-only by an older version, so the
					// state is actually writable (and offers the allowed values).
					await this.extendObjectAsync(stateId, {
						common: { write: true, ...(common.states ? { states: common.states } : {}) },
					});
					this.writeMap.set(`${this.namespace}.${stateId}`, {
						deviceId: conn.dev.id,
						path: res.path,
						key,
						writeToken: meta && meta.writeToken,
						requiresSmartControl:
							meta?.requiresSmartControl === 'model'
								? conn.settingsNeedSmartControl
								: meta?.requiresSmartControl,
					});
				} else if (meta && meta.write) {
					// Declared writable but not on this model (e.g. power ignored):
					// reconcile an object made writable by an older version back to
					// read-only, and make sure it is not treated as a command target.
					await this.extendObjectAsync(stateId, { common: { write: false } });
					this.writeMap.delete(`${this.namespace}.${stateId}`);
				}
			}

			await this.writeValue(stateId, meta, deviceTypes.readPropValue(meta, value));
			if (meta?.minutes) {
				await this.applyMinutes(conn, res, meta.minutes, value, createObjects);
			}
			if (meta?.buttons && createObjects) {
				await this.ensureButtons(conn, res, key, meta.buttons);
			}
		}
		if (res.optionSwitches) {
			await this.applyOptionSwitches(conn, res, data[`${deviceTypes.PREFIX}options`], createObjects);
		}
		if (res.optionSensors) {
			await this.applyOptionSensors(conn, res, data[`${deviceTypes.PREFIX}options`], createObjects);
		}
		if (res.cooking && createObjects) {
			await this.ensureCooking(conn, data);
		}
		if (res.channel === 'remoteControl') {
			// Track Smart Control so operational-state writes can be gated on it.
			conn.remoteControlOn = remoteControlOn(data, data) === true;
		}
		this.detectNotifications(conn, res, data);
	}

	/**
	 * Create/update the number state that holds a time of the appliance
	 * ("HH:MM:SS") in minutes, next to the state with the text.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - Resource definition.
	 * @param {string} leaf - Id of the number state.
	 * @param {unknown} value - The time the appliance reports.
	 * @param {boolean} createObjects - Whether to create missing objects.
	 */
	async applyMinutes(conn, res, leaf, value, createObjects) {
		const stateId = `${conn.dev.id}.${res.group}.${res.channel}.${leaf}`;
		if (createObjects) {
			await this.ensureState(
				stateId,
				{
					name: stateName(res.channel, leaf, utils.I18n.getTranslatedObject),
					type: 'number',
					role: 'value.timer',
					unit: 'min',
					read: true,
					write: false,
				},
				leaf,
			);
		}
		await this.writeValue(stateId, { id: leaf, role: 'value.timer', type: 'number' }, ovenCooking.toMinutes(value));
	}

	/**
	 * Create the buttons that send a fixed value to a property (start, pause, stop).
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - Resource definition.
	 * @param {string} key - The device property key.
	 * @param {Record<string, string>} buttons - Value each button sends.
	 */
	async ensureButtons(conn, res, key, buttons) {
		const channel = `${conn.dev.id}.control.operation`;
		await this.ensureFolder(`${conn.dev.id}.control`, deviceTypes.GROUPS.control);
		await this.ensureChannel(channel, 'operation');
		for (const [leaf, value] of Object.entries(buttons)) {
			const stateId = `${channel}.${leaf}`;
			await this.ensureState(
				stateId,
				{
					name: stateName('operation', leaf, utils.I18n.getTranslatedObject),
					type: 'boolean',
					role: `button.${leaf}`,
					read: false,
					write: true,
				},
				leaf,
			);
			this.writeMap.set(`${this.namespace}.${stateId}`, { deviceId: conn.dev.id, path: res.path, key, value });
		}
	}

	/**
	 * Create/update the boolean "special function" switches of a resource (bubble
	 * soak, pre-wash, intensive) from its options array. A switch is created only
	 * for an appliance that actually reports its token; writing it needs Smart
	 * Control on, so the write is registered with that flag.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - Resource definition.
	 * @param {unknown} options - The resource's `x.com.samsung.da.options` array.
	 * @param {boolean} createObjects - Whether to create missing objects.
	 */
	async applyOptionSwitches(conn, res, options, createObjects) {
		for (const sw of res.optionSwitches || []) {
			const value = deviceTypes.optionSwitchValue(options, sw.token);
			if (value === null) {
				continue; // this model (or program) does not report the option
			}
			const stateId = `${conn.dev.id}.${res.group}.${res.channel}.${sw.id}`;
			if (createObjects) {
				await this.ensureState(
					stateId,
					{
						name: stateName(res.channel, sw.id, utils.I18n.getTranslatedObject),
						type: 'boolean',
						role: sw.role,
						read: true,
						write: !sw.readOnly,
					},
					sw.id,
				);
				if (!sw.readOnly) {
					this.writeMap.set(`${this.namespace}.${stateId}`, {
						deviceId: conn.dev.id,
						path: res.path,
						key: `${deviceTypes.PREFIX}options`,
						writeToken: sw.token,
						requiresSmartControl: sw.requiresSmartControl === true,
					});
				}
			}
			await this.writeValue(stateId, { id: sw.id, role: sw.role, type: 'boolean' }, value);
		}
	}

	/**
	 * Create the states to start and stop an oven. Mode, temperature and duration
	 * are only kept for the next start; nothing is sent when they change.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {Record<string, any>} data - The `/mode/vs/0` representation.
	 */
	async ensureCooking(conn, data) {
		const modes = ovenCooking.startableModes(data);
		const names = Object.keys(modes);
		if (!names.length || conn.cookingModes) {
			return; // a partial update, or already set up
		}
		conn.cookingModes = modes;
		const specs = Object.values(modes);
		const reported = data[`${PREFIX}defaultMode`];
		const first = names.includes(reported) ? reported : names[0];
		const channel = `${conn.dev.id}.control.cooking`;
		await this.ensureFolder(`${conn.dev.id}.control`, deviceTypes.GROUPS.control);
		await this.ensureChannel(channel, 'cooking');
		/** @type {Record<'mode' | 'temperature' | 'duration', ioBroker.StateCommon>} */
		const settings = {
			mode: {
				name: stateName('cooking', 'mode', utils.I18n.getTranslatedObject),
				type: 'string',
				role: 'text',
				read: true,
				write: true,
				states: this.translateLabels(
					Object.fromEntries(names.map(name => [name, ovenCooking.MODE_NAMES[name] || name])),
				),
			},
			temperature: {
				name: stateName('cooking', 'temperature', utils.I18n.getTranslatedObject),
				type: 'number',
				role: 'level.temperature',
				unit: '°C',
				min: Math.min(...specs.map(s => s.tempMin)),
				max: Math.max(...specs.map(s => s.tempMax)),
				read: true,
				write: true,
			},
			duration: {
				name: stateName('cooking', 'duration', utils.I18n.getTranslatedObject),
				type: 'number',
				role: 'level.timer',
				unit: 'min',
				min: Math.min(...specs.map(s => s.timeMin)),
				max: Math.max(...specs.map(s => s.timeMax)),
				read: true,
				write: true,
			},
		};
		const defaults = { mode: first, temperature: modes[first].tempDefault, duration: modes[first].timeDefault };
		/** @type {import('./lib/ovenCooking').CookingSettings} */
		const chosen = { ...defaults };
		for (const leaf of /** @type {const} */ (['mode', 'temperature', 'duration'])) {
			const id = `${channel}.${leaf}`;
			await this.ensureState(id, settings[leaf], leaf);
			chosen[leaf] = (await this.getStateAsync(id))?.val ?? defaults[leaf];
			await this.setState(id, { val: /** @type {ioBroker.StateValue} */ (chosen[leaf]), ack: true });
			this.cookingMap.set(`${this.namespace}.${id}`, { deviceId: conn.dev.id, leaf });
		}
		conn.cooking = chosen;
		for (const leaf of /** @type {const} */ (['start', 'stop'])) {
			const id = `${channel}.${leaf}`;
			await this.ensureState(
				id,
				{
					name: stateName('cooking', leaf, utils.I18n.getTranslatedObject),
					type: 'boolean',
					role: `button.${leaf}`,
					read: false,
					write: true,
				},
				leaf,
			);
			this.cookingMap.set(`${this.namespace}.${id}`, { deviceId: conn.dev.id, leaf });
		}
	}

	/**
	 * Process a command state of an oven.
	 *
	 * @param {string} id - Full state id.
	 * @param {{deviceId: string, leaf: 'mode' | 'temperature' | 'duration' | 'start' | 'stop'}} target - What it does.
	 * @param {ioBroker.StateValue} val - The written value.
	 */
	async onCookingCommand(id, { deviceId, leaf }, val) {
		const conn = this.conns.get(deviceId);
		if (!conn) {
			return;
		}
		if (leaf !== 'start' && leaf !== 'stop') {
			if (conn.cooking) {
				conn.cooking[leaf] = val; // checked when the oven is started
				await this.setState(id, { val, ack: true });
			}
			return;
		}
		if (!val) {
			return;
		}
		const problem = leaf === 'start' ? await this.startOven(deviceId) : await this.stopOven(deviceId);
		if (problem) {
			this.log.warn(`[${deviceId}] oven ${leaf} failed: ${problem.en}`);
		} else {
			await this.setState(id, { val: true, ack: true });
		}
	}

	/**
	 * Start an oven with the chosen settings, if the user allowed it and the oven
	 * is ready. Its state is read right before, not taken from the last update.
	 *
	 * @param {string} deviceId - The device id.
	 * @returns {Promise<{ en: string, de: string } | null>} Why it was not started, null when the start was sent.
	 */
	async startOven(deviceId) {
		if (!this.config.allowOvenStart) {
			return {
				en: 'starting an oven is not allowed in the settings of the instance',
				de: 'Das Starten von Backöfen ist in den Einstellungen der Instanz nicht erlaubt.',
			};
		}
		const conn = this.conns.get(deviceId);
		const client = conn?.client;
		if (!conn || !client || !conn.cooking || !conn.cookingModes) {
			return { en: 'the oven is not connected', de: 'Der Backofen ist nicht verbunden.' };
		}
		if (conn.cookingStart) {
			return { en: 'a start is already in progress', de: 'Der Start läuft bereits.' };
		}
		const settings = { ...conn.cooking };
		const invalid = ovenCooking.checkSettings(conn.cookingModes, settings);
		if (invalid) {
			return invalid;
		}
		const start = {};
		conn.cookingStart = start;
		try {
			/** @type {any} */
			const reps = {};
			for (const [name, path] of Object.entries(ovenCooking.CHECK_PATHS)) {
				const r = await client.get(path);
				reps[name] = r.code === RESPONSE_2_05 ? r.data : null;
			}
			const notReady = ovenCooking.checkReady(reps);
			if (notReady) {
				return notReady;
			}
			if (conn.cookingStart !== start) {
				return { en: 'stopped before the start', de: 'Vor dem Start gestoppt.' };
			}
			const r = await client.post(ovenCooking.START_PATH, ovenCooking.startBody(settings));
			if (r.code !== RESPONSE_2_04 && r.code !== RESPONSE_2_05) {
				const code = codeToString(r.code);
				return { en: `rejected by the oven (${code})`, de: `Der Backofen hat den Start abgelehnt (${code}).` };
			}
		} catch (error) {
			const message = this.errMsg(error);
			return {
				en: `no answer, please check the oven (${message})`,
				de: `Keine Antwort, bitte sieh am Backofen nach (${message}).`,
			};
		} finally {
			if (conn.cookingStart === start) {
				conn.cookingStart = null;
			}
		}
		this.log.info(
			`[${deviceId}] oven start sent: ${settings.mode}, ${settings.temperature} °C, ${settings.duration} min`,
		);
		// Ovens also confirm a start that they then ignore.
		this.clearTimeout(conn.startCheckTimer);
		conn.startCheckTimer = this.setTimeout(() => {
			this.checkOvenStarted(conn).catch(error =>
				this.log.debug(`[${deviceId}] could not check the start: ${this.errMsg(error)}`),
			);
		}, START_CHECK_MS);
		return null;
	}

	/**
	 * Report when an oven is still idle after it confirmed a start.
	 *
	 * @param {Conn} conn - The device connection state.
	 */
	async checkOvenStarted(conn) {
		const r = await conn.client?.get(deviceTypes.OPERATIONAL_PATH);
		const state = /** @type {any} */ (r?.data)?.[`${PREFIX}state`];
		if (state === 'Ready') {
			this.log.warn(`[${conn.dev.id}] the oven confirmed the start but is still idle`);
		} else {
			this.log.info(`[${conn.dev.id}] state of the oven after the start: ${state}`);
		}
	}

	/**
	 * Stop an oven. Always sent, also while remote control is off.
	 *
	 * @param {string} deviceId - The device id.
	 * @returns {Promise<{ en: string, de: string } | null>} Why it failed, null when the oven confirmed it.
	 */
	async stopOven(deviceId) {
		const conn = this.conns.get(deviceId);
		if (!conn?.client) {
			return { en: 'the oven is not connected', de: 'Der Backofen ist nicht verbunden.' };
		}
		conn.cookingStart = null; // a start that is still being checked is not sent any more
		this.clearTimeout(conn.startCheckTimer);
		try {
			const r = await conn.client.post(deviceTypes.OPERATIONAL_PATH, { [`${PREFIX}state`]: 'Ready' });
			if (r.code === RESPONSE_2_04 || r.code === RESPONSE_2_05) {
				return null;
			}
			const code = codeToString(r.code);
			return { en: `rejected by the oven (${code})`, de: `Der Backofen hat das Stoppen abgelehnt (${code}).` };
		} catch (error) {
			const message = this.errMsg(error);
			return {
				en: `no answer, please check the oven (${message})`,
				de: `Keine Antwort, bitte sieh am Backofen nach (${message}).`,
			};
		}
	}

	/**
	 * Create/update the read-only "option sensors" of a resource (e.g. the
	 * drum-clean maintenance counters) from its options array. A sensor is only
	 * created when the appliance reports the tokens the derivation needs, so an
	 * unsupported model gets no empty state.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - Resource definition.
	 * @param {unknown} options - The resource's `x.com.samsung.da.options` array.
	 * @param {boolean} createObjects - Whether to create missing objects.
	 */
	async applyOptionSensors(conn, res, options, createObjects) {
		for (const sensor of res.optionSensors || []) {
			const value = deviceTypes.optionSensorValue(options, sensor.derive);
			if (value === null) {
				continue; // this model (or program) does not report the tokens
			}
			const group = /** @type {keyof typeof deviceTypes.GROUPS} */ (sensor.group || res.group);
			const channel = sensor.channel || res.channel;
			const stateId = `${conn.dev.id}.${group}.${channel}.${sensor.id}`;
			if (createObjects) {
				// The sensor may live in a different folder/channel than its source
				// resource (e.g. the drum-clean counters sit under sensors, not
				// control), so make sure that folder and channel exist.
				await this.ensureFolder(`${conn.dev.id}.${group}`, deviceTypes.GROUPS[group] || group);
				await this.ensureChannel(`${conn.dev.id}.${group}.${channel}`, channel);
				/** @type {ioBroker.StateCommon} */
				const common = {
					name: stateName(channel, sensor.id, utils.I18n.getTranslatedObject),
					type: sensor.type,
					role: sensor.role,
					read: true,
					write: false,
				};
				if (sensor.unit) {
					common.unit = sensor.unit;
				}
				await this.ensureState(stateId, common, sensor.id);
			}
			await this.writeValue(stateId, { id: sensor.id, role: sensor.role, type: sensor.type }, value);
		}
	}

	/**
	 * Update the notification snapshot of a device from a resource update and
	 * raise the resulting notifications (program finished, fault, child lock).
	 * The first time a field is seen it only seeds the snapshot, so no
	 * notification fires for a device's initial state after connecting.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {import('./lib/deviceTypes/shared').ResourceDef} res - The resource that updated.
	 * @param {Record<string, any>} data - The decoded representation.
	 */
	detectNotifications(conn, res, data) {
		const prev = conn.notify;
		/** @type {import('./lib/notifications').NotifySnapshot} */
		const next = { ...prev };

		if (res.path === deviceTypes.OPERATIONAL_PATH) {
			const progress = data[`${notifications.PREFIX}progress`];
			if (typeof progress === 'string') {
				next.progress = progress;
			}
			const remainingTime = data[`${notifications.PREFIX}remainingTime`];
			if (typeof remainingTime === 'string') {
				next.remainingTime = remainingTime;
			}
		} else if (res.channel === 'kidsLock') {
			const kidsLock = data[`${notifications.PREFIX}kidsLock`];
			if (typeof kidsLock === 'string') {
				next.kidsLock = kidsLock;
			}
		} else if (res.channel === 'alarms') {
			next.alarmActive = notifications.alarmActive(data, conn.deviceType?.hintAlarms);
		} else {
			return; // resource not relevant to notifications
		}

		conn.notify = next;
		for (const event of notifications.washerEvents(prev, next)) {
			const messageId = event.category;
			this.emitNotification(conn, event.category, messageId, { value: event.value });
		}
	}

	/**
	 * Raise one notification for a device, if its category is enabled in the
	 * instance configuration. The message text is taken from
	 * lib/notificationMessages.js in the adapter's language.
	 *
	 * @param {Conn} conn - The device connection state.
	 * @param {string} category - The notification category (see lib/notificationMessages CATEGORIES).
	 * @param {string} messageId - The message id (category, or deviceOnline/deviceOffline for the connection category).
	 * @param {{ value?: string }} [detail] - Extra detail for the message.
	 */
	emitNotification(conn, category, messageId, detail) {
		const meta = CATEGORIES[category];
		if (!meta || !(/** @type {any} */ (this.config)[meta.config])) {
			return; // unknown or disabled category
		}
		const device = conn.dev.name || conn.dev.host || conn.dev.id;
		const message = notificationMessage(messageId, this.language || 'en', {
			device,
			value: detail && detail.value,
		});
		if (!message) {
			return;
		}
		this.log.info(`[${conn.dev.id}] notification: ${message}`);
		// The ioBroker notification system is optional (default on); when turned
		// off, the message still goes to the chosen messaging providers below.
		if (/** @type {any} */ (this.config).notifyIoBroker !== false) {
			// Custom adapter scope; the typed scopes are the system ones only.
			/** @type {any} */ (this).registerNotification('smartthings-local', category, message).catch(
				(/** @type {unknown} */ error) =>
					this.log.debug(`[${conn.dev.id}] could not register notification: ${this.errMsg(error)}`),
			);
		}
		// Direct dispatch to the messaging providers chosen in the settings (no-op
		// unless the user enabled it); independent of the ioBroker notification system.
		sendNotification(this, message).catch((/** @type {unknown} */ error) =>
			this.log.debug(`[${conn.dev.id}] could not send notification: ${this.errMsg(error)}`),
		);
	}

	/**
	 * Write a value to a state, converting type and encoding objects as JSON.
	 *
	 * @param {string} stateId - Target state id.
	 * @param {import('./lib/deviceTypes/shared').PropMeta | undefined} meta - Property metadata.
	 * @param {any} value - Raw value from the device.
	 */
	async writeValue(stateId, meta, value) {
		/** @type {ioBroker.StateValue} */
		let val;
		if (value !== null && typeof value === 'object') {
			val = JSON.stringify(value);
		} else if (meta && meta.type === 'number') {
			const n = Number(value);
			val = Number.isFinite(n) ? n : null;
		} else if (typeof value === 'boolean' || typeof value === 'number') {
			val = value;
		} else {
			val = value === undefined || value === null ? null : String(value);
		}
		await this.setState(stateId, { val, ack: true });
	}

	/**
	 * Create the device object and its info channel / connection state.
	 *
	 * @param {Device} dev - The device.
	 */
	async ensureDeviceObject(dev) {
		await this.setObjectNotExistsAsync(dev.id, {
			type: 'device',
			common: { name: dev.name || dev.host },
			native: { host: dev.host, port: dev.port },
		});
		await this.ensureChannel(`${dev.id}.info`, 'Information');
		await this.ensureState(
			`${dev.id}.info.connection`,
			{
				name: utils.I18n.getTranslatedObject('Device connected'),
				type: 'boolean',
				role: 'indicator',
				read: true,
				write: false,
				def: false,
			},
			'Device connected',
		);
		await this.ensureState(
			`${dev.id}.info.unreach`,
			{
				name: utils.I18n.getTranslatedObject('Device unreachable'),
				type: 'boolean',
				role: 'indicator.maintenance.unreach',
				read: true,
				write: false,
				def: true,
			},
			'unreach',
		);
		await this.cleanupLegacyChannels(dev);
	}

	/**
	 * Remove the flat resource channels of older versions. Resources used to live
	 * directly under the device (e.g. `<device>.washer`); they now sit under a
	 * group folder (`<device>.config.washer`). Any direct child of the device
	 * that is neither the info channel nor a known group folder is such a leftover
	 * and is removed, so the object tree does not keep orphaned states.
	 *
	 * @param {Device} dev - The device.
	 */
	async cleanupLegacyChannels(dev) {
		const base = `${this.namespace}.${dev.id}`;
		let objs;
		try {
			objs = await this.getForeignObjectsAsync(`${base}.*`, null);
		} catch (error) {
			this.log.debug(`[${dev.id}] could not list objects for cleanup: ${this.errMsg(error)}`);
			return;
		}
		for (const segment of deviceTypes.legacyChannelSegments(base, Object.keys(objs || {}))) {
			try {
				await this.delObjectAsync(`${base}.${segment}`, { recursive: true });
				this.log.info(`[${dev.id}] removed legacy channel "${segment}" (states moved under group folders)`);
			} catch (error) {
				this.log.debug(`[${dev.id}] could not remove legacy channel "${segment}": ${this.errMsg(error)}`);
			}
		}
	}

	/**
	 * Translate the labels of the values of a state (`common.states` takes only
	 * plain texts) to the language of the system.
	 *
	 * @param {Record<string, string>} labels - English label of each value.
	 * @returns {Record<string, string>} Translated label of each value.
	 */
	translateLabels(labels) {
		return Object.fromEntries(Object.entries(labels).map(([value, label]) => [value, utils.I18n.translate(label)]));
	}

	/**
	 * Correct an existing object that an older version created with another
	 * default name, role or write access. Changes of the user are kept.
	 *
	 * @param {string} id - Object id.
	 * @param {Record<string, any>} common - The wanted `common`.
	 * @param {ioBroker.StringOrTranslated} oldName - Default name of older versions.
	 */
	async correctObject(id, common, oldName) {
		const existing = await this.getObjectAsync(id);
		const changes = existing && commonChanges(existing.common, common, oldName);
		if (changes) {
			await this.extendObjectAsync(id, { common: changes });
		}
	}

	/**
	 * Ensure a state object exists and is up to date.
	 *
	 * @param {string} id - State id.
	 * @param {ioBroker.StateCommon} common - The `common` of the state.
	 * @param {string} oldName - Default name of older versions.
	 */
	async ensureState(id, common, oldName) {
		await this.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
		await this.correctObject(id, common, oldName);
	}

	/**
	 * Ensure a channel object exists.
	 *
	 * @param {string} id - Channel id.
	 * @param {string} channel - Name of the channel in CHANNEL_NAMES, or the name itself.
	 */
	async ensureChannel(id, channel) {
		const common = { name: utils.I18n.getTranslatedObject(CHANNEL_NAMES[channel] || channel) };
		await this.setObjectNotExistsAsync(id, {
			type: 'channel',
			common,
			native: {},
		});
		await this.correctObject(id, common, channel);
	}

	/**
	 * Ensure a folder object exists (used for the groups above the channels).
	 *
	 * @param {string} id - Folder id.
	 * @param {ioBroker.StringOrTranslated} name - Folder name.
	 */
	async ensureFolder(id, name) {
		const common = { name: utils.I18n.getTranslatedObject(typeof name === 'string' ? name : name.en) };
		await this.setObjectNotExistsAsync(id, {
			type: 'folder',
			common,
			native: {},
		});
		await this.correctObject(id, common, name);
	}

	/**
	 * Create (if needed) and set a read-only string info state of a device.
	 *
	 * @param {Device} dev - The device.
	 * @param {string} id - Leaf id under "<device>.info".
	 * @param {string} name - State name.
	 * @param {unknown} value - Value to set.
	 * @param {string} [role] - State role.
	 */
	async setInfoState(dev, id, name, value, role = 'text') {
		const common = {
			name: utils.I18n.getTranslatedObject(name),
			type: /** @type {const} */ ('string'),
			role,
			read: true,
			write: false,
		};
		await this.ensureState(`${dev.id}.info.${id}`, common, name);
		await this.setState(`${dev.id}.info.${id}`, {
			val: value === undefined || value === null ? null : String(value),
			ack: true,
		});
	}

	/**
	 * Update the per-device connection state and the aggregate instance indicator.
	 *
	 * @param {string} deviceId - The device id.
	 * @param {boolean} connected - Whether the device is connected.
	 */
	async setDeviceConnection(deviceId, connected) {
		if (connected) {
			this.connectedDevices.add(deviceId);
		} else {
			this.connectedDevices.delete(deviceId);
		}
		await this.setState(`${deviceId}.info.connection`, connected, true);
		await this.setState(`${deviceId}.info.unreach`, !connected, true);
		await this.setState('info.connection', this.connectedDevices.size > 0, true);
		await this.setStateChangedAsync('info.connectedDevices', this.connectedDevices.size, true);

		// Notify on a real change of connection state, but not on the first
		// known state (so connecting at adapter start raises nothing).
		const prev = this.connKnown.get(deviceId);
		this.connKnown.set(deviceId, connected);
		if (prev !== undefined && prev !== connected) {
			const conn = this.conns.get(deviceId);
			if (conn) {
				this.emitNotification(conn, 'deviceConnection', connected ? 'deviceOnline' : 'deviceOffline');
			}
		}
	}

	/**
	 * Reduce a device key to a valid ioBroker object id leaf.
	 *
	 * @param {string} key - Raw device key.
	 * @returns {string} Sanitized leaf id.
	 */
	sanitizeLeaf(key) {
		const short = key.startsWith(deviceTypes.PREFIX) ? key.slice(deviceTypes.PREFIX.length) : key;
		return short.replace(/[^A-Za-z0-9_-]/g, '_');
	}

	/**
	 * Normalize an unknown error to a message string.
	 *
	 * @param {unknown} error - The caught value.
	 * @returns {string} A message.
	 */
	errMsg(error) {
		return error instanceof Error ? error.message : String(error);
	}

	/**
	 * Is called if a subscribed state changes.
	 *
	 * @param {string} id - State ID
	 * @param {ioBroker.State | null | undefined} state - State object
	 */
	onStateChange(id, state) {
		if (!state || state.ack) {
			return; // only react to user commands (ack=false)
		}
		const cooking = this.cookingMap.get(id);
		if (cooking) {
			this.onCookingCommand(id, cooking, state.val).catch(error =>
				this.log.warn(`[${cooking.deviceId}] ${cooking.leaf} failed: ${this.errMsg(error)}`),
			);
			return;
		}
		const target = this.writeMap.get(id);
		if (!target) {
			return;
		}
		if (target.value !== undefined && !state.val) {
			return; // a button only acts when it is pressed
		}
		const conn = this.conns.get(target.deviceId);
		if (!conn || !conn.client) {
			this.log.warn(`Cannot write ${id}: device ${target.deviceId} not connected`);
			return;
		}
		if (this.needsSmartControl(id) && conn.remoteControlOn === false) {
			this.log.warn(
				`[${target.deviceId}] cannot write ${target.key}: enable Smart Control (remote control) on the appliance first`,
			);
			return;
		}
		const value = target.value ?? state.val; // a button sends its own value
		const payload = deviceTypes.buildWriteBody(target.key, value, target.writeToken);
		conn.client
			.post(target.path, payload)
			.then(r => {
				if (r.code === RESPONSE_2_04 || r.code === RESPONSE_2_05) {
					this.log.debug(`[${target.deviceId}] wrote ${target.key}=${value} -> ${codeToString(r.code)}`);
					this.setState(id, { val: state.val, ack: true });
				} else {
					this.log.warn(
						`[${target.deviceId}] write ${target.key}=${value} rejected: ${codeToString(r.code)}`,
					);
				}
			})
			.catch(error => this.log.warn(`[${target.deviceId}] write ${target.key} failed: ${this.errMsg(error)}`));
	}

	/**
	 * Is called when adapter shuts down.
	 *
	 * @param {() => void} callback - Callback function
	 */
	onUnload(callback) {
		try {
			this.closing = true;
			for (const conn of this.conns.values()) {
				if (conn.reconnectTimer) {
					this.clearTimeout(conn.reconnectTimer);
					conn.reconnectTimer = undefined;
				}
				if (conn.pollTimer) {
					this.clearInterval(conn.pollTimer);
					conn.pollTimer = undefined;
				}
				this.clearTimeout(conn.startCheckTimer);
				if (conn.client) {
					conn.client.close();
					conn.client = null;
				}
				this.setState(`${conn.dev.id}.info.connection`, false, true);
				this.setState(`${conn.dev.id}.info.unreach`, true, true);
			}
			this.connectedDevices.clear();
			this.setState('info.connection', false, true);
			this.setState('info.connectedDevices', 0, true);
			callback();
		} catch {
			callback();
		}
	}
}

if (require.main !== module) {
	// Export the constructor in compact mode
	/**
	 * @param {Partial<utils.AdapterOptions>} [options] - Adapter options
	 */
	module.exports = options => new SmartthingsLocal(options);
} else {
	// otherwise start the instance directly
	new SmartthingsLocal();
}
