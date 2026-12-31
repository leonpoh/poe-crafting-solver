// Runs in the overlay window beside the page, isolated from it (contextIsolation). It passes each item the game
// copies to the page as an `overlay:copy` event (src/overlay/overlayEvents.ts), and gives the start screen one
// call: open a plan link. It also tells the page its version and its check key. Nothing else of Electron or Node reaches the page.

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

ipcRenderer.on('overlay-copy', (_event, text) => {
  if (typeof text !== 'string') return;
  window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text }));
});

// The window has no Windows title bar (main.cjs: titleBarStyle 'hidden'), so the page gets a thin one to drag it by. Windows
// draws the minimise and close buttons over its right end (titleBarOverlay). The page reads its height from `--ov-bar`
// and keeps its sticky strip under it (src/overlay/overlay.css).
const BAR = 30;
window.addEventListener('DOMContentLoaded', () => {
  const bar = document.createElement('div');
  bar.id = 'ovapp-bar';
  bar.textContent = 'PoE Crafting Overlay';
  bar.setAttribute('aria-hidden', 'true');
  bar.style.cssText = `position:fixed;top:0;left:0;right:0;height:${BAR}px;z-index:2147483647;display:flex;align-items:center;`
    + 'padding:0 150px 0 10px;box-sizing:border-box;background:#17140f;border-bottom:1px solid #2c2619;color:#9c8f78;'
    + 'font:600 11.5px/1 system-ui,sans-serif;letter-spacing:.02em;-webkit-app-region:drag;user-select:none;';
  document.body.appendChild(bar);
  document.documentElement.style.setProperty('--ov-bar', `${BAR}px`);
  document.documentElement.style.scrollPaddingTop = `${BAR}px`;
  document.body.style.paddingTop = `${BAR}px`;
});

contextBridge.exposeInMainWorld('overlayApp', {
  /** This app's version (0.2.0 on). Version 0.1.0 had none: the page reads its absence as 0.1.0 (src/overlay/OldOverlayNote.tsx). */
  version: String(ipcRenderer.sendSync('app-version')),
  /**
   * The check key as a player reads it ("Alt+S"; 0.3.0 on), or '' when the key library couldn't load. A call, not a
   * value: the player can change the key in Settings while the page is open (src/overlay/checkKey.ts).
   */
  checkKey: () => String(ipcRenderer.sendSync('check-key')),
  /** Open a plan's share link (the main process checks it is one). */
  openPlan: (link) => ipcRenderer.send('open-plan', String(link)),
});
