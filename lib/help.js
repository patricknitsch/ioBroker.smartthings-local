'use strict';

/**
 * Answer to the message "help" (common.supportedMessages.help): what agents such as pi-agent (tool adapter_help)
 * need to know to read and control this instance through its states. It only reads.
 *
 * @param {string} namespace instance, e.g. smartthings-local.0
 * @param {{ reconnectInterval?: number|string }} [config] instance settings
 * @returns {{ help: string, commands: { command: string, write: boolean }[] }} answer of the message
 */
function getAdapterHelp(namespace, config = {}) {
	const reconnect = Number(config.reconnectInterval) > 0 ? Number(config.reconnectInterval) : 15;
	return {
		commands: [
			{ command: 'help', write: false },
			{ command: 'getHealth', write: false },
			{ command: 'getStateUsages', write: false },
			{ command: 'getWashers', write: false },
		],
		help: `ioBroker.smartthings-local reads and controls Samsung SmartThings home appliances (washers, dishwashers and ovens)
directly on the local network over their OCF interface (CoAP over TLS or DTLS, client certificate). There is no cloud:
every value comes from the appliance and every control goes to it.

Commands (sendTo ${namespace})
- help {}: this text; answer { help, commands }, commands lists { command, write } entries.
- getHealth {lang?}: what is wrong that only the adapter knows (no appliance configured, no client certificate,
  connected appliances of an unknown type or with an active fault); answer [{ check, severity, title, message, ... }],
  empty when all is well. Admin asks it for the page "System health".
- getStateUsages {ids?, lang?}: foreign states the settings use (the Synology Chat state of the notifications);
  answer { version: 1, usages: [{ id, access, where, link }] }. Admin asks it for the objects tab.
- getWashers and the Device Manager messages (dm:*): for the settings, not for agents.
Read and control the appliances through the states below.

Finding an appliance
- One instance can manage several appliances, each configured as a row (name, IP address or hostname, port,
  protocol).
- Each appliance is a device object ${namespace}.<device>, where <device> is derived from the configured name
  (or the host when no name is set). Its common.name is that name or host; native.host and native.port hold the
  address.
- ${namespace}.info.connection is true while at least one appliance is connected,
  ${namespace}.info.connectedDevices counts them. <device>.info.connection tells whether that appliance is
  connected, <device>.info.unreach is the opposite. <device>.info has deviceName, deviceId, model, manufacturer and
  firmwareVersion read from the appliance.

Live updates
- The adapter registers OCF Observe on every resource, so the appliance pushes each change and the matching state is
  updated at once (ack true). There is no poll interval. On connection loss the adapter reconnects after
  ${reconnect} s and re-reads every resource.

States are grouped under <device>.<group>.<channel>.<state> with the groups sensors, config, control and diagnostics.

Read-only states (washer)
- <device>.sensors.operationalState: state (e.g. run/pause/stop), remainingTime, progressPercentage (%), progress,
  delayEndTime. remainingMinutes and delayEndMinutes hold the times as a number (minutes).
- <device>.sensors.kidsLock.kidsLock.
- <device>.sensors.energy.instantaneousPower (W, null when not measured) and cumulativePower (Wh).
- <device>.diagnostics.course and <device>.diagnostics.information hold the raw course/information data as JSON.

Writable states (washer, write with ack false)
- <device>.control.operation.start, pause and stop: write true. Also for dishwashers. Only sent while
  <device>.diagnostics.remoteControl.value is true.
- <device>.sensors.power.power: On or Off, to switch the appliance on or off.
- <device>.config.washer.waterTemperature, <device>.config.washer.spinLevel, <device>.config.washer.rinseCycles.
  Setting one sends the value to the appliance (CoAP POST); on success the state is confirmed with ack true. The
  state's states list holds exactly the values the appliance reported as allowed, so set one of those.

Dishwasher
- Read-only: <device>.sensors.operationalState (remainingTime, progressPercentage, progress, delayStartTime;
  remainingMinutes and delayStartMinutes as a number),
  <device>.sensors.kidsLock.kidsLock, <device>.sensors.energy, <device>.sensors.water.cumulativeWater (ml),
  <device>.control.course (autoDoorRelease, sound).
- Writable with ack false: <device>.config.dishwasher.sanitize, speedBooster, selectedZone and rinseLevel; the state's
  states list holds the allowed values.
- <device>.control.course.program: the program as code, the states list names the codes. Writable with ack false on
  known models (common.write is true), otherwise select the program at the appliance.
- <device>.sensors.operationalState.state, write with ack false: Run starts, Pause pauses, Ready stops.
- Program, start, pause and stop, on models that require it the settings too, are only sent while
  <device>.diagnostics.remoteControl.value is true; it can only be switched on at the appliance.

Oven
- Start only when the user explicitly asks for it: it heats. <device>.control.cooking.mode (states list), temperature
  (°C) and duration (minutes) are kept for the next start; then write true to <device>.control.cooking.start. It is
  refused, with the reason in the log, unless starting is allowed in the instance settings, remote control is on, the
  door is closed and the oven is idle.
- <device>.control.cooking.stop, write true: stops the oven.
- Writable with ack false: <device>.sensors.mode.lamp and <device>.sensors.mode.sound.
- Read-only: <device>.sensors.operationalState (state, operationTime, remainingTime, progressPercentage),
  <device>.sensors.temperature (desired, current in °C), <device>.sensors.mode (mode, supportedModes, lamp, sound),
  <device>.sensors.door.openState, <device>.sensors.power.power, <device>.sensors.kidsLock.kidsLock.

How to act
- Match the appliance by common.name and check <device>.info.connection before writing.
- The appliance accepts a value only in a suitable mode (e.g. not while a program runs). A rejected write is logged
  and the state is not confirmed, so do not repeat it in a loop.
- An appliance whose type is not yet supported connects but exposes only the info states, no functional states.
`,
	};
}

module.exports = { getAdapterHelp };
