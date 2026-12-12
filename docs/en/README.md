# SmartThings Local Adapter -- Documentation

## Table of Contents

1. [How it works](#1-how-it-works)
2. [Requirements](#2-requirements)
3. [Finding the device IP address](#3-finding-the-device-ip-address)
4. [Configuration](#4-configuration)
5. [Objects and states](#5-objects-and-states)
6. [Live updates](#6-live-updates)
7. [Writing values](#7-writing-values)
8. [Supported devices](#8-supported-devices)
9. [Adding a new device type](#9-adding-a-new-device-type)
10. [The client certificate](#10-the-client-certificate)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. How it works

Samsung home appliances that are connected to SmartThings also expose a **local**
interface on your network. This adapter talks to the appliance directly over
that interface and does **not** use the SmartThings cloud.

Technically the appliance speaks OCF (Open Connectivity Foundation) resources
over CoAP, framed per RFC 8323 (CoAP over TCP), inside a TLS 1.2 connection that
is authenticated by a client certificate. Values are encoded as CBOR. The adapter

- reads the device information and the functional resources,
- subscribes to **OCF Observe** so changes are pushed live (no polling), and
- writes selected settings back to the device.

Once the appliance is on your Wi-Fi, no internet connection and no SmartThings
account are needed for this adapter to work.

---

## 2. Requirements

- ioBroker with a current `js-controller` and `admin` (Admin 7 or newer).
- The appliance must be connected to your Wi-Fi. This initial setup is done once
  with the SmartThings mobile app; afterwards the cloud is no longer required.
- ioBroker and the appliance must be on the same local network, and the OCF TLS
  port of the appliance (default `49154`) must be reachable.

---

## 3. Finding the device IP address

The adapter needs the IP address of the appliance:

- Open your router's device list and look for the Samsung appliance, or
- use the SmartThings app, or a network scanner, to find its IP.

It is strongly recommended to give the appliance a **static IP / DHCP
reservation** in your router, so the address does not change after a reboot.

---

## 4. Configuration

Open the adapter instance settings:

| Setting                        | Description                                                                                                                              |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Device IP address**          | IP address of the appliance on your local network.                                                                                       |
| **Port**                       | OCF TLS port of the device. Default `49154`.                                                                                             |
| **Reconnect interval (s)**     | Seconds to wait before reconnecting after a connection loss.                                                                             |
| **OCF client UUID** (advanced) | Identity that is sent to the device in the client certificate. Leave this at the default unless you have a specific reason to change it. |

Save and start the instance. The green/red connection indicator
(`info.connection`) shows whether the adapter is connected.

---

## 5. Objects and states

The adapter creates a channel `info` with device information
(`deviceName`, `deviceId`, `model`, `manufacturer`, `firmwareVersion`) and the
connection indicator `info.connection`.

Each functional resource of the appliance becomes its own channel with the
values below it. For a washer, for example:

| Channel                 | Example states                                             |
| ----------------------- | ---------------------------------------------------------- |
| `operationalState`      | `state`, `progress`, `progressPercentage`, `remainingTime` |
| `washer`                | `waterTemperature`, `spinLevel`, `rinseCycles` (writable)  |
| `kidsLock`              | `kidsLock`                                                 |
| `power`                 | `power`                                                    |
| `course`, `information` | raw course / information data                              |

States that the adapter does not have specific metadata for are still created
read-only: plain values as role `text`, structured data as role `json`.

---

## 6. Live updates

The adapter registers an **OCF Observe** on every resource it reads. The
appliance then pushes a notification whenever a value changes, and the adapter
updates the corresponding state immediately (with `ack = true`). There is no
polling interval to configure.

If the connection drops, the adapter waits for the configured reconnect interval
and connects again, re-reading and re-observing all resources.

---

## 7. Writing values

Writable states (for a washer: `waterTemperature`, `spinLevel`, `rinseCycles`)
can be set like any other ioBroker state. When you set such a state, the adapter
sends the new value to the appliance (CoAP POST); on success it confirms the
state with `ack = true`.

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

If your appliance is not recognized, the adapter still connects and exposes the
device information, but no functional states. Please open an issue with the
device information so a resource map can be added.

---

## 9. Adding a new device type

A new appliance family is added in `lib/deviceTypes.js`:

1. Read the device once (its `/oic/d` reports the OCF device type in `rt`).
2. Add a `DeviceTypeDef` listing the functional resources (`/<name>/vs/0`
   paths), the ioBroker channel for each, and per-property metadata (role,
   type, whether writable, and the companion `supported*` list for writable
   enums).
3. Map the OCF device type to it in `BY_RT`.
4. Add a unit test next to the module.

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

- **`info.connection` stays red / "No device IP address configured":** check the
  IP address and port, and that the appliance is reachable on the network.
- **Connects, but only `info` states appear:** the device type is not yet
  supported (see [section 8](#8-supported-devices)); please report the device.
- **A write has no effect:** the appliance may not accept that value in its
  current state (e.g. while a program is running). Check the adapter log.
- **Connection drops repeatedly:** give the appliance a static IP and check for
  Wi-Fi reception issues; the adapter reconnects automatically.
