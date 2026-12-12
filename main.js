'use strict';

/*
 * ioBroker adapter: smartthings-local
 * Local control of Samsung SmartThings home appliances via OCF (CoAP over
 * TLS/TCP), without the SmartThings cloud. See lib/ocfTcpClient.js for the
 * protocol and lib/deviceTypes.js for the per-device resource maps.
 */

const utils = require('@iobroker/adapter-core');
const { OcfTcpClient, RESPONSE_2_05, RESPONSE_2_04, codeToString } = require('./lib/ocfTcpClient');
const cert = require('./lib/cert');
const deviceTypes = require('./lib/deviceTypes');

const DEFAULT_UUID = 'ab0b0ac4-aae9-4958-a04d-8ec36fe1b2f9';

class SmartthingsLocal extends utils.Adapter {
	/**
	 * @param {Partial<utils.AdapterOptions>} [options] - Adapter options
	 */
	constructor(options) {
		super({
			...options,
			name: 'smartthings-local',
		});

		/** @type {OcfTcpClient | null} */
		this.client = null;
		/** @type {ioBroker.Timeout | undefined} */
		this.reconnectTimer = undefined;
		this.closing = false;
		/** @type {Buffer | null} */
		this.clientCert = null;
		/** @type {Buffer | null} */
		this.clientKey = null;
		/** @type {import('./lib/deviceTypes').DeviceTypeDef | null} */
		this.deviceType = null;

		/** stateId (with namespace) -> { path, key } for writable states */
		this.writeMap = new Map();
		/** resource path -> resource definition, for observe notifications */
		this.resourceByPath = new Map();

		this.on('ready', this.onReady.bind(this));
		this.on('stateChange', this.onStateChange.bind(this));
		this.on('unload', this.onUnload.bind(this));
	}

	/**
	 * Is called when databases are connected and adapter received configuration.
	 */
	async onReady() {
		await this.setState('info.connection', false, true);

		const host = (this.config.host || '').trim();
		const uuid = (this.config.uuid || '').trim() || DEFAULT_UUID;
		if (!host) {
			this.log.error('No device IP address configured. Please set the host in the instance settings.');
			return;
		}

		// Prepare (or generate once) the self-signed client certificate.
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
			return;
		}

		this.subscribeStates('*');
		this.connect();
	}

	/** Open a connection to the appliance. */
	connect() {
		if (this.closing) {
			return;
		}
		const host = (this.config.host || '').trim();
		const port = this.config.port || 49154;
		this.log.info(`Connecting to ${host}:${port} ...`);

		const client = new OcfTcpClient({
			host,
			port,
			cert: /** @type {Buffer} */ (this.clientCert),
			key: /** @type {Buffer} */ (this.clientKey),
			// Use the adapter's managed timers so pending request/observe
			// timeouts are cleared automatically when the adapter unloads.
			setTimeout: (cb, ms) => this.setTimeout(cb, ms),
			clearTimeout: handle => this.clearTimeout(handle),
		});
		this.client = client;

		client.on('ready', () => {
			this.onConnected().catch(error => {
				this.log.warn(`Setup after connect failed: ${this.errMsg(error)}`);
				this.scheduleReconnect();
			});
		});
		client.on('notify', (path, data) => this.onNotify(path, data));
		client.on('error', error => {
			this.log.warn(`Connection error: ${this.errMsg(error)}`);
			this.scheduleReconnect();
		});
		client.on('close', () => {
			this.log.warn('Connection closed');
			this.setState('info.connection', false, true);
			this.scheduleReconnect();
		});

		client.connect();
	}

	/** Tear down the current connection and schedule a reconnect. */
	scheduleReconnect() {
		if (this.closing) {
			return;
		}
		if (this.client) {
			this.client.close();
			this.client = null;
		}
		if (this.reconnectTimer) {
			return;
		}
		const seconds = this.config.reconnectInterval || 15;
		this.reconnectTimer = this.setTimeout(() => {
			this.reconnectTimer = undefined;
			this.connect();
		}, seconds * 1000);
	}

	/** Runs once the TLS handshake and CSM exchange completed. */
	async onConnected() {
		if (!this.client) {
			return;
		}
		// Read device and platform info.
		const d = await this.client.get('oic/d');
		const p = await this.client.get('oic/p');
		const dInfo = /** @type {any} */ (d.data) || {};
		const pInfo = /** @type {any} */ (p.data) || {};

		this.deviceType = deviceTypes.fromDeviceRt(dInfo.rt);

		await this.ensureChannel('info', 'Information');
		await this.setInfoState('deviceName', 'Device name', dInfo.n);
		await this.setInfoState('deviceId', 'Device id', dInfo.di);
		await this.setInfoState('model', 'Model', pInfo.mnmo);
		await this.setInfoState('manufacturer', 'Manufacturer', pInfo.mnmn);
		await this.setInfoState('firmwareVersion', 'Firmware version', pInfo.mnfv);

		if (!this.deviceType) {
			this.log.warn(
				`Unknown device type (rt=${JSON.stringify(dInfo.rt)}). Only device information is available. ` +
					`Please report this device so a resource map can be added.`,
			);
		} else {
			this.log.info(`Connected to ${dInfo.n || this.deviceType.name} (type ${this.deviceType.id})`);
		}

		await this.setState('info.connection', true, true);
		await this.setupResources();
	}

	/** Read, create objects for and observe all mapped resources. */
	async setupResources() {
		this.writeMap.clear();
		this.resourceByPath.clear();
		if (!this.deviceType || !this.client) {
			return;
		}
		for (const res of this.deviceType.resources) {
			let r;
			try {
				r = await this.client.get(res.path);
			} catch (error) {
				this.log.debug(`Resource /${res.path} not read: ${this.errMsg(error)}`);
				continue;
			}
			if (r.code !== RESPONSE_2_05 || !r.data || typeof r.data !== 'object') {
				this.log.debug(`Resource /${res.path} -> ${codeToString(r.code)} (skipped)`);
				continue;
			}
			this.resourceByPath.set(res.path, res);
			await this.ensureChannel(res.channel, res.channel);
			await this.applyResource(res, /** @type {Record<string, any>} */ (r.data), true);
			try {
				await this.client.observe(res.path);
			} catch (error) {
				this.log.debug(`Could not observe /${res.path}: ${this.errMsg(error)}`);
			}
		}
	}

	/**
	 * Handle an OBSERVE notification: update (and if needed create) states.
	 *
	 * @param {string} path - Resource path the notification is for.
	 * @param {unknown} data - Decoded CBOR representation (may be partial).
	 */
	onNotify(path, data) {
		const res = this.resourceByPath.get(path);
		if (!res || !data || typeof data !== 'object') {
			return;
		}
		this.applyResource(res, /** @type {Record<string, any>} */ (data), true).catch(error =>
			this.log.debug(`Apply notification for /${path} failed: ${this.errMsg(error)}`),
		);
	}

	/**
	 * Create/update ioBroker states from a resource representation.
	 *
	 * @param {import('./lib/deviceTypes').ResourceDef} res - Resource definition.
	 * @param {Record<string, any>} data - Decoded representation.
	 * @param {boolean} createObjects - Whether to create missing objects.
	 */
	async applyResource(res, data, createObjects) {
		for (const [key, value] of Object.entries(data)) {
			if (key === 'rt' || key === 'if' || key === 'n') {
				continue; // OCF meta keys
			}
			const meta = res.props ? res.props[key] : undefined;
			const leaf = meta ? meta.id : this.sanitizeLeaf(key);
			const stateId = `${res.channel}.${leaf}`;
			const isObject = value !== null && typeof value === 'object';

			if (createObjects) {
				/** @type {ioBroker.StateCommon} */
				const common = meta
					? {
							name: meta.id,
							type: /** @type {ioBroker.CommonType} */ (meta.type === 'mixed' ? 'mixed' : meta.type),
							role: meta.role,
							read: true,
							write: !!meta.write,
						}
					: {
							name: leaf,
							type: 'string',
							role: isObject ? 'json' : 'text',
							read: true,
							write: false,
						};
				if (meta && meta.unit) {
					common.unit = meta.unit;
				}
				if (meta && meta.write && meta.supported && Array.isArray(data[meta.supported])) {
					/** @type {Record<string, string>} */
					const states = {};
					for (const v of data[meta.supported]) {
						states[String(v)] = String(v);
					}
					common.states = states;
				}
				await this.setObjectNotExistsAsync(stateId, { type: 'state', common, native: {} });
				if (meta && meta.write) {
					this.writeMap.set(`${this.namespace}.${stateId}`, { path: res.path, key });
				}
			}

			await this.writeValue(stateId, meta, value);
		}
	}

	/**
	 * Write a value to a state, converting type and encoding objects as JSON.
	 *
	 * @param {string} stateId - Target state id.
	 * @param {import('./lib/deviceTypes').PropMeta | undefined} meta - Property metadata.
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
	 * Ensure a channel object exists.
	 *
	 * @param {string} id - Channel id.
	 * @param {string} name - Channel name.
	 */
	async ensureChannel(id, name) {
		await this.setObjectNotExistsAsync(id, {
			type: 'channel',
			common: { name },
			native: {},
		});
	}

	/**
	 * Create (if needed) and set a read-only string state under the info channel.
	 *
	 * @param {string} id - Leaf id under "info".
	 * @param {string} name - State name.
	 * @param {unknown} value - Value to set.
	 */
	async setInfoState(id, name, value) {
		await this.setObjectNotExistsAsync(`info.${id}`, {
			type: 'state',
			common: { name, type: 'string', role: 'text', read: true, write: false },
			native: {},
		});
		await this.setState(`info.${id}`, {
			val: value === undefined || value === null ? null : String(value),
			ack: true,
		});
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
		const target = this.writeMap.get(id);
		if (!target) {
			return;
		}
		if (!this.client) {
			this.log.warn(`Cannot write ${id}: not connected`);
			return;
		}
		const payload = { [target.key]: String(state.val) };
		this.client
			.post(target.path, payload)
			.then(r => {
				if (r.code === RESPONSE_2_04 || r.code === RESPONSE_2_05) {
					this.log.debug(`Wrote ${target.key}=${state.val} -> ${codeToString(r.code)}`);
					this.setState(id, { val: state.val, ack: true });
				} else {
					this.log.warn(`Write ${target.key}=${state.val} rejected: ${codeToString(r.code)}`);
				}
			})
			.catch(error => this.log.warn(`Write ${target.key} failed: ${this.errMsg(error)}`));
	}

	/**
	 * Is called when adapter shuts down.
	 *
	 * @param {() => void} callback - Callback function
	 */
	onUnload(callback) {
		try {
			this.closing = true;
			if (this.reconnectTimer) {
				this.clearTimeout(this.reconnectTimer);
				this.reconnectTimer = undefined;
			}
			if (this.client) {
				this.client.close();
				this.client = null;
			}
			this.setState('info.connection', false, true);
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
