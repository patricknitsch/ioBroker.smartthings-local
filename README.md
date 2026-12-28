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
interface (CoAP over TLS, authenticated by a client certificate). It reads the
appliance state, receives live updates via OCF Observe (push, no polling), and
can write selected settings back to the device. No SmartThings account, no cloud
connection and no internet access are required once the adapter runs.

### Supported devices

The adapter needs a resource map for each appliance family. Currently supported:

| Device type             | Notes                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Washer (`oic.d.washer`) | state, progress, remaining time, water temperature, spin level, rinse cycles, kids lock, power |

Other Samsung appliances that expose the same local OCF interface can be added.
If your device is not recognized, the adapter still exposes its device
information; please open an issue so a resource map can be added.

### Requirements

- The appliance must be on the same local network as ioBroker and reachable on
  its OCF TLS port (default `49154`).
- The device must already be connected to Wi-Fi (via the SmartThings app). After
  that the cloud is no longer needed for this adapter.

### Configuration

| Setting                    | Description                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Device IP address          | IP address of the appliance on your local network (give it a static lease in your router).                         |
| Port                       | OCF TLS port of the device, default `49154`.                                                                       |
| Reconnect interval         | Seconds to wait before reconnecting after a connection loss.                                                       |
| OCF client UUID (advanced) | Identity sent to the device in the client certificate. Leave at the default unless you have a reason to change it. |

On first start the adapter generates a self-signed client certificate and stores
it in its instance data directory; the device accepts this certificate and
grants local access.

### A note on AI-assisted development

Parts of this adapter were developed with the help of AI tools (Claude). All code
was reviewed and tested by the maintainer against real hardware before release.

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

- (patricknitsch) The development tools were updated (TypeScript 7), no change for users
- (patricknitsch) The automatic tests before every release now include the unit tests on Linux, Windows and macOS
- (patricknitsch) js-controller 8.0.2 and admin 8.4.0 or newer are required, so that all functions work (system health, "Used in", help for AI agents)
- (patricknitsch) Update Dependencies

### 0.6.1 (2026-12-18)

- (patricknitsch) The Device Manager card shows the selected program; the power draw is no longer shown there or on the dashboard card
- (patricknitsch) The selected program is updated when it is changed or started on the appliance, not only after a restart
- (patricknitsch) The Device Manager shows the number of connected devices next to the house icon in the header

### 0.6.0 (2026-12-17)

- (patricknitsch) The system health of admin shows what only the adapter knows: no appliance configured, no client certificate, appliances of an unknown type and appliances reporting a fault (message `getHealth`, common.supportedMessages.health)
- (patricknitsch) The objects tab of admin shows that the notifications use the Synology Chat state, also while the adapter is stopped (message `getStateUsages`, common.supportedMessages.stateUsages and common.stateUsagesCollector)
- (patricknitsch) Device Manager: every request of the Device Manager is handled once; before, it was handled twice, so a setting could be sent to the appliance twice

### 0.5.0 (2026-12-14)

- (patricknitsch) Updated the development guidelines for AI agents
- (patricknitsch) The dashboard card library is no longer installed with the adapter, it is only needed for building (refers to #17)
- (patricknitsch) Add file for older changelog entries and dependency updates for the dashboard card
- (patricknitsch) Remove changelog entries of versions that were never published to npm

### 0.4.1 (2026-12-13)
- (patricknitsch) Fix with dev-server

### 0.4.0 (2026-12-13)

- (patricknitsch) Device Manager card: the appliance icon now carries the online/offline badge directly (green when connected, grey when not)
- (patricknitsch) Notifications: a new checkbox makes the ioBroker notification system optional – when off, events still go to the chosen messaging providers (Telegram, Pushover, …) only
- (patricknitsch) New drum-clean maintenance readings for the washer: how many wash cycles remain until the next recommended drum clean, and when it was last cleaned – shown in the object tree and in the appliance information of the dashboard card, on appliances that report them
- (patricknitsch) Admin settings: the notification options moved to their own tab, so the settings page stays clear
- (patricknitsch) Smart Control status is checked more often, so a change made on the appliance shows up faster
- (patricknitsch) Dashboard card: the washer icon shows a small online/offline badge again (green when connected, grey when not)

**Older entries can be found in [CHANGELOG_OLD.md](CHANGELOG_OLD.md).**

## License

MIT License

Copyright (c) 2026 patricknitsch <patricknitsch@web.de>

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
