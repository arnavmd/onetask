<p align="center">
  <img src="docs/images/banner.png" alt="OneTask: your work apps, today's tasks and notes, in one window" width="100%">
</p>

<p align="center">
  <a href="https://github.com/arnavmd/onetask/releases/latest"><img alt="Download the latest release" src="https://img.shields.io/github/v/release/arnavmd/onetask?label=download&color=6d68f5"></a>
  <img alt="Linux and Windows" src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows-3b3d4a">
  <a href="https://github.com/arnavmd/onetask/actions/workflows/ci.yml"><img alt="Tests" src="https://github.com/arnavmd/onetask/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3b3d4a"></a>
</p>

<p align="center">
  <b><a href="#install">Install</a> · <a href="#upgrade">Upgrade</a> · <a href="#screenshots">Screenshots</a> · <a href="docs/GUIDE.md">User guide</a></b>
</p>

OneTask keeps Teams, Outlook, Jira and any other web app together in one window, each one signed in. A **Today** page shows what needs you: your tasks, unread messages, tickets assigned to you and today's reminders.

- **All your apps in one place.** Each stays signed in, with unread counts in the sidebar.
- **Today at a glance.** Your tasks and what's new in your apps, in one list.
- **Capture in a second.** Press `Ctrl+Shift+Space` from anywhere; the task links back to the chat or ticket.
- **Notes that keep their history.** Tags, search, and every edit kept.
- **Private.** Everything stays on your computer, and saved logins are encrypted.
- **Updates itself.** One click, signed, with roll back.

## Install

Download the file for your computer from **[the latest release](https://github.com/arnavmd/onetask/releases/latest)**.

### Windows 10 / 11

1. Download **`onetask-<version>-windows-x64.zip`**.
2. Right-click it, choose **Extract All…**, pick your user folder (for example `C:\Users\you`) and click **Extract**.
3. Open the new **OneTask** folder and double-click **OneTask.exe**.
4. If Windows says *"Windows protected your PC"*, click **More info**, then **Run anyway**. (OneTask isn't code-signed yet.)
5. The setup guide opens. Pick your apps and you're done.

No admin rights needed. OneTask adds itself to the Start menu and starts when you sign in to Windows (you can turn that off in Settings → General).

### Linux (Ubuntu 22.04 or later)

1. Download **`onetask-<version>-linux-x64.tar.gz`**.
2. In a terminal, in the folder you downloaded it to:

   ```bash
   tar -xzf onetask-*-linux-x64.tar.gz
   ./onetask-*-linux-x64/install.sh
   ```

3. On Ubuntu 24.04 or later, the installer shows one `sudo` command to run once. Electron's sandbox needs it.
4. Open **OneTask** from your app menu. The setup guide opens.

OneTask installs into `~/onetask`, adds itself to your app menu and to start-up, and needs no root apart from that one command.

### First start

The setup guide suggests **Teams** and **Outlook**. Add any other web app by pasting its address. You can save a login for each app (it's encrypted), so OneTask signs you back in when an app logs you out. Add more apps later in Settings → Apps.

## Upgrade

<p align="center"><img src="docs/images/update.png" alt="An update offered in Settings, About and updates" width="760"></p>

1. When a new version is out, an **Update** button appears at the top of the window. OneTask checks twice a day; you can also go to **Settings → About & updates → Check for updates**.
2. Click it, read what's new, and click **Install and restart**.

That's all: nothing to download, replace or delete by hand. Your data and settings are kept, and the previous version stays installed, so **Roll back** on the same page takes you back to it. If a new version fails to start, OneTask goes back to the previous one by itself.

<details>
<summary><b>When a release needs a full download</b></summary>

A few releases change Electron, the engine OneTask runs on. Those show **Download full package** instead of **Install and restart**.

- **Windows:** download the new zip and extract it into the same place as before. When Windows asks, choose **Replace the files in the destination**.
- **Linux:** unpack the new archive and run its `./install.sh` again.

Your data and settings are kept either way.
</details>

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/today-light.png" alt="Today, light theme"><p align="center">Today, light theme</p></td>
    <td width="50%"><img src="docs/images/capture.png" alt="Capture a task from anywhere"><p align="center">Capture a task from anywhere</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/notes.png" alt="Notes with tags and history"><p align="center">Notes with tags and history</p></td>
    <td width="50%"><img src="docs/images/today-dark.png" alt="Today, dark theme"><p align="center">Today, dark theme</p></td>
  </tr>
</table>

<sub>Screenshots use made-up sample data.</sub>

## Your data

Everything stays on your computer.

| | Windows | Linux |
|---|---|---|
| Notes, logs, saved logins | `%APPDATA%\OneTask\data` | `~/onetask/data` |
| Settings | `%APPDATA%\OneTask\settings.json` | `~/onetask/config/settings.json` |
| Weekly backups | `%USERPROFILE%\OneTask-backups` | `~/onetask-backups` |

Saved logins are encrypted with your Windows account or the Linux keyring, and are only ever typed into the app they belong to. Updates install only if they're signed by the OneTask release key. More in the [user guide](docs/GUIDE.md#security).

<details>
<summary><b>Uninstall</b></summary>

**Windows**

1. In OneTask, turn off **Settings → General → Start with Windows**, then close OneTask.
2. Delete your **OneTask** folder and `%LOCALAPPDATA%\OneTask`.
3. Delete the Start menu entry: `%APPDATA%\Microsoft\Windows\Start Menu\Programs\OneTask.lnk`.
4. To remove your data as well, delete `%APPDATA%\OneTask` and `%USERPROFILE%\OneTask-backups`.

**Linux**

```bash
systemctl --user disable --now onetask.service onetask-backup.timer
rm ~/.config/systemd/user/onetask.service ~/.config/systemd/user/onetask-backup.*
rm ~/.local/share/applications/onetask.desktop ~/.config/autostart/onetask.desktop
rm -rf ~/onetask/runtime ~/onetask/versions        # the program; your data stays in ~/onetask
```

To remove your data as well: `rm -rf ~/onetask ~/onetask-backups ~/.config/OneTask`. The AppArmor profile, if you installed it, is removed with `sudo rm /etc/apparmor.d/onetask`.
</details>

## More

- **[User guide](docs/GUIDE.md)**: every feature, keyboard shortcuts, staying signed in, diagnostics, backups.
- **[Report a problem](https://github.com/arnavmd/onetask/issues)**: describe what happened. Settings → Data & backup → Diagnostics → *Open logs folder* has logs you can attach (no messages or passwords in them).
- **[Developing OneTask](docs/DEVELOPMENT.md)**: code map, tests, how releases are made.
- **[What's new](CHANGELOG.md)** in each version.

OneTask is free and open source under the [MIT licence](LICENSE).
