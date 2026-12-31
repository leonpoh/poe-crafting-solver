// The overlay's keys and settings, kept apart from Electron so `npm test` checks them without a window.
//
// Two keys, both changeable in Settings (tray icon): the check key (Alt+S) presses the game's own copy key for the
// player, and the show/hide key (Ctrl+Shift+O) hides and shows the window. Alt+S was picked because Awakened PoE
// Trade and Exiled Exchange 2 use Ctrl+D, Ctrl+Alt+D, Alt+D, Alt+W and Shift+Space, and players run them side by side.

'use strict';

const DEFAULTS = Object.freeze({
  /** Hover an item and press this: the overlay presses Ctrl+Alt+C, the game copies the item, the cards follow. */
  checkKey: 'Alt+S',
  /** Show or hide the overlay window. */
  toggleKey: 'CommandOrControl+Shift+O',
  /** The game window's title: the check key works, and the overlay shows, only while this window is in front. */
  gameTitle: 'Path of Exile 2',
});

const MODIFIERS = ['CommandOrControl', 'Alt', 'Shift'];
/** Keys a shortcut may end on: a letter, a digit or F1–F12. */
const KEY = /^(?:[A-Z]|[0-9]|F(?:[1-9]|1[0-2]))$/;

/**
 * An Electron accelerator from one key press in the settings window ({ key: 'KeyS' or 's', ctrl, alt, shift }), or
 * null when it can't be a shortcut: it needs Ctrl or Alt (a plain letter would fire while typing in the game's chat,
 * and Shift alone changes what a key types), and a letter, digit or F-key.
 */
function acceleratorFrom(press) {
  if (!press || typeof press !== 'object') return null;
  let key = String(press.code || press.key || '');
  if (/^Key[A-Z]$/.test(key)) key = key.slice(3);
  else if (/^Digit[0-9]$/.test(key)) key = key.slice(5);
  key = key.length === 1 ? key.toUpperCase() : key;
  if (!KEY.test(key)) return null;
  const isF = key.startsWith('F') && key.length > 1;
  if (!press.ctrl && !press.alt && !isF) return null;
  const parts = [];
  if (press.ctrl) parts.push('CommandOrControl');
  if (press.alt) parts.push('Alt');
  if (press.shift) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** Is this one of the accelerators `acceleratorFrom` makes? Settings read from disk go through it. */
function isAccelerator(text) {
  if (typeof text !== 'string') return false;
  const parts = text.split('+');
  const key = parts.pop();
  if (!KEY.test(key || '')) return false;
  if (new Set(parts).size !== parts.length) return false;
  if (!parts.every((p) => MODIFIERS.includes(p))) return false;
  const isF = key.startsWith('F') && key.length > 1;
  return isF || parts.includes('CommandOrControl') || parts.includes('Alt');
}

/** The modifiers an accelerator holds down ('Ctrl', 'Alt', 'Shift'). */
function modifiersOf(accel) {
  const parts = String(accel).split('+').slice(0, -1);
  return parts.map((p) => (p === 'CommandOrControl' ? 'Ctrl' : p));
}

/** An accelerator as a player reads it: "Ctrl+Shift+O". */
function keyLabel(accel) {
  return String(accel).replace('CommandOrControl', 'Ctrl');
}

/** Saved settings, each field checked: anything missing or broken falls back to its default. */
function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = {
    checkKey: isAccelerator(s.checkKey) ? s.checkKey : DEFAULTS.checkKey,
    toggleKey: isAccelerator(s.toggleKey) ? s.toggleKey : DEFAULTS.toggleKey,
    gameTitle: typeof s.gameTitle === 'string' && s.gameTitle.trim() && s.gameTitle.length <= 100
      ? s.gameTitle.trim() : DEFAULTS.gameTitle,
  };
  // Two jobs on one key would leave one of them dead.
  if (out.checkKey === out.toggleKey) { out.checkKey = DEFAULTS.checkKey; out.toggleKey = DEFAULTS.toggleKey; }
  return out;
}

module.exports = { DEFAULTS, acceleratorFrom, isAccelerator, modifiersOf, keyLabel, cleanSettings };
