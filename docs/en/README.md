# SmartThings Local Adapter -- Documentation

## Table of Contents

1. [How it works](#1-how-it-works)
2. [Requirements](#2-requirements)
3. [Finding the device address](#3-finding-the-device-address)
4. [Configuration](#4-configuration)
5. [Objects and states](#5-objects-and-states)
6. [Live updates](#6-live-updates)
7. [Writing values](#7-writing-values)
8. [Supported devices](#8-supported-devices)
9. [Adding a new device type](#9-adding-a-new-device-type)
10. [The client certificate](#10-the-client-certificate)
11. [Troubleshooting](#11-troubleshooting)
12. [MCP and agent help](#12-mcp-and-agent-help)
13. [Device Manager](#13-device-manager)
14. [Dashboard card (web component)](#14-dashboard-card-web-component)
15. [Notifications](#15-notifications)
16. [System health of admin](#16-system-health-of-admin)
17. [Where states are used](#17-where-states-are-used)

---

## 1. How it works

Samsung home appliances that are connected to SmartThings also expose a **local**
interface on your network. This adapter talks to the appliance directly over
that interface and does **not** use the SmartThings cloud.

Technically the appliance speaks OCF (Open Connectivity Foundation) resources
over CoAP, framed per RFC 8323 (CoAP over TCP), inside a TLS 1.2 connection that
is authenticated by a client certificate. Many appliances offer CoAP over UDP
(RFC 7252) with DTLS 1.2 instead; the adapter supports both.
Values are encoded as CBOR. The adapter

- reads the device information and the functional resources,
- subscribes to **OCF Observe** so changes are pushed live (no polling), and
- writes selected settings back to the device.

Once the appliance is on your Wi-Fi, no internet connection and no SmartThings
account are needed for this adapter to work.

A single adapter instance can manage several appliances at once: you add them as
a list of devices in the settings.

---

## 2. Requirements

- ioBroker with `js-controller` 8.0.2 or newer and `admin` 8.4.0 or newer.
- The appliance must be connected to your Wi-Fi. This initial setup is done once
  with the SmartThings mobile app; afterwards the cloud is no longer required.
- ioBroker and the appliance must be on the same local network, and the OCF
  port of the appliance (default `49154`) must be reachable over TCP or UDP. With
  UDP, port `5683` should be reachable too: there the adapter asks for the port.

---

## 3. Finding the device address

The adapter needs the address of each appliance. You can use an **IP address** or
a **hostname**:

- Open your router's device list and look for the Samsung appliance, or
- use the SmartThings app, or a network scanner, to find its IP.

It is strongly recommended to give the appliance a **static IP / DHCP
reservation** in your router (or use a stable hostname), so the address does not
change after a reboot.

---

## 4. Configuration

Open the adapter instance settings. They are split into a **General** tab (the
devices and the settings below) and a **Notifications** tab (see
[section 15](#15-notifications)). Under **Devices** you manage a list of
appliances; use the **+** button to add a row for each device:

| Column                     | Description                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Active**                 | Whether this device should be connected. Default on.                                                       |
| **Name**                   | Friendly name. It also becomes the object id for this device (see below). If left empty, the host is used. |
| **IP address or hostname** | Address of the appliance on your local network.                                                            |
| **Port**                   | OCF port of the device. Default `49154`. With UDP/DTLS the adapter first asks the device for its port.     |
| **Protocol**               | `Automatic` tries TCP/TLS first, then UDP/DTLS. Choose one of them to use only that.                       |

The following settings apply to all devices:

| Setting                              | Description                                                                                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reconnect interval (s)**           | Seconds to wait before reconnecting after a connection loss.                                                                                                                                          |
| **Allow starting ovens** | Off by default. When on, an oven can be started remotely, also by scripts and voice assistants. Only use this while someone is at home. |
| **OCF client UUID** (advanced)       | Identity that is sent to the devices in the client certificate. Leave this at the default unless you have a specific reason to change it.                                                             |
| **Log all device resources (debug)** | When on, the raw OCF resources of each device are written to the log once after connecting. Use this to report an unsupported device (see [section 8](#8-supported-devices)), then turn it off again. |

Save and start the instance. The green/red connection indicator
(`info.connection`) is on while at least one device is connected; each device
also has its own `<device>.info.connection`.

---

## 5. Objects and states

Each device gets its own object tree below a node named after the device
(the **Name** from the settings, sanitized to a valid id; the host is used when
no name is given). Under that node:

- `info` – device information (`deviceName`, `deviceId`, `model`, `manufacturer`,
  `firmwareVersion`), the per-device `info.connection` indicator and
  `info.unreach` (true while the device is not reachable),
- one channel per functional resource of the appliance.

At instance level, `info.connection` is on while at least one device is
connected.

Each channel sits under a group folder (`sensors`, `config`, `control`,
`diagnostics`), so states are addressed as `<device>.<group>.<channel>.<state>`.
For a washer, for example, the channels below `<device>` are:

| Channel                               | Example states                                              |
| ------------------------------------- | ----------------------------------------------------------- |
| `sensors.operationalState`            | `state` (writable: start/pause/stop), `progress`, `progressPercentage`, `remainingTime`, `remainingMinutes`, `delayEndMinutes` (minutes as a number) |
| `control.operation`                   | `start`, `pause`, `stop` (buttons)                          |
| `control.course`                      | `program` (program selection, writable); on some appliances `bubbleSoak`, `preWash`, `intensive`, `extraRinse`, `quickDrive` (special functions, writable) |
| `config.washer`                       | `waterTemperature`, `spinLevel`, `rinseCycles` (writable)   |
| `sensors.kidsLock`                    | `kidsLock`                                                  |
| `sensors.drumClean`                   | `drumCleanRemaining` (wash cycles until the next recommended drum clean), `drumCleanLastCleaned` (time of the last drum clean) – only on appliances that report them |
| `sensors.power`                       | `power` (`On`/`Off`; writable when the model supports it)   |
| `sensors.energy`                      | `instantaneousPower` (W; empty when the model does not measure it), `cumulativePower` (Wh) |
| `diagnostics.remoteControl`           | `value` – Smart Control on/off (read-only)                  |
| `diagnostics.alarms`                  | `items` – active faults (when present)                      |
| `diagnostics.information`             | raw information data                                        |

For a dishwasher, `control.operation`, `sensors.operationalState` (with
`delayStartMinutes` instead of `delayEndMinutes`), `sensors.kidsLock`,
`sensors.power`, `sensors.energy` and the `diagnostics` channels are the same. In addition:

| Channel             | Example states                                                                 |
| ------------------- | ------------------------------------------------------------------------------ |
| `config.dishwasher` | `sanitize`, `speedBooster`, `selectedZone`, `rinseLevel` (writable)            |
| `control.course`    | `program` (code of the program; with names and writable on the DW8700B series, e.g. DW60BG750), `autoDoorRelease`, `sound` (read-only) |
| `sensors.water`     | `cumulativeWater` (ml)                                                         |

The program, and on models that require it also the four settings, are only sent
while Smart Control is switched on at the appliance.

**Starting an oven** must first be allowed in the instance settings ("Allow starting
ovens"). Choose `mode`, `temperature` (°C) and `duration` (minutes) under
`control.cooking`; they are only kept for the next start, nothing is sent yet. Then set
`control.cooking.start` to `true`. The adapter sends the start only when remote control is
on, the door is closed, the oven is idle and the values are within the limits the oven
reports for the mode; otherwise the log says what is missing. `control.cooking.stop` stops
the oven at any time. `sensors.mode.lamp` and `sensors.mode.sound` can be switched as well.
Pausing and changing a running program are not supported. Starting has not been confirmed
on a real oven with this adapter yet: stay at the oven when you try it.

An oven reports no program phase, so there are no
notifications about the start and the end. Its sensor channels are `sensors.operationalState`,
`sensors.temperature` (`desired`, `current`), `sensors.mode` (`mode`, `supportedModes`,
`lamp`, `sound`), `sensors.door` (`openState`), `sensors.power`, `sensors.kidsLock` and the
`diagnostics` channels.

So a writable state is addressed as `<device>.config.washer.waterTemperature`.

States that the adapter does not have specific metadata for are still created
read-only: plain values as role `text`, structured data as role `json`.

---

## 6. Live updates

The adapter registers an **OCF Observe** on every resource it reads. The
appliance then pushes a notification whenever a value changes, and the adapter
updates the corresponding state immediately (with `ack = true`). There is no
polling interval to configure.

A few resources are not pushed via Observe – among them Smart Control
(`diagnostics.remoteControl.value`). Those are re-read periodically so their
state follows changes made on the appliance.

If the connection drops, the adapter waits for the configured reconnect interval
and connects again, re-reading and re-observing all resources.

---

## 7. Writing values

To **start**, **pause** and **stop** a washer or dishwasher, write `true` to the
buttons `start`, `pause` and `stop` below `control.operation`.

Writable states (for a washer: `sensors.operationalState.state` to **start**
(`Run`), **pause** (`Pause`) and **stop** (`Ready`), `control.course.program` to
pick the **program**, plus `waterTemperature`, `spinLevel`, `rinseCycles`) can be
set like any other ioBroker state. When you set such a state, the adapter sends
the new value to the appliance (CoAP POST); on success it confirms the state with
`ack = true`.

> **Smart Control (remote control):** the appliance accepts start, pause, stop
> **and the special functions** only while remote control ("Smart Control") is
> enabled. When it is off, the adapter logs a hint and does not send the command.
> The current status is shown in `diagnostics.remoteControl.value`; that state is
> **read-only**: Smart Control cannot be turned on over the network (a write is
> acknowledged by the appliance but ignored), it has to be enabled **on the
> appliance itself**.

> **Power (`power`):** some models ignore a write to `power` (they report
> `isModelSettingPowerOnOff: false`). When the adapter detects this, it keeps
> `sensors.power.power` read-only and only shows the state; otherwise `On`/`Off`
> switches the appliance on and off.

> **Special functions (`bubbleSoak`, `preWash`, `intensive`, `extraRinse`,
> `quickDrive`):** Bubble Soak, Pre-wash, Intensive, Extra rinse and QuickDrive
> are created only when the appliance reports them. Like start/pause/stop they are
> accepted only while Smart Control is enabled, and the appliance accepts turning
> one on only when the selected program supports it – otherwise the write is
> rejected and logged.

For settings with a fixed set of allowed values, the adapter fills the state's
`states` list from the appliance's own "supported values" resource, so clients
can offer a dropdown with exactly the values the appliance accepts.

> Only values the appliance actually accepts in its current mode can be written.
> A rejected write is logged and the state is not confirmed.

---

## 8. Supported devices

The adapter needs a resource map for each appliance family. Currently supported:

| Device type | OCF type       |
| ----------- | -------------- |
| Washer      | `oic.d.washer` |
| Dishwasher  | `oic.d.dishwasher` |
| Oven | `oic.d.oven` |

If your appliance is not recognized, the adapter still connects and exposes the
device information, but no functional states. Please send a **device report**, so
that support can be added:

1. Switch the appliance on and wait until it is connected.
2. In the [Device Manager](#13-device-manager), click **Create device report** on
   the card of the appliance. The adapter reads everything the appliance offers;
   it only reads and changes nothing. This can take up to two minutes.
3. Click **Copy** and paste the text into the
   [device report form](https://github.com/patricknitsch/ioBroker.smartthings-local/issues/new?template=device_report.yml).

Serial numbers, network and account data are removed from the report. Please look
through the text anyway, the issue is public. A bot checks the report and answers
in the issue, e.g. when it is incomplete.

If the adapter does not connect at all, use the same form and choose "No" for the
connection. Appliances that offer only the older interface on port 8888, or that
require a pre-shared key instead of a certificate, are not supported yet.

---

## 9. Adding a new device type

Device types live modularly in the `lib/deviceTypes/` folder: one module per
appliance family. Shared building blocks are in `lib/deviceTypes/shared.js`
(prefix, groups, write/read helpers and the `PropMeta`, `ResourceDef`,
`DeviceTypeDef` typedefs); `lib/deviceTypes/index.js` is the registry that
collects the modules and resolves the OCF device type to its definition.
Adding a device is thus **one new file plus one line**.

**1. Read the device.** Connect the device once; its `/oic/d` reports the
OCF device type in `rt` (e.g. `oic.d.washer`). The device report (see
[section 8](#8-supported-devices)) reveals the paths and property keys.

**2. Add a device module.** Create `lib/deviceTypes/<type>.js` (e.g.
`dryer.js`) exporting a `DeviceTypeDef`. It lists:

- `rt`: the OCF device types the module answers to (an array);
- `resources`: for each functional resource the OCF path (`/<name>/vs/0`),
  the ioBroker channel, the group (`sensors`, `config`, `control`,
  `diagnostics`) and — optionally — the per-property metadata (`PropMeta`:
  role, type, whether writable, the companion `supported*` list or static
  `states`, a `writeToken`/`readToken` for values that ride as a token in an
  options array).

`lib/deviceTypes/washer.js` serves as a template.

**3. Register the module.** In `lib/deviceTypes/index.js` import the module
at the top and add it to the `DEVICES` list. The OCF-type → definition
lookup is built automatically from each module's `rt` field; no separate
table is needed.

**4. Add a unit test.** Next to the module add `lib/deviceTypes/<type>.test.js`
(see `washer.test.js`) asserting the definition.

The property keys reported by the device use the prefix `x.com.samsung.da.`,
which is stripped for the ioBroker state id.

---

## 10. The client certificate

On first start the adapter generates a self-signed client certificate and stores
it in the instance data directory (`client.key` / `client.pem`). The appliance
accepts this certificate and grants local access; the identity is the OCF UUID
from the settings. The certificate is reused on later starts.

---

## 11. Troubleshooting

- **`info.connection` stays red / "No devices configured":** add at least one
  device and check its address and port, and that the appliance is reachable on
  the network.
- **Connects, but a device shows only `info` states:** the device type is not yet
  supported (see [section 8](#8-supported-devices)); please report the device.
- **A write has no effect:** the appliance may not accept that value in its
  current state (e.g. while a program is running). Check the adapter log.
- **Connection drops repeatedly:** give the appliance a static IP and check for
  Wi-Fi reception issues; the adapter reconnects automatically.

---

## 12. MCP and agent help

The adapter answers the message `help` (`common.supportedMessages.help`). Agents
such as [pi-agent](https://github.com/sadam6752-tech/ioBroker.pi-agent#commands-to-other-adapters)
read it with their tool `adapter_help` and learn how the devices appear in the
object tree, which states they can read and write, and what to be careful with.
The command only reads.

```javascript
sendTo('smartthings-local.0', 'help', {}, response => log(response.help));
```

The answer contains the text `help` and the list `commands` (`help`, `getHealth`,
`getStateUsages` and `getWashers`, all with `write: false`). The appliances are controlled through their
writable states (e.g. `<device>.config.washer.waterTemperature`) with `ack: false`.

---

## 13. Device Manager

In ioBroker Admin, open the adapter instance and switch to the **Device Manager**
tab. Each configured appliance appears as a compact card with:

- its **connection status**: the appliance icon carries a small online/offline
  badge (green when connected, grey when not), and the card turns red when the
  appliance is offline,
- **live indicators** for the current values, including **Smart Control**, state,
  power, progress, remaining time, water temperature, spin level, rinse cycles and
  child lock,
- actions to **start/pause/stop**; the colours show the state: Start is green when
  it can run and red otherwise, Pause is blue, Stop is red. Start, pause and stop
  work only while Smart Control is on,
- a **Smart Control** icon (green on, red off): a click shows the status; it is
  read-only, Smart Control has to be enabled on the appliance itself,
- a **General functions** action: a dialog with a select each for program, water
  temperature, spin level and rinse cycles (only the values the appliance reported
  as allowed); **power on/off** appears as its own icon when the model supports it,
- a **Special functions** action (only when the appliance reports them): a dialog
  with one toggle each for Bubble Soak, Pre-wash, Intensive, Extra rinse and
  QuickDrive; like start/pause/stop they need Smart Control on,
- a **Create device report** action: reads all data of the appliance for an issue
  on GitHub (see [section 8](#8-supported-devices)),
- a **Rename** action, and a **More** button with a compact list of all device
  information.

The cards follow the device live, because the indicators read the states
directly. Writing a setting here is the same as setting the corresponding state
with `ack: false`.

---

## 14. Dashboard card (web component)

The adapter ships a **Washer** web component that can be placed as a card in the
Admin dashboard (and other hosts that embed web components). It looks like the
tiles of devices and shows the same as the Device Manager card:

- name, state, program and **status icons** (Smart Control, power, child lock); the
  remaining time as the big value (or the state while nothing runs) and a progress
  bar at the bottom. The tile is tinted while a program runs and red while the
  appliance is disconnected,
- the current **values** (state, power, remaining time, progress, water
  temperature, spin level),
- buttons to **start/pause/stop** (colours as in the Device Manager) and a
  **Smart Control** icon (green on, red off) with a status hint, a **General
  functions** icon with a dialog for program, water temperature, spin level and
  rinse cycles, a **Special functions** icon (when the appliance reports them)
  with a dialog for Bubble Soak, Pre-wash, Intensive, Extra rinse and QuickDrive,
  plus a **Rename** action,
- **details** (click on the tile) with all device information; they also show the drum-clean
  maintenance readings (due in … wash cycles, last cleaned) when the appliance
  reports them.

| Size | Layout |
|---|---|
| 1×1 | symbol, status icons, big value, name, status; the history as a pale line behind them |
| 2×½ | all in one line |
| 2×1 | also the values and functions |
| 1×2, 2×2 | also a chart with axes (without a history the values get the room) |
| Height by content | in hosts that support `autoHeight` |

A click on the tile opens the details: functions, all values and the history of every number (1 h to 7 days, with paging), below them the device information.
The history comes from the default history adapter of ioBroker (system settings). If it does not record the state, there is no line.

The appliance does not report its power reliably. If it is plugged into a metering socket,
choose the power of the socket as **Other state for the history** in the settings.

In the card settings, choose the **Instance**; the **Appliance** may be left
empty, in which case the first appliance of the instance is shown. The writing
actions are disabled while the appliance is disconnected.

---

## 15. Notifications

The adapter reports important events through the **ioBroker notification system**.
Such notifications show up in the admin UI and are forwarded by a configured
messaging adapter (e.g. Telegram, Pushover, e-mail), provided one is set up to
forward them.

Reported events:

| Event | When | Severity |
|---|---|---|
| **Program started** | the progress leaves idle (includes the runtime) | info |
| **Program finished** | the device progress reaches "Finish" | info |
| **Error or fault** | the device reports an alarm (`/alarms/vs/0`), except the hints of a dishwasher (salt or rinse aid empty, door open) | alert |
| **Device offline/online** | the connection to the device drops or comes back | info |
| **Child lock** | the child-lock value changes | info |

Each category can be turned on or off individually in the instance settings under
**Notifications** (default: all on). Connecting a device raises no notification
for its initial state; only subsequent changes are reported.

The option **Use the ioBroker notification system** (default: on) makes that path
optional. When it is off, the selected events are only sent to the messaging
providers chosen below (if enabled), not to the ioBroker notification system.

### Choosing a provider

In addition to the ioBroker notification system, the adapter can send the same
messages **directly to a messaging adapter**. In the settings, under
**Notification providers**, turn on **Enable notifications** and tick the
providers you want (Telegram, Pushover, WhatsApp, Email, Signal, Matrix, Synology
Chat).

Each provider has an **instance** selector. Leave it empty and the adapter picks
the first running instance of that adapter automatically – no instance number
required. Choosing it explicitly is useful above all when **several instances** of
a messaging adapter run and the messages should go to a specific one. Optional
fields (e.g. Telegram user/chat ID, email recipient, Synology Chat channel) are
included when set.

---

## 16. System health of admin

The adapter answers the message `getHealth` (`common.supportedMessages.health`).
Admin asks it during its deep check, shows the findings on the page "System
health" and reports an error as an ioBroker notification. The answer only holds
what admin cannot see itself and is built from what the adapter already knows,
without a request to an appliance. Appliances without connection
(`<device>.info.connection`) are reported by admin.

| Check | Severity | When |
| --- | --- | --- |
| `noDevices` | error | No appliance is configured |
| `certificateFailed` | error | The client certificate could not be created or read |
| `unsupportedDevice` | warning | A connected appliance has an unknown type (one finding per appliance, link to the issues) |
| `deviceFault` | error | A connected appliance reports an active fault in `/alarms/vs/0` (one finding per appliance) |

A finding disappears as soon as the condition is over.

```javascript
sendTo('smartthings-local.0', 'getHealth', { lang: 'en' }, findings => log(JSON.stringify(findings)));
```

## 17. Where states are used

The adapter answers the message `getStateUsages`
(`common.supportedMessages.stateUsages`) for the objects tab of admin ("Used
in"). The only foreign state of the settings is the `message` state of the
Synology Chat instance of the notifications (`<instance>.<channel>.message`,
without a channel `<instance>.#.message`), reported when the instance is set.
While the adapter is stopped, js-controller 8.0.1 or newer gives the same answer
with `lib/stateUsagesCollector.js` (`common.stateUsagesCollector`).
