<img src="admin/smartthings-local.png" width="140" />

# ioBroker.smartthings-local

[![NPM version](https://img.shields.io/npm/v/iobroker.smartthings-local.svg)](https://www.npmjs.com/package/iobroker.smartthings-local)
[![Downloads](https://img.shields.io/npm/dm/iobroker.smartthings-local.svg)](htps://www.npmjs.com/package/iobroker.smartthings-local)
![Number of Installations](https://iobroker.live/badges/smartthings-local-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/smartthings-local-stable.svg)

[![NPM](https://nodei.co/npm/iobroker.smartthings-local.png?downloads=true)](https://nodei.co/npm/iobroker.smartthings-local/)

**Tests:** ![Test and Release](https://github.com/patricknitsch/ioBroker.smartthings-local/workflows/Test%20and%20Release/badge.svg)

## smartthings-local adapter for ioBroker

Local control of Samsung SmartThings home appliances via OCF – without the SmartThings cloud.

This adapter talks to the appliance directly on your local network over its OCF
interface (CoAP over TLS or DTLS, authenticated by a client certificate). It reads the
appliance state, receives live updates via OCF Observe (push, no polling), and
can write selected settings back to the device. No SmartThings account, no cloud
connection and no internet access are required once the adapter runs.

### Supported devices

The adapter needs a resource map for each appliance family. Currently supported:

| Device type             | Notes                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Washer (`oic.d.washer`) | state, progress, remaining time, water temperature, spin level, rinse cycles, kids lock, power |
| Dishwasher (`oic.d.dishwasher`) | state (start, pause, stop), program (names and selection on the DW8700B series), progress, remaining time, sanitize, speed booster, zone, rinse aid level, energy, water, kids lock; not yet tested by the maintainer |
| Oven (`oic.d.oven`) | start (must be allowed in the settings), stop, mode, temperature, duration, lamp, sound; state, remaining time, door, kids lock (read-only); not yet tested by the maintainer |

Other Samsung appliances that expose the same local OCF interface can be added.
If your device is not recognized, the adapter still exposes its device
information. Please send a device report so that support can be added:

1. Add the appliance in the settings and wait until it is connected.
2. In the **Device Manager**, click **Create device report** on its card and copy the text.
3. Paste it into the [device report form](https://github.com/patricknitsch/ioBroker.smartthings-local/issues/new?template=device_report.yml) on GitHub.

Serial numbers, network and account data are removed from the report. A bot
checks it and answers in the issue.

### Requirements

- The appliance must be on the same local network as ioBroker and reachable on
  its OCF port (default `49154`), over TCP/TLS or UDP/DTLS.
- The device must already be connected to Wi-Fi (via the SmartThings app). After
  that the cloud is no longer needed for this adapter.
- Appliances that offer only the older interface on port 8888, or that require a
  pre-shared key instead of a certificate, are not supported yet.

### Configuration

| Setting                    | Description                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Device IP address          | IP address of the appliance on your local network (give it a static lease in your router).                         |
| Port                       | OCF port of the device, default `49154`. With UDP/DTLS the adapter also asks the appliance for its port.           |
| Protocol                   | `Automatic` tries TCP/TLS first and then UDP/DTLS. Choose one of them to use only that.                            |
| Reconnect interval         | Seconds to wait before reconnecting after a connection loss.                                                       |
| Allow starting ovens       | Off by default. When on, an oven can be started remotely, also by scripts and voice assistants.                    |
| OCF client UUID (advanced) | Identity sent to the device in the client certificate. Leave at the default unless you have a reason to change it. |

On first start the adapter generates a self-signed client certificate and stores
it in its instance data directory; the device accepts this certificate and
grants local access.

### A note on AI-assisted development

Parts of this adapter were developed with the help of AI tools (Claude). All code
was reviewed and tested by the maintainer against real hardware before release,
except for the connection over UDP/DTLS: it is new, tested with simulated
appliances and confirmed by the device report of one user's washer so far.

## Disclaimer

"Samsung" and "SmartThings" are trademarks of Samsung Electronics Co., Ltd. This
adapter is an independent, community project and is not affiliated with,
endorsed by or supported by Samsung. All product names, trademarks and
registered trademarks are the property of their respective owners and are used
here only to describe the supported hardware.

## Documentation

[🇺🇸 Documentation](./docs/en/README.md)

[🇩🇪 Dokumentation](./docs/de/README.md)

## Changelog

<!--
	Placeholder for the next version (at the beginning of the line):
	### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**

- (patricknitsch) Washers and dishwashers: new buttons to start, pause and stop below `control.operation`; the previous state still works
- (patricknitsch) Remaining time and delay are also available as a number in minutes, and the operating state has a list of its values
- (patricknitsch) Names of channels, states, programs and oven modes are shown in the language of the system; names changed by the user are kept
- (patricknitsch) New state `info.unreach` for each appliance, true while it is not reachable
- (patricknitsch) Corrected the roles of several states (e.g. energy consumption, progress, serial number); the Smart Control status is no longer shown as writable

### 0.9.0 (2027-01-01)

- (patricknitsch) Ovens can be stopped, and lamp and sound can be switched. Starting with mode, temperature and duration is possible once it is allowed in the settings of the instance (refers to #46)
- (patricknitsch) A dishwasher no longer reports a fault while a program runs normally (refers to #45)
- (patricknitsch) Dishwashers of the DW8700B series (e.g. DW60BG750): the program is shown by name and can be selected; program and settings are only sent while remote control is switched on at the appliance (refers to #45)
- (patricknitsch) Dishwashers can be started, paused and stopped while remote control is switched on at the appliance (refers to #45)
- (patricknitsch) The log says clearly when an appliance, e.g. a TV, does not accept the certificate of the adapter and is therefore not supported
- (patricknitsch) When an appliance rejects several connections in a row, the adapter waits 10 minutes between the attempts and logs what can be done
- (patricknitsch) Added support for ovens, for now read-only: state, remaining time, temperatures, mode, door and lamp (refers to #46)
- (patricknitsch) Added support for dishwashers: state, progress, remaining time, consumption and the settings sanitize, speed booster, zone and rinse aid level (refers to #45)
- (patricknitsch) Appliances whose type could not always be read are now recognized more reliably (refers to #45)

### 0.8.2 (2026-12-31)

- (patricknitsch) **Changed look:** the dashboard tile looks like the tiles of devices: symbol on a round plate, big value, name and status, tinted while the device is on. It arranges itself for 1×1, 2×½, 2×1, 1×2 and 2×2 instead of being squeezed, and can take the height of its content where the host offers it
- (patricknitsch) Dashboard tile: history of the last hours on the tile, with minimum and maximum of today; a click on the tile opens the details with all functions and the history of every value (1 h to 7 days). Period and another state for the history are chosen in the settings
- (patricknitsch) Dashboard tile: the power symbol no longer stays grey while the appliance is on; state and power are shown in the language of the system

### 0.8.1 (2026-12-29)

- (patricknitsch) The device report names the protocol of the connection (TCP/TLS or UDP/DTLS), and the automatic check of the reports shows it (refers to #41)
- (patricknitsch) The automatic check of the device reports no longer counts resources without data as unused (refers to #41)
- (patricknitsch) Washers that do not measure the current power no longer show -500 W; the state is empty instead (refers to #41)
- (patricknitsch) Added the names of two washer programs: "Trommelreinigung+" and "Eco Baumwolle" (refers to #41)

### 0.8.0 (2026-12-29)

- (patricknitsch) The README states that the connection over UDP/DTLS has only been tested with simulated appliances so far
- (patricknitsch) Added support for appliances that offer their local interface only over UDP/DTLS; the protocol and the port are detected automatically
- (patricknitsch) The Device Manager can create a device report with all data of an appliance, to request support for it on GitHub; private data is removed
- (patricknitsch) The debug option "Log all device resources" reads many more resources and no longer writes private data to the log
- (patricknitsch) New form for device reports on GitHub; the reports are checked automatically

### 0.7.0 (2026-12-28)

- (patricknitsch) The development tools were updated (TypeScript 7), no change for users
- (patricknitsch) The automatic tests before every release now include the unit tests on Linux, Windows and macOS
- (patricknitsch) js-controller 8.0.2 and admin 8.4.0 or newer are required, so that all functions work (system health, "Used in", help for AI agents)
- (patricknitsch) Update Dependencies

**Older entries can be found in [CHANGELOG_OLD.md](CHANGELOG_OLD.md).**

## License

MIT License

Copyright (c) 2026-2027 patricknitsch <patricknitsch@web.de>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
