# Changelog

What changed in each OneTask release. Written by `npm run release`.

## 1.1.0 (2026-12-25)

The first versioned release: OneTask now installs per version and updates itself.

### New
- Updates from inside OneTask: Settings > About & updates, or the "Update" button in the top bar. Signed packages only, installed next to the running version, with Roll back and automatic rollback if a version fails to start
- Linux install script and Windows zip from the release page; data and settings stay where they are
- Windows version: Start menu, start with Windows, screen-share picker with previews, weekly backups
- Per-app diagnostics for every app (mail, chat, ticketing, HR and any web app), knowledge graph of logs and fixes
- First-run setup guide; Ctrl+Tab / Ctrl+Shift+Tab to switch tabs
- Security: saved logins tied to their app's address, a tick needed to type passwords on http:// addresses, Jira token in a private file, private settings and data folders, Electron hardening, cookies encrypted on disk

### Fixed
- Microsoft auto sign-in stopped with "rejected" although the password was right; "Stay signed in?" is now answered, and the reason shows above the app when it stops
- The background server started as a full Electron app after the security hardening
- Shutdown no longer logged as crashes; "Not reachable" no longer flips back to fine by itself
