# CLAUDE.md

Guide for Claude Code in this repository: ioBroker adapter `smartthings-local`. It controls Samsung SmartThings home appliances over their **local** OCF interface (CoAP over TLS/TCP, client-certificate authenticated), without the SmartThings cloud.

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

- Format: `* (patricknitsch) <text>`. Add new lines at the top of the block.
- Keep the commented placeholder above it; the release script needs it.
- Do not touch `io-package.json` → `common.news`; `npm run release` creates it from the changelog.

## Checks before every push

Run from the repository root:

| Command                    | What it checks                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:js`          | unit tests (`lib/**/*.test.js`, mocha + chai)                                                                              |
| `npm run test:package`     | `package.json` / `io-package.json` and the i18n files are valid                                                            |
| `npm test`                 | both of the above                                                                                                          |
| `npm run lint`             | ESLint + Prettier (tabs, see `prettier.config.mjs`)                                                                        |
| `npm run check`            | TypeScript check of the JS code (`checkJs`, incl. the web components with DOM libs); errors in `*.test.js` (missing mocha types) are known, others are not allowed |
| `npm run test:integration` | starts the adapter in a test js-controller (slow, CI runs it)                                                              |

CI (`.github/workflows/test-and-release.yml`) runs check-and-lint and the adapter tests on several Node versions under Linux, macOS and Windows.

New behaviour needs a unit test next to the module (`lib/<module>.test.js`).

## Web component build

The dashboard card lives in `src-webcomponents/washer-card.js` and is bundled by esbuild into `admin/webcomponents/` (committed, next to its manifest `washer-card.json`). After a change in `src-webcomponents/`:

```bash
npm run build
```

- Commit the bundled `admin/webcomponents/washer-card.js` together with the source.
- The card reuses `lib/icons.js`; keep both views (card and Device Manager) in sync.
- `io-package.json` → `common.webComponents` lists the manifest; `common.messagebox` must stay `true` for the card's `getWashers` `selectSendTo`.

## Local protocol

The appliances speak OCF resources over CoAP framed per RFC 8323 (CoAP over TCP), inside TLS 1.2, authenticated by a self-signed **client** certificate (the device does not validate the chain). Representations are CBOR (content-format 60). Functional resources are not advertised in `/oic/res`; they live at known `/<name>/vs/0` paths per device family. OCF Observe gives live push updates; writes are a `POST` of a CBOR object.

- A self-signed client certificate is generated once and stored in the instance data directory (`lib/cert.js`). The OCF UUID in its subject is the device identity.
- Content negotiation: the device wants `Accept: application/cbor` (60) and **no** OCF version options.

## Device support

- Each appliance family needs a resource map in `lib/deviceTypes.js`: which `/<name>/vs/0` resources to read and observe, the ioBroker channel they live under, and per-property metadata (role, type, writable, companion `supported*` list for writable enums).
- A property not described in the map is still created read-only (strings → role `text`, arrays/objects → role `json`).
- `fromDeviceRt(rt)` maps the `rt` of `/oic/d` to a device type. A new family: add its map and a `BY_RT` entry, plus a unit test.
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
| `lib/cert.js`             | self-signed client certificate (generate once, load)                                      |
| `lib/deviceTypes.js`      | per-device-family resource maps and property metadata                                     |
| `lib/devices.js`          | multi-device config helpers (normalize, assign ids)                                       |
| `lib/help.js`             | answer to the message `help` for agents (MCP)                                             |
| `lib/resourceDump.js`     | debug mode: candidate OCF paths to GET and log for reporting unsupported devices          |
| `lib/deviceManagement.js` | Device Manager UI (`@iobroker/dm-utils`): device cards, details, writable-setting dialogs |
| `lib/dmIndicators.js`     | live status indicators of the Device Manager cards and instance toolbar                   |
| `lib/icons.js`            | SVG icon paths shared by the Device Manager indicators (and later the web component)      |
| `admin/jsonConfig.json`   | admin UI (JSON config)                                                                    |
| `io-package.json`         | adapter metadata, default config, instance objects                                        |

## Git and PRs

- Branch from the current `main`. Never commit to `main` directly. Work on a feature branch (`feat/…`, `fix/…`, `chore/…`).
- When the work is done and all checks pass, push the branch and **open the PR automatically**, without asking first.
- PR title: short and fitting, **at most two words**.
- PR description: summary and test plan; use `Refers to #<issue>`, never a closing keyword. State whether it was tested against real hardware.
- One topic per PR. Keep commit messages descriptive, in English, imperative mood.
- Push only after the checks above are green.
