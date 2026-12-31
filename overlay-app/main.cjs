// The in-game overlay: a small always-on-top window showing a plan's step cards from the website, over Path of
// Exile 2 played in Windowed Fullscreen.
//
// HOW IT FOLLOWS THE CRAFT. The player uses an orb, hovers the item and presses the check key (Alt+S), and the
// overlay presses the game's own copy key, Ctrl+Alt+C, once (copy.cjs). Pressing Ctrl+Alt+C (or Ctrl+C) by hand works
// the same. The game copies the item's text to the clipboard; this app notices the clipboard changed, and if it holds
// an item, hands the text to the page, which moves the step cards to the card that item is on (src/overlay/matchItem.ts).
//
// HOW IT KEEPS OUT OF THE WAY (since 0.3.0, game.cjs). It shows while the game or the overlay is in front and hides
// while the player is in another program. The check key is armed only while the game is in front. Esc in the
// overlay hands the focus back to the game. A tray icon holds Settings (the keys, the game's window title) and Quit.
//
// WHAT IT NEVER DOES: it reads no game memory, no network traffic and no screen, clicks nothing and plays no move.
// The only key it presses is the game's copy key, once per press of the check key. It reads the clipboard, asks
// Windows which window is in front, and draws a window.

'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, Menu, Tray, clipboard, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const { SITE, SCHEME, isItemText, onSite, planUrl, planFromDeepLink } = require('./rules.cjs');
const { startUpdates } = require('./update.cjs');
const { DEFAULTS, acceleratorFrom, cleanSettings, isAccelerator, keyLabel } = require('./keys.cjs');
const { loadHook, makeCopier } = require('./copy.cjs');
const { watchClipboard } = require('./clip.cjs');
const game = require('./game.cjs');

/** How often the clipboard and the window in front are looked at: a quarter of a second, at no cost worth measuring. */
const POLL_MS = 250;

let win = null;
let settingsWin = null;
let tray = null;
/** The keys and the game's title (keys.cjs), as saved. */
let keys = { ...DEFAULTS };
/** The player hid the window with the show/hide key: it stays hidden until they show it again or open a plan. */
let hiddenByPlayer = false;
/** The game has been in front since launch. Before that the window stays up, so a plan can be opened from the browser. */
let seenGame = false;
/** The game's window, last time it was in front: Esc gives it the focus back. */
let gameHwnd = null;
/** Is the check key registered right now (only while the game is in front)? */
let armed = false;
let copier = null;

const settingsFile = () => path.join(app.getPath('userData'), 'overlay.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}

function saveSettings(patch) {
  try { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...patch })); } catch { /* not worth stopping for */ }
}

function reveal() {
  if (!win) return;
  hiddenByPlayer = false;
  if (win.isMinimized()) win.restore();
  win.show();
}

function openPlan(link) {
  const url = planUrl(link) || planFromDeepLink(link);
  if (!url || !win) return false;
  saveSettings({ plan: url });
  void win.loadURL(url);
  // Shown over whatever is in front (the browser the plan came from), until the player is back in the game; from then
  // on it hides outside the game again (follow).
  seenGame = false;
  reveal();
  return true;
}

// The page asks which version it runs in (preload.cjs), to tell players on a version with no updater to download once more.
ipcMain.on('app-version', (e) => { e.returnValue = app.getVersion(); });

function createWindow() {
  const s = readSettings();
  // 0.3.0 draws one small step card, so it keeps its size under a new name: a 0.2.0 window's 980x560 would stick.
  const b = s.box || {};
  win = new BrowserWindow({
    width: b.width || 760, height: b.height || 300, x: b.x, y: b.y,
    minWidth: 460, minHeight: 200,
    // No Windows title bar: the page draws a thin one to drag (preload.cjs) and Windows its buttons over it.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#17140f', symbolColor: '#d1a650', height: 30 },
    title: 'PoE Crafting Overlay',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#100e0b',
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
    },
  });
  // Above a game in Windowed Fullscreen, which sits over ordinary always-on-top windows.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenuBarVisibility(false);

  // Only the website loads here. Its other links (the trade site, the guide) open in the player's browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (onSite(url) || url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Esc: back to the game. The page still gets the key (a tip it closes), the game gets the focus.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && gameHwnd) game.focus(gameHwnd);
  });

  const save = () => { if (win && !win.isMinimized()) saveSettings({ box: win.getBounds() }); };
  win.on('moved', save);
  win.on('resized', save);
  win.on('closed', () => { win = null; });

  if (s.plan && planUrl(s.plan)) void win.loadURL(s.plan);
  else void win.loadFile(path.join(__dirname, 'start.html'));
}

/** New text on the clipboard (clip.cjs): an item goes to the page, a plan link opens that plan. */
function onClip(text) {
  if (!win) return;
  if (isItemText(text)) { win.webContents.send('overlay-copy', text); return; }
  if (planUrl(text)) openPlan(text);
}

// ---- the check key, the show/hide key, following the game -------------------------------------------------------

function checkItem() {
  if (copier) copier();
}

/** Register or drop the check key. Registered, Windows hands it to us and not to the program in front. */
function armCheck(on) {
  if (on === armed) return;
  if (on) armed = globalShortcut.register(keys.checkKey, checkItem);
  else { globalShortcut.unregister(keys.checkKey); armed = false; }
}

function toggle() {
  if (!win) return;
  if (win.isVisible()) { hiddenByPlayer = true; win.hide(); } else { hiddenByPlayer = false; win.showInactive(); }
}

/** The overlay's own windows, as Windows names them, to tell them apart from other programs in front. */
function mine() {
  return [win, settingsWin].map((w) => (w && !w.isDestroyed() ? game.addressOf(w.getNativeWindowHandle()) : 0n));
}

/** Show or hide the window and arm the check key for what is in front (game.cjs `decide`). */
function follow() {
  const front = game.foreground();
  const d = game.decide({ front, gameTitle: keys.gameTitle, mine: mine(), seenGame, hiddenByPlayer });
  if (!d) return;
  if (d.isGame) { seenGame = true; gameHwnd = front.hwnd; }
  armCheck(d.arm);
  if (!win) return;
  if (d.show && !win.isVisible()) win.showInactive();
  else if (!d.show && win.isVisible()) win.hide();
}

// ---- tray and settings --------------------------------------------------------------------------------------------

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: `Show or hide the overlay (${keyLabel(keys.toggleKey)})`, click: toggle },
    { label: 'Settings…', click: openSettings },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

function makeTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip(`PoE Crafting Overlay ${app.getVersion()}`);
  tray.setContextMenu(trayMenu());
  tray.on('click', toggle);
}

function openSettings() {
  if (settingsWin) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 470, height: 520, resizable: false, minimizable: false, maximizable: false,
    title: 'Overlay settings', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#100e0b',
    webPreferences: {
      preload: path.join(__dirname, 'preload-settings.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
    },
  });
  settingsWin.setAlwaysOnTop(true, 'screen-saver');
  settingsWin.setMenuBarVisibility(false);
  settingsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  settingsWin.on('closed', () => { settingsWin = null; });
  void settingsWin.loadFile(path.join(__dirname, 'settings.html'));
}

/** Can this key be ours? Another program may hold it already (Windows gives each key to one program). */
function free(accel) {
  if (!globalShortcut.register(accel, () => {})) return false;
  globalShortcut.unregister(accel);
  return true;
}

/** Save settings from the settings window: check them, move the keys, answer { ok, settings } or { ok: false, why }. */
function applySettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  if (!isAccelerator(r.checkKey) || !isAccelerator(r.toggleKey)) return { ok: false, why: 'Use Ctrl or Alt with a letter or a number, or an F key.' };
  if (r.checkKey === r.toggleKey) return { ok: false, why: 'The two keys must be different.' };
  const next = cleanSettings(r);
  const wasArmed = armed;
  armCheck(false);
  globalShortcut.unregister(keys.toggleKey);
  for (const accel of [next.checkKey, next.toggleKey]) {
    if (!free(accel)) {
      globalShortcut.register(keys.toggleKey, toggle);
      if (wasArmed) armCheck(true);
      return { ok: false, why: `Another program already uses ${keyLabel(accel)}. Pick another key.` };
    }
  }
  keys = next;
  saveSettings(next);
  globalShortcut.register(keys.toggleKey, toggle);
  if (tray) tray.setContextMenu(trayMenu());
  follow();
  return { ok: true, settings: keys };
}

ipcMain.handle('settings-read', () => keys);
// The page names the check key in its strip (src/overlay/checkKey.ts); '' when there is no key library to press with.
ipcMain.on('check-key', (e) => { e.returnValue = copier ? keyLabel(keys.checkKey) : ''; });
ipcMain.handle('settings-shortcut', (_e, press) => acceleratorFrom(press));
ipcMain.handle('settings-save', (_e, raw) => applySettings(raw));

// One overlay at a time: a second launch (a click on "Open this plan in the overlay") hands its link to the first.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const link = argv.find((a) => a.startsWith(`${SCHEME}://`));
    if (link) openPlan(link);
    else reveal();
  });

  app.whenReady().then(() => {
    if (!app.isDefaultProtocolClient(SCHEME)) app.setAsDefaultProtocolClient(SCHEME);
    keys = cleanSettings(readSettings());
    createWindow();
    makeTray();
    const first = process.argv.find((a) => a.startsWith(`${SCHEME}://`));
    if (first) openPlan(first);
    // What is on the clipboard at launch is old: only a copy made from now on counts.
    const clip = watchClipboard({ read: () => clipboard.readText(), onText: onClip });
    void clip.start();
    copier = makeCopier(loadHook(), () => keys.checkKey);
    setInterval(() => { void clip.poll(); follow(); }, POLL_MS);
    globalShortcut.register(keys.toggleKey, toggle);
    ipcMain.on('open-plan', (_e, link) => { openPlan(link); });
    // Updates itself from our own server, installing when the player closes the overlay (update.cjs).
    startUpdates({ updater: require('electron-updater').autoUpdater, packaged: app.isPackaged });
  }).catch(() => app.quit());

  app.on('will-quit', () => globalShortcut.unregisterAll());
  // Closing the overlay window quits, as before 0.3.0; the tray's Quit does the same.
  app.on('window-all-closed', () => app.quit());
}

module.exports = { SITE };
