OneTask for Windows: test checklist
===================================

Windows 10 or 11, 64-bit. No installer and no admin rights needed.


SET UP (2 minutes)
------------------
1. Copy "OneTask-windows-x64-<date>.zip" to the laptop (USB drive, shared folder, or OneDrive).
2. Right-click the zip > "Extract All..." and extract it to your user folder, for example
   C:\Users\<you>\  -> this gives C:\Users\<you>\OneTask\
   Keep the folder there: the Start menu entry points to it.
3. Open the OneTask folder and double-click OneTask.exe.
   If Windows says "Windows protected your PC": click "More info", then "Run anyway".
   (The build isn't signed with a company certificate yet. Copying by USB usually avoids this.)


TESTS
-----
Tick each one. If something doesn't work, note the test number and the time it happened.

[ ] 1. First start
       The OneTask window opens with the setup guide on "Welcome".

[ ] 2. Setup guide
       "Set up my apps" > tick Teams and Outlook > "Add another web app" for Jira, Keka,
       ServiceOps or any other web app (paste each address; the name fills in by itself).
       Each address shows "Reachable" (or "Not reachable" off the office network/VPN).
       Optionally save a login. Review > "Finish setup".
       Expected: OneTask reloads, the apps appear in the sidebar and open; apps with a saved
       login sign in by themselves.

[ ] 3. Start menu and taskbar
       Press the Windows key, type "OneTask": it's there with the OneTask icon.
       Right-click > "Pin to taskbar" works.

[ ] 4. Start with Windows
       Sign out and back in (or restart): OneTask opens by itself.
       Settings > General > "Start with Windows" off, sign out/in again: it doesn't open.
       Turn it back on if you want it.

[ ] 5. Capture from anywhere
       Open Notepad (any other program) and press Ctrl+Shift+Space: OneTask comes to the
       front with Capture open. (On Windows this works everywhere without extra setup.)

[ ] 6. Switching tabs
       Ctrl+Tab / Ctrl+Shift+Tab move through Today, Tasks, Notes and each app (also from
       inside an app); the name shows briefly. Alt+/ opens the "jump to" list.

[ ] 7. Teams call
       - Mic, camera and speakers work; you can pick devices in Teams' device settings.
       - Share: OneTask shows its own "Share your screen" window with previews of screens
         and windows. Pick one: the others see it. Try "Also share my computer's sound"
         once (play a video): the others hear it.
       - Cancel in that window: nothing is shared.
       - Leave the call screen during the call: Teams' small call view appears.

[ ] 8. Today page
       Teams unread chats, Outlook unread mail, Jira issues, ServiceOps tickets show up
       (after each app has signed in).

[ ] 9. Downloads
       Download an attachment in Outlook or Jira: it asks where to save. The download button
       in OneTask's header lists it under that app.

[ ] 10. Drag and drop
        Drag a file from File Explorer into Jira (attachment) or Outlook (new mail): it attaches.

[ ] 11. Stays signed in
        Close OneTask (X), open it again from the Start menu: apps are still signed in.

[ ] 12. Settings > Data & backup > Technical details
        Shows Windows locations: C:\Users\<you>\AppData\Roaming\OneTask\data\...

[ ] 13. Diagnostics
        Settings > Data & backup > Diagnostics > "Report a problem now" (type "Windows test"),
        then "Open logs folder": a folder with onetask-<date>.jsonl opens.

[ ] 14. Weekly backup
        10 minutes after the first start, C:\Users\<you>\OneTask-backups\ has a
        weekly-<date>.zip.


SENDING RESULTS BACK
--------------------
Copy the logs folder  C:\Users\<you>\AppData\Roaming\OneTask\data\logs
(paste this path into File Explorer's address bar to get there). The logs hold only numbers,
states, device names and site names: no messages, mail, chats or passwords.
Attach it to a GitHub issue (or send it to whoever helps you) with the numbers of the tests
that failed and roughly when.


GOOD TO KNOW
------------
- In File Explorer, OneTask.exe still shows Electron's round icon. The Start menu, taskbar
  and window use the OneTask icon. (A proper installer later fixes the file icon.)
- Your data:          %APPDATA%\OneTask  (settings, notes, saved logins, app sign-ins)
- Weekly backups:     %USERPROFILE%\OneTask-backups  (one every 7 days, each kept 7 days)
- Saved passwords are encrypted by Windows for your Windows account only.
- Windows has no "microphone muted in system settings" check yet; call statistics still show
  whether your mic is sending sound.


REMOVING IT
-----------
Close OneTask, turn off Settings > General > "Start with Windows", then delete:
  the OneTask folder, %APPDATA%\OneTask, %USERPROFILE%\OneTask-backups and
  %APPDATA%\Microsoft\Windows\Start Menu\Programs\OneTask.lnk
