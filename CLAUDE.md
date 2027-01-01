# CLAUDE.md

Guide for Claude Code in this repository: ioBroker adapter `smartthings-local`. It controls Samsung SmartThings home appliances over their **local** OCF interface (CoAP over TLS/TCP or DTLS/UDP, client-certificate authenticated), without the SmartThings cloud.

The maintainer writes in German. Answer in German.

## General instructions

- Minimize all code changes. Do not beautify code and do not perform optimizations unless technically required or explicitly requested.
- Do not use any commit remark (like `closes`, `fixes`, `resolves`, …) that causes issues to be closed automatically. Simply use `refers to #<issue>`. This applies to commit messages and PR descriptions.
- Always add a changelog entry to `README.md` below the header `### **WORK IN PROGRESS**` (see [Changelog](#changelog-work-in-progress)). Add the header if it does not exist yet. The entry describes the change in a short, user-oriented form, without technical details.
- Always check whether a PR is already merged before adding changes to an existing PR. If it is merged, create a new PR (new branch from the current `main`).

## Changelog (Work in Progress)

In `README.md`, section `## Changelog`, the newest block is:

```markdown
### **WORK IN PROGRESS**

- (patricknitsch) Short user-oriented description (refers to #123)
```

- Format: `- (patricknitsch) <text>`. Add new lines at the top of the block.
- Keep the commented placeholder above it; the release script needs it.
- Do not touch `io-package.json` → `common.news`; `npm run release` creates it from the changelog.

## Checks before every push

Run from the repository root:

| Command                    | What it checks                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:js`          | unit tests (`lib/**/*.test.js`, mocha + chai)                                                                              |
| `npm run test:package`     | `package.json` / `io-package.json` and the i18n files are valid                                                            |
| `npm test`                 | both of the above                                                                                                          |
| `npm run lint`             | Oxlint + Oxfmt (tabs, see `oxfmt.config.mts`); must have 0 errors. `npm run format` formats the code                       |
| `npm run check`            | TypeScript check of the JS code (`checkJs`, incl. the web components with DOM libs); must be clean |
| `npm run test:integration` | starts the adapter in a test js-controller (slow, CI runs it)                                                              |

CI (`.github/workflows/test-and-release.yml`) runs check-and-lint and the adapter tests on several Node versions under Linux, macOS and Windows.

CI runs the unit tests through the script `test:unit` (the name the ioBroker test action looks for; it calls `test:js`). Don't remove it: the action skips missing scripts silently.

- Oxlint, Oxfmt and TypeScript 7 come with `@iobroker/ox-config` (configs: `oxlint.config.mts`, `oxfmt.config.mts`). Don't add `typescript`, ESLint or Prettier as own dependencies.
- TypeScript 7 reads JSDoc strictly: `{object}` has no properties (use the real type, e.g. `ioBroker.Adapter`), a constant needs `typeof` (`keyof typeof COLORS`), a class from `require` needs `InstanceType<typeof OcfTcpClient>`.

New behaviour needs a unit test next to the module (`lib/<module>.test.js`).

### Definition of done

- Run the checks above yourself. Do not report success without running them, and report failures honestly.
- For bigger changes, also run the ioBroker repository checker in the project folder (needs network access):

```bash
npx @iobroker/repochecker https://github.com/patricknitsch/ioBroker.smartthings-local --local
```

## Web component build

The dashboard card lives in `src-webcomponents/washer-card.js` and is bundled by esbuild into `admin/webcomponents/` (committed, next to its manifest `washer-card.json`). After a change in `src-webcomponents/`:

```bash
npm run build
```

- Commit the bundled `admin/webcomponents/washer-card.js` together with the source.
- `src-webcomponents/tile.js` (look of the tile, history, detail dialog) is the same file in grohe-smarthome, schlueter-thermostat and smartthings-local: copy every change to the others.
- The card reuses `lib/icons.js`; keep both views (card and Device Manager) in sync.
- `io-package.json` → `common.webComponents` lists the manifest; `common.messagebox` must stay `true` for the card's `getWashers` `selectSendTo`.

## Local protocol

The appliances speak OCF resources over CoAP framed per RFC 8323 (CoAP over TCP), inside TLS 1.2, authenticated by a self-signed **client** certificate (the device does not validate the chain). Representations are CBOR (content-format 60). Functional resources are not advertised in `/oic/res`; they live at known `/<name>/vs/0` paths per device family. OCF Observe gives live push updates; writes are a `POST` of a CBOR object.

- Many appliances offer only UDP: plain CoAP (RFC 7252) over DTLS 1.2 with the same certificate (`lib/ocfDtlsClient.js`, DTLS by `werift-dtls`). The port is assigned by the appliance; it names it in the unencrypted `/oic/res` on UDP 5683. The appliances need: one request at a time (paced), one DTLS record per datagram, the same token for all blocks of a response, always the same local port.
- A self-signed client certificate is generated once and stored in the instance data directory (`lib/cert.js`). The OCF UUID in its subject is the device identity.
- Content negotiation: the device wants `Accept: application/cbor` (60) and **no** OCF version options.

## Device support

- Each appliance family needs a resource map in its own module `lib/deviceTypes/<type>.js`: which `/<name>/vs/0` resources to read and observe, the ioBroker channel they live under, and per-property metadata (role, type, writable, companion `supported*` list for writable enums).
- A property not described in the map is still created read-only (strings → role `text`, arrays/objects → role `json`).
- `fromDeviceRt(rt)` maps the `rt` of `/oic/d` to a device type. A new family: add its module to `DEVICES` in `lib/deviceTypes/index.js`, plus a unit test.
- Property keys are the raw CBOR keys (`x.com.samsung.da.*`); the `PREFIX` is stripped for the state leaf.

## Translations

- Admin texts: `admin/i18n/<lang>.json` for all 11 languages: `en de ru pt nl fr it es pl uk zh-cn`. Add every new key to all 11 files.
- The key is the English text. Check that a key does not already exist before adding it; never change the text of an existing key in passing.
- `npm run translate` (translate-adapter) can fill missing languages.
- Admin UI is a JSON config (`admin/jsonConfig.json`) with `i18n: true`; labels/help reference the i18n keys.

## Documentation

- `README.md` holds the overview and the changelog.

## Code map

| Path                      | Purpose                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `main.js`                 | adapter class: start, connect/reconnect, object tree, state changes, writes               |
| `lib/ocfTcpClient.js`     | OCF-over-TCP/TLS client (codec, CSM, GET/POST/OBSERVE, Block2); no ioBroker dependency    |
| `lib/ocfClient.js`        | connection to an appliance: TCP/TLS or UDP/DTLS, detects the protocol                     |
| `lib/ocfDtlsClient.js`    | OCF-over-UDP/DTLS client (port discovery, handshake, liveness check)                      |
| `lib/coapUdp.js`          | CoAP over datagrams (codec, acknowledgements, retransmission, Block2, OBSERVE)            |
| `test/dtlsAppliance.js`   | simulated UDP/DTLS appliance for the unit tests                                           |
| `lib/ovenCooking.js`      | start of an oven: startable modes, checks before the start, the write                     |
| `lib/handshake.js`        | what a rejected TLS/DTLS handshake means, wait time before the next attempt               |
| `lib/cert.js`             | self-signed client certificate (generate once, load)                                      |
| `lib/deviceTypes/`        | per-device-family resource maps and property metadata                                     |
| `lib/objectMeta.js`       | names of channels and states (keys of `admin/i18n`), correction of objects of older versions |
| `lib/devices.js`          | multi-device config helpers (normalize, assign ids)                                       |
| `lib/help.js`             | answer to the message `help` for agents (MCP)                                             |
| `lib/health.js`           | answer to the message `getHealth` (admin system health): conditions only the adapter knows |
| `lib/stateUsages.js`, `lib/stateUsagesCollector.js` | answer to `getStateUsages` (admin "Used in") and the collector js-controller starts while the adapter is stopped |
| `lib/resourceDump.js`     | candidate OCF paths of the device report, paths that are never read                       |
| `lib/deviceReport.js`     | device report: reads all resources of an appliance for an issue (Device Manager, debug mode) |
| `lib/redact.js`           | removes private data from a device report                                                 |
| `scripts/deviceReportBot.js` | checks the reports posted in issues (`.github/workflows/device-report.yml`, no npm packages) |
| `lib/deviceManagement.js` | Device Manager UI (`@iobroker/dm-utils`): device cards, details, writable-setting dialogs |
| `lib/dmIndicators.js`     | live status indicators of the Device Manager cards and instance toolbar                   |
| `lib/icons.js`            | SVG icon paths shared by the Device Manager indicators (and later the web component)      |
| `admin/jsonConfig.json`   | admin UI (JSON config)                                                                    |
| `io-package.json`         | adapter metadata, default config, instance objects                                        |

## ioBroker rules

ioBroker changes faster than your training data: where this file contradicts what you remember, this file wins. When you are not sure, read the linked documentation (see [References](#references)) instead of guessing. Keep this file up to date when the project structure changes.

### Never without an explicit request of the user

- Create a release, change the version, edit `common.news`, create git tags or publish to npm. npm versions cannot be reused.
- Rename the adapter or change `common.name`. The name cannot be changed after the first release.
- Add the adapter to the ioBroker repositories (latest/stable), post in the forum, or open or comment on issues. Pull requests follow [Git and PRs](#git-and-prs).
- Weaken checks to make them pass: no new `eslint-disable`, `@ts-ignore` or `any` casts, no skipped tests, no changes of the CI workflow as a workaround. Fix the cause. Existing ones stay unless the task is about them.
- Commit secrets: no API keys, passwords, tokens or personal data in code, tests, fixtures, logs or commits.

### Names and language

- Code, identifiers, comments, log messages, README and commit messages are in English. Other languages only come from the translation files.
- Minimum Node.js version is 22 (`engines` in `package.json`). Do not use APIs that are newer.
- Object IDs: use stable IDs (serial numbers, device IDs), not display names that the user can change. A dot separates hierarchy levels and must not appear inside a part. Clean IDs built from external data with `name.replace(this.FORBIDDEN_CHARS, '_')` and prefer `A-Za-z0-9-_`.

### io-package.json and package.json

- Keep `common.dependencies` (`js-controller`) and `common.globalDependencies` (`admin`) as `>=` versions. Never add `iobroker.js-controller` or `@iobroker/plugin-sentry` as npm dependencies.
- Every config option needs a default value in `native`. Passwords, tokens and API keys go into **both** `encryptedNative` and `protectedNative`; js-controller decrypts them into `this.config` automatically.
- Keep `common.connectionType`, `common.dataSource` and `common.tier` correct when the adapter changes.
- Validate against the [io-package.json schema](https://raw.githubusercontent.com/ioBroker/ioBroker.js-controller/master/schemas/io-package.json).

### Objects and states

- Structure: `device` > `channel` > `state`, `folder` for other grouping. Create the parent objects before their children. A state is always a leaf, never a parent.
- In new code, create objects with `setObjectNotExistsAsync()` and change parts of them with `extendObjectAsync()`. Do not use `setObject()` on existing objects: it overwrites what the user configured (custom settings, history, names). `createState()`, `createChannel()` and `createDevice()` are deprecated.
- Every state needs `common.name`, `common.type`, `common.role`, `common.read` and `common.write`, plus `unit`, `min`, `max` and `states` where they apply.
- Use the most specific [state role](https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/stateroles.md), never the generic `state` when a specific role exists. `value.*`, `indicator.*` and `sensor.*` are read-only (`write: false`); `level.*` and `switch.*` are writable; `button` is write-only (`read: false`).
- `ack`: values from the device or service are written with `ack: true`. A change with `ack: false` is a command from the user or a script: react only to it, send the command, then write the confirmed value with `ack: true`. Never write commands with `ack: true`.
- Write a state only when its value changed, e.g. with `setStateChangedAsync()`.
- Keep `info.connection` (role `indicator.connected`, in `instanceObjects`) up to date.
- Delete the adapter's own objects that no longer exist on the device or service (`delObjectAsync(id, { recursive: true })`).
- See the [object schema](https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/objectsschema.md) for all object types and their properties.

### Adapter code

- Talk to ioBroker only through the adapter object of `@iobroker/adapter-core`: no direct access to the databases or to the files of the ioBroker installation.
- `onUnload(callback)` must stop all timers, close all connections, sockets and servers, and call `callback()` in every case (`try`/`finally`). It must finish quickly.
- Timers: use `this.setTimeout()`, `this.setInterval()`, `this.clearTimeout()` and `this.clearInterval()` instead of the global functions.
- Never call `process.exit()`, use `this.terminate()`.
- Use `async`/`await`. No synchronous file or network I/O while the adapter runs. Handle every rejected promise: unhandled rejections crash the adapter.
- Logging: `info` only for important events (start, connected, disconnected), details with `debug`. An error message says what failed and what the user can do. Never log passwords or tokens, not even with `debug`. Do not repeat the same error in every polling cycle.
- Polling: never more often than the data changes, the interval comes from the config with a sensible minimum. Schedule the next poll with `this.setTimeout()` after the current one has finished, so requests cannot pile up. Back off on errors and respect the rate limits of the API.
- HTTP requests: new code uses the built-in `fetch()`. Never use the deprecated `request` package.
- Files: store data in `utils.getAbsoluteInstanceDataDir(this)` or in the ioBroker file storage (`this.writeFileAsync()`). Never write into the adapter's own directory, it is replaced on every update.
- Messages (`common.messagebox`): answer with `this.sendTo(obj.from, obj.command, result, obj.callback)` and keep the [`help` message for AI agents](https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterhelp.md) (`lib/help.js`) up to date.

### Dependencies

- Keep dependencies few and maintained, prefer Node.js built-ins. Runtime packages go into `dependencies`, everything else into `devDependencies`.
- Add packages with `npm install <package>` so `package-lock.json` stays in sync, and commit both files.
- Do not upgrade major versions of `@iobroker/*` packages, TypeScript or Oxlint / Oxfmt as a side effect of another task.

### README

- `README.md` is in English: what the adapter does, which devices or services it supports, the configuration and the most important states. Do not explain how to install from npm or GitHub; users install adapters through admin.
- Keep `## Changelog` and `## License` as the last sections.

### Typical mistakes of AI agents in ioBroker adapters

- Writing `io-package.json`, the CI workflow or the Oxlint configuration from memory instead of keeping the existing files.
- `role: 'state'` everywhere, states without `type`, `read` or `write`, states created below other states, missing parent objects.
- Ignoring `ack`, or writing commands with `ack: true`.
- `setObject()` on every start, which deletes the user's settings of the object.
- Global `setTimeout()`/`setInterval()` that keep running after the adapter stopped, `process.exit()`.
- Passwords in plain text in `native` or in the log.
- A settings page in HTML when jsonConfig is used, languages hard-coded in the UI.
- Logging every polling cycle with `info`.
- A missing or outdated `info.connection`.
- Unsanitized object IDs from external data.
- Inventing APIs of js-controller, admin or `@iobroker/*` packages instead of looking them up.

### References

- Adapter development: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterdev.md
- Best practices: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/bestpractices.md
- State roles: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/stateroles.md
- Object schema: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/objectsschema.md
- jsonConfig: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterjsonconfig.md
- `help` message for AI agents: https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterhelp.md
- Review checklist for new adapters: https://github.com/ioBroker/ioBroker.repositories/blob/master/REVIEW_CHECKLIST.md
- Repository checker: https://github.com/ioBroker/ioBroker.repochecker
- Testing: https://github.com/ioBroker/testing
- Dev server: https://github.com/ioBroker/dev-server
- Release script: https://github.com/AlCalzone/release-script

## Git and PRs

- Branch from the current `main`. Never commit to `main` directly. Work on a feature branch (`feat/…`, `fix/…`, `chore/…`).
- When the work is done and all checks pass, push the branch and **open the PR automatically**, without asking first.
- PR title: short and fitting, **at most two words**.
- PR description: summary and test plan; use `Refers to #<issue>`, never a closing keyword. State whether it was tested against real hardware.
- One topic per PR. Keep commit messages descriptive, in English, imperative mood.
- Push only after the checks above are green.
