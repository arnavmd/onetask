# Developing OneTask

How the code is organised, how to run and test it, and how releases are made. For using OneTask, see the [README](../README.md) and the [user guide](GUIDE.md).

- [Run from source](#run-from-source)
- [Tests and the demo mode](#tests-and-the-demo-mode)
- [Releases](#releases)
- [Install folder layout](#install-folder-layout)
- [How the dashboard gets its data](#how-the-dashboard-gets-its-data)
- [Browser-only mode](#browser-only-mode)

## Code map

| Folder | What it is |
|---|---|
| `electron/` | The desktop app's core: window and app tabs (`main.js`), saved logins and auto sign-in (`autologin.js`), updates (`updater.js`, `signing.js`), diagnostics (`appwatch.js`, `callwatch.js`, `diag.js`), Windows specifics (`platform.js`) |
| `web/` | The interface: every screen (`app.js`), first-run guide (`setup.js`), readers for Teams, Outlook, Jira and ServiceOps (`probes.js`), styles |
| `server/` | The local server on 127.0.0.1:4799: settings, notes storage |
| `launcher/` | The loader that picks the installed version and rolls back a broken one |
| `linux/` | Install script, start script, systemd units, backups, desktop entry, AppArmor profile |
| `tools/` | Release build and signing, knowledge graph, diagnostics report |
| `test/` | Unit tests, the demo mode and fake login pages (none of it ships in releases) |
| `docs/fixes.json` | Every fix and feature: symptom, cause, change and how it was checked. Feeds the changelog |

## Run from source

```bash
npm install        # Electron for development
npm start          # run from the source folder (data in ./data, settings in ./config)
npm test           # unit tests (plain Node)
npm run mock       # the dashboard with simulated apps, in a browser
```

## Tests and the demo mode

```bash
npm test             # unit tests (dates, My day, feed merging, duplicates, storage)
npm run mock         # http://127.0.0.1:4800 with sample data and simulated apps
```

The mock (in `test/`) uses made-up data in `test/.sandbox/` and never touches `data/` or your app sign-ins.

## Releases

- Work on a branch, open a pull request: **CI** (`.github/workflows/ci.yml`) runs the tests on
  Linux and Windows and builds unsigned test packages.
- To release from `main`: `npm run release -- patch` (or `minor`, `major`, `1.4.0`). It runs the
  tests, sets the version, writes the `CHANGELOG.md` section (fixes and features recorded in
  `docs/fixes.json`, then the other commit titles), commits and tags `vX.Y.Z`. Then
  `git push --follow-tags`.
- The tag starts **Release** (`.github/workflows/release.yml`): tests on Linux and Windows, builds
  with `tools/package.js` (update package, Linux and Windows installs, `latest.json`,
  `SHA256SUMS.txt`), signs with the `ONETASK_SIGNING_KEY` repository secret and publishes the
  GitHub release. Installed copies offer it within 12 hours.
- Signing key: made once with `node tools/new-signing-key.js` (private key in
  `~/.config/onetask-release/`, public key in `config/update-key.pem`). Keep the private key
  secret; a different key means installed copies refuse updates.
- Changing Electron: bump `devDependencies.electron`, add its Windows zip checksum to
  `tools/electron-checksums.json`; that release is offered as a full download.
- Build locally: `node tools/package.js --windows-electron electron-v<v>-win32-x64.zip`
  (`bash tools/get-windows-electron.sh <file>` downloads and checks it).

## Install folder layout

```
~/onetask/                      Windows: %LOCALAPPDATA%\OneTask (updates) + the OneTask folder you unzipped
  start.sh capture.sh backup.sh   what the app menu, keyboard shortcut and timer call
  runtime/electron-<v>/           Electron; its resources/app is the loader (launcher/)
  runtime/current -> electron-<v>
  versions/<x.y.z>/               OneTask, one folder per version (current and previous kept)
  current -> versions/<x.y.z>     for the server service
  state.json                      which version runs, which one before, trial status
  data/  config/settings.json     your data and settings (Windows: %APPDATA%\OneTask)
```

## How the dashboard gets its data

- **Jira**: calls Jira's REST API (`/rest/api/2/search`) from inside the Jira tab, using your login.
- **ServiceOps**: its API traffic is encrypted, so OneTask reads the technician request list (`/t/request`, your saved "Assignee = me, not Closed" view) that the page draws. If you leave the ServiceOps tab on a ticket, it returns to the list by itself after 2 idle minutes.
- **Outlook**: reads the unread rows in the mail list and the Inbox unread total. Best-effort: if Microsoft changes the page, the card says so and the tab still works.
- **Teams**: unread total from the tab title; the chat card reads the chat list in the left pane (unread first, then most recent). Previews and times show only if Teams is set to show them.
- **Keka**: unread count from the tab title.

App icons are in `web/icons/` (taken from each portal).

## Browser-only mode

Open http://localhost:4799 (the background service is always running). Notes and the dashboard work there. All six portals refuse to be shown inside another web page, though (they send `X-Frame-Options`), so in a browser they open in new tabs, and Jira needs a Personal Access Token (Settings). The desktop app has neither limitation.
