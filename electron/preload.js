'use strict';
// The only bridge between the OneTask page and the desktop app.
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['quick-note', 'shortcut', 'open-url', 'save-selection', 'save-selection-task', 'download', 'diag-issue', 'share-pick', 'update-status'];

contextBridge.exposeInMainWorld('onetask', {
  desktop: true,
  update: {
    status: () => ipcRenderer.invoke('update-status'),
    check: () => ipcRenderer.invoke('update-check'),
    install: () => ipcRenderer.invoke('update-install'),
    installFile: () => ipcRenderer.invoke('update-install-file'),
    rollback: () => ipcRenderer.invoke('update-rollback'),
    token: (t) => ipcRenderer.invoke('update-token', t === undefined ? undefined : t),
  },
  capture: (webContentsId) => ipcRenderer.invoke('capture', Number(webContentsId)),
  keepAwake: (on) => ipcRenderer.invoke('keep-awake', !!on),
  openExternal: (url) => ipcRenderer.invoke('open-external', String(url)),
  info: () => ipcRenderer.invoke('info'),
  reachable: (url) => ipcRenderer.invoke('reachable', String(url)),
  autoLogin: (portalId, webContentsId, retry) => ipcRenderer.invoke('auto-login', String(portalId), Number(webContentsId), retry === true),
  loginOk: (portalId) => ipcRenderer.invoke('login-ok', String(portalId)),
  sharePicked: (rid, choice) => ipcRenderer.send('share-picked', String(rid), choice && choice.id ? { id: String(choice.id), audio: !!choice.audio } : null),
  autostart: (on) => ipcRenderer.invoke('autostart', on),
  downloads: {
    list: () => ipcRenderer.invoke('downloads-list'),
    act: (id, act) => ipcRenderer.invoke('download-act', String(id || ''), String(act)),
    prefs: () => ipcRenderer.invoke('download-prefs'),
    setPrefs: (patch) => ipcRenderer.invoke('download-prefs-set', { ask: typeof patch.ask === 'boolean' ? patch.ask : undefined, reset: !!patch.reset }),
    pickFolder: () => ipcRenderer.invoke('download-pick-folder'),
  },
  diag: {
    state: () => ipcRenderer.invoke('diag-state'),
    set: (on) => ipcRenderer.invoke('diag-set', !!on),
    report: (note) => ipcRenderer.invoke('diag-report', String(note || '').slice(0, 300)),
    open: () => ipcRenderer.invoke('diag-open'),
    pageError: (msg) => ipcRenderer.send('diag-page-error', String(msg || '').slice(0, 500)),
    appState: (pid, code, detail) => ipcRenderer.send('diag-app-state', String(pid || ''), String(code || ''), String(detail || '').slice(0, 300)),
  },
  logins: {
    list: () => ipcRenderer.invoke('logins-list'),
    save: (key, data) => ipcRenderer.invoke('logins-save', String(key), data),
    clear: (key) => ipcRenderer.invoke('logins-clear', String(key)),
  },
  on: (channel, fn) => {
    if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
