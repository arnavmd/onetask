'use strict';
// Registered on each app's session (never on OneTask's own page). Runs before the
// app's scripts so the read-only call-statistics hook (rtc-hook.js) is in place before
// a call starts. It gives the page nothing: no Node, no IPC, no new APIs.
const { ipcRenderer, webFrame } = require('electron');
try {
  const src = ipcRenderer.sendSync('ot-rtc-hook');
  if (src) webFrame.executeJavaScript(src).catch(() => {});
} catch (e) { /* never break the page */ }
