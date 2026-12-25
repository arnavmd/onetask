# OneTask

One window for all your work apps (Microsoft Teams, Outlook, Jira, helpdesks and any other web app), plus a Today dashboard you can leave open all day and a notes/task diary with tags and full history. Linux and Windows.

## Install

Download the latest release from [Releases](https://github.com/arnavmd/onetask/releases/latest).

**Linux** (Ubuntu 22.04 or later, x64):

```bash
tar -xzf onetask-<version>-linux-x64.tar.gz
./onetask-<version>-linux-x64/install.sh
```

It installs into `~/onetask` (no root needed), adds OneTask to your app menu and to start-up, and
sets up the background server and the daily backup check (systemd user units). On Ubuntu 24.04 and
later it asks you to run one `sudo` command once, for Electron's sandbox (an AppArmor profile).

**Windows 10/11** (x64): unzip `onetask-<version>-windows-x64.zip` into your user folder, run
`OneTask\OneTask.exe` ("More info → Run anyway" if SmartScreen asks: the build isn't
code-signed yet). It adds itself to the Start menu and to start-up.

The first start opens a setup guide: choose your apps, optionally save their logins.

## Updates

OneTask checks for a new release twice a day (and on **Settings → About & updates → Check for
updates**). When one is out, a small **Update x.y.z** button appears in the top bar; **Install and
restart** does the rest:

1. downloads the update package (a few hundred KB: OneTask itself, not Electron),
2. checks its Ed25519 signature against the public key every OneTask carries
   (`config/update-key.pem`) and its SHA-256; anything else is refused,
3. unpacks it next to the running version (`versions/<x.y.z>/`) and backs up your data,
4. switches to it and restarts (never during a call).

Nothing is deleted or overwritten to update. The previous version stays installed: **Roll back**
on the same page switches back. A new version is on trial until it has run properly for 20 s; if
it fails to start, the loader goes back to the previous version by itself and doesn't offer the
failed one again. Your data and settings live outside the versions and aren't touched by updates.

A release that needs a newer Electron is offered as a full download instead (install it like the
first time; it is added next to what you have). While the repository is private, updates need a
read-only GitHub token (About & updates → More).

### Install folder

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

## What's where

| | |
|---|---|
| **Sidebar** | Today, Tasks, Notes, then your apps (real icons, counts, a dot when an app needs sign-in or isn't reachable), Settings at the bottom. Collapse it to icons with the button at the top; OneTask remembers. It collapses by itself on narrow windows. |
| **Header** | Search or jump (`Alt+/`), data status per app (click it), refresh, keep-screen-on, theme and **+ Capture**. Inside an app it also has Back, Forward, Reload, Home, the page address and "open in your browser". |
| **Today** | **My day**: your tasks planned for today, due today or overdue (overdue first, then timed, then the rest), with a one-line "Add a task for today". **From your apps**: one feed for Jira, ServiceOps, Outlook and Teams, filtered by All, Work, Messages or one app (Jira Assigned / Updated recently). Each row has **+ My day**, which makes a local task linked to that item (adding it again reuses the same task), and **Open in …**. **Agenda**: today's reminders in time order, the next one highlighted, the month calendar on demand. **Notes**: your pinned or latest three. |
| **Capture** | One box for notes and tasks: `N` or `Ctrl+Shift+Space` for a note, `T` for a task, or **+ Capture**. Inside an app it links back to what you're looking at (the chat, mail, issue or ticket when OneTask can tell; otherwise the page). `Ctrl+Enter` saves, `Esc` closes and keeps the draft. Right-click selected text in an app → **Save selection as note** or **as task**. |
| **Tasks** | Open and Completed, search, quick add, grouped by date. Tasks planned for an earlier day and not done appear under "From earlier days" with **Move all to today**. |
| **Notes** | All notes, Pinned, Notes & tasks, Trash, tags and search, with the editor beside the list. **Create task from note** keeps the note as it is. Every edit is kept in the note's history. |
| **Settings** | General (theme, hide private details for screen sharing, refresh interval), Apps (one editor at a time, "Dashboard data", background reload, Advanced for Jira queries), Accounts (saved logins), Shortcuts, Data & backup. |

Ticking a task done only changes OneTask. Nothing is ever written back to Jira, Teams, Outlook or the other apps.

## First run: setup guide

A new user (no `config/settings.json` yet) starts with a setup guide instead of preset apps: **Welcome → Choose apps** (Teams and Outlook, listed in `suggestedApps` in `config/defaults.json`, or any web app by address) **→ Address & login** for each app (just the web address and a name, filled in from the address; the address is checked for reachability; what OneTask reads for Today and the kind are worked out from the address and name, changeable later in Settings → Apps; a login is optional and saved encrypted with the system keyring; Teams and Outlook share one Microsoft 365 login) **→ Review → Finish**, which saves the apps and logins and reloads OneTask, where the apps open and sign in. "Skip" adds just Teams and Outlook. Later, Settings → Apps → **Add apps with logins (setup guide)** runs the same steps to add more apps. Code: `web/setup.js`.

Try it without real accounts: `python3 test/fake-login-app.py` serves a fake "Helpdesk" with a login page on http://127.0.0.1:4812/ (test login in the file's header), and a fresh profile shows the guide:

```bash
T=$(mktemp -d); XDG_CONFIG_HOME=$T/xdg ONETASK_DATA=$T/data ONETASK_SETTINGS=$T/settings.json ONETASK_PORT=4803 npx electron . --ozone-platform-hint=auto --user-data-dir=$T/ud
```

## Windows

The same code runs on Windows 10/11 (`electron/platform.js` holds what differs): data and settings in `%APPDATA%\OneTask`, updates in `%LOCALAPPDATA%\OneTask`, a Start menu entry on first start, "Start with Windows" (Settings → General), Ctrl+Shift+Space from anywhere, OneTask's own screen-share picker with previews (and "share my computer's sound"), and weekly zip backups in `%USERPROFILE%\OneTask-backups` (OneTask's own zip writer, same 7-day rules as `backup.sh`). Test steps: `docs/windows-testing.md`.

## Staying signed in

- **Sessions survive restarts.** Electron normally forgets "session" cookies whenever the app restarts, which signed you out of Jira and others. OneTask now keeps them for 14 days (like Chrome's "continue where you left off"); each site still decides when your session really ends.
- **Saved logins (Settings → Saved logins).** When a portal shows its login page, OneTask signs you back in. One Microsoft 365 login covers Teams and Outlook; Keka can use its own password or your Microsoft account.
  - Passwords are encrypted with your system keyring (GNOME Keyring) in `data/credentials.json` (mode 600). They exist only in the desktop app's main process, never in the OneTask page or the local server, and are typed only into that portal's own login page (or Microsoft's sign-in page).
  - **Only when reachable:** before trying, OneTask checks the site answers. Off VPN / on home Wi-Fi, internal apps show "not reachable" and load by themselves once the network is back.
  - **Can't lock your account:** a rejected login, a captcha or a phone (MFA) prompt pauses auto sign-in for that portal until you sign in yourself or re-save the login. At most one try per 2 minutes and 3 per hour, and a step is never repeated.

## Keyboard

- `Ctrl+Shift+Space`: capture a note from anywhere in OneTask, including while an app such as Outlook has the keyboard. Single keys (`N`, `T`, `/`) never fire inside an app, so they don't clash with the app's own shortcuts.
- From anywhere on the desktop: Ubuntu's Wayland desktop doesn't let apps grab keys system-wide, so add a custom shortcut in Settings → Keyboard → Keyboard Shortcuts → Custom Shortcuts with the command `~/onetask/capture.sh` (full path) (or `capture.sh --task`). It opens Capture in the running window, or starts OneTask first.
- `N` note · `T` task · `/` search: only when OneTask itself has the keyboard, never while you type or while an app has it
- `Ctrl+Tab` / `Ctrl+Shift+Tab`: next / previous tab (Today, Tasks, Notes, then each app), also from inside an app
- `Alt+/`: search or jump, also from inside an app
- `Ctrl+Enter` save · `Esc` close (Capture keeps the draft)
- `Ctrl+1` Today · `Ctrl+2` Notes · `Ctrl+3…` apps in sidebar order · `F5` reload the app you're in

## Tests and the mock

```bash
npm test             # unit tests (dates, My day, feed merging, duplicates, storage)
npm run mock         # http://127.0.0.1:4800 with sample data and simulated apps
```

The mock (in `test/`) uses made-up data in `test/.sandbox/` and never touches `data/` or your app sign-ins.

## Development and releases

```bash
npm install        # Electron for development
npm start          # run from the source folder (data in ./data, settings in ./config)
npm test           # unit tests (plain Node)
npm run mock       # the dashboard with simulated apps, in a browser
```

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

## Diagnostics

OneTask records what goes wrong so a problem can be found afterwards without a screenshot: structured JSON-lines logs in `data/logs/onetask-YYYY-MM-DD.jsonl` (readable only by you, 14 days, at most 25 MB a day and 150 MB in all; not included in backups). Settings → Data & backup → Diagnostics turns it off or on, lists recent problems and opens the folder.

- **During calls** (Teams or any app that calls), every 5 s: delay, packet loss, jitter, how much incoming audio had to be filled in (choppy sound), your mic level and whether it is sending, the screen share's frames and what limits it (CPU or bandwidth), incoming video freezes, plus memory/CPU pressure and the system mic's volume. Findings such as "microphone sending silence for 15 s", "screen share sent no frames", "page froze for 7 s", "high delay" or "others are losing 8% of your audio" are written as warnings. A read-only statistics hook (`electron/rtc-hook.js`) collects the numbers; it never touches audio, video or messages.
- **For every app** (built in or added in Settings), with wording for its kind (chat, mail, ticketing, HR, tasks, other web app; taken from its "Dashboard data" setting or its address): not reachable, sign-in needed, dashboard read failing or stale, working again, auto sign-in results; its own requests that fail (a send, save, comment or attachment upload, "too large"), bursts of "not signed in" replies (session expired), server errors and lost connections, counted by site and status code only; downloads that finish, are cancelled or break part-way; slow page loads; script errors (summarised every 10 min); memory above 1.5 GB. Code: `electron/appwatch.js`.
- **Always**: page crashes and hangs, crashed helper processes (GPU, audio), failed page loads, blocked permissions, sleep/wake, and when the computer stalls for memory or CPU.
- **Report a problem now** (status menu, search box, or Settings) marks the moment with a snapshot of the call, mic and system.

```bash
node ~/onetask/tools/diag-report.js              # calls and problems, last 24 h
node ~/onetask/tools/diag-report.js --at 14:05   # 10 min around 14:05, with the 5-second samples
node ~/onetask/tools/diag-report.js --since 3h --samples
node ~/onetask/tools/diag-report.js --app outlook       # one app (id or name)
node ~/onetask/tools/diag-report.js --kind ticketing    # all apps of one kind
```

### Knowledge graph and fixes record

`docs/fixes.json` records every fix and feature that went live: what you saw, the root cause, what was changed, anything changed outside the code, how it was checked, the key lines of code, the commit(s) and the log events to watch. Add an entry whenever a change goes live.

`tools/knowledge-graph.js` turns the logs, that record, the source (which file and line logs each event) and the git history of `~/onetask-test` (full diffs) into one self-contained page, `data/reports/knowledge-graph.html` (readable only by you, no internet needed): a graph of categories, events, apps, calls, fixes and code files, plus Fixes & code, Log timeline, Events and Calls tabs. Run it again to refresh.

```bash
node ~/onetask/tools/knowledge-graph.js          # write data/reports/knowledge-graph.html
node ~/onetask/tools/knowledge-graph.js --open   # …and open it
```

## Backups

Zip files in `~/onetask-backups` (readable only by you) holding settings and data (notes, history, encrypted saved logins). The program isn't in them: the last two versions stay installed and every release is a download away.

- `change-<date>-<time>-<label>.zip`: taken before switching versions (label `before-<version>`) or by hand; 4 days at most.
- `weekly-<date>.zip`: a new one every 7 days, each kept 7 days. The old one is removed only after a newer one is saved. A daily timer (`onetask-backup.timer`, at noon or at the next start-up if the laptop was off) does this.

```bash
~/onetask/backup.sh list                          # what's there
~/onetask/backup.sh change my-change              # zip now
~/onetask/backup.sh approve                       # delete change zips
unzip -q ~/onetask-backups/weekly-<date>.zip -d /tmp/ot-restore   # restore: unzip, stop OneTask, copy back
```

## Data

- Notes: `data/notes.json`, with a daily backup copy kept for 90 days in `data/backups/`.
- Settings: `config/settings.json` (defaults in each version's `config/defaults.json`).
- Logs: `data/logs/` (Settings → Data & backup → Diagnostics).
- App sign-ins: Electron's profile in `~/.config/OneTask` (Windows `%APPDATA%\OneTask`).

Everything stays on this machine.

## Security

- **Saved logins** are encrypted with the system keyring (Linux) or your Windows account, kept
  in the app's core process only (never in the page, the local server or the logs), and typed only
  on that app's own address, or on Microsoft's sign-in sites for the Microsoft 365 login.
- **Tied to the address**: a login is typed only at the address it was saved for. If an app's
  address changes, auto sign-in stops and says so until you save the login again.
- **http:// apps**: a password crosses the network unencrypted there. OneTask types it only if
  you ticked "Type the password on this unencrypted (http) address" for that login (logins saved
  before this rule keep working, with a warning in Settings > Accounts), and never on an http
  page of an https app. The real fix is https on the server.
- **Jira token**: in `data/secrets.json` (private, not in backups), sent only to the Jira address
  it was saved for.
- **Private files**: settings, data folder, backups are readable by you only (Linux mode 600/700).
- **Electron hardening** (`tools/electron-fuses.py`, set on every Electron a release ships):
  app cookies encrypted on disk; NODE_OPTIONS and --inspect can't be used to run code through
  OneTask, nor ELECTRON_RUN_AS_NODE on Windows (Linux keeps it for the server service). OneTask refuses to start with a debugging port unless
  `ONETASK_DEV=1` is set.
- **Local server**: answers 127.0.0.1 only, refuses other host names (DNS rebinding) and writes
  from other websites.
- **Updates** install only if signed by the OneTask release key (see Updates).
- **Not covered**: malware already running as you can read what you can (as with any browser's
  saved passwords).

## Always on, private

- On Linux the server runs as a background service (`~/.config/systemd/user/onetask.service`, from `linux/onetask.service`). It starts at boot, even before you log in, and restarts within 3 s if it stops. The desktop app attaches to it, so closing the window doesn't stop it.
- It listens on `127.0.0.1:4799` only (loopback). Requests to your Wi-Fi, VPN or IPv6 address are refused by the operating system, and any request whose `Host` isn't `localhost` / `127.0.0.1` gets 403. Open it at http://localhost:4799 or http://127.0.0.1:4799, or from the OneTask app icon.

```bash
systemctl --user status onetask     # is it running?
systemctl --user restart onetask    # restart after editing server code
journalctl --user -u onetask -f     # logs
```

## Browser-only mode

Open http://localhost:4799 (the background service is always running). Notes and the dashboard work there. All six portals refuse to be shown inside another web page, though (they send `X-Frame-Options`), so in a browser they open in new tabs, and Jira needs a Personal Access Token (Settings). The desktop app has neither limitation.

## How the dashboard gets its data

- **Jira**: calls Jira's REST API (`/rest/api/2/search`) from inside the Jira tab, using your login.
- **ServiceOps**: its API traffic is encrypted, so OneTask reads the technician request list (`/t/request`, your saved "Assignee = me, not Closed" view) that the page draws. If you leave the ServiceOps tab on a ticket, it returns to the list by itself after 2 idle minutes.
- **Outlook**: reads the unread rows in the mail list and the Inbox unread total. Best-effort: if Microsoft changes the page, the card says so and the tab still works.
- **Teams**: unread total from the tab title; the chat card reads the chat list in the left pane (unread first, then most recent). Previews and times show only if Teams is set to show them.
- **Keka**: unread count from the tab title.

App icons are in `web/icons/` (taken from each portal).
