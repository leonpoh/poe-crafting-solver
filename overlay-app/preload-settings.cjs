// Runs beside the settings window (settings.html), isolated from it. Three calls: read the settings, save them,
// and turn a key press into a shortcut (keys.cjs), so the page never touches Electron or Node.

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlaySettings', {
  read: () => ipcRenderer.invoke('settings-read'),
  /** Saves and re-arms the keys; answers { ok } or { ok: false, why }. */
  save: (s) => ipcRenderer.invoke('settings-save', s),
  shortcutOf: (press) => ipcRenderer.invoke('settings-shortcut', press),
});
