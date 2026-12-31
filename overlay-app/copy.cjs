// The check key: the player hovers an item and presses Alt+S, and the overlay presses the game's own copy key
// (Ctrl+Alt+C) once. The game copies the item; the clipboard watch in main.cjs hands it to the page, as if the
// player had pressed Ctrl+Alt+C themselves. Awakened PoE Trade and Exiled Exchange 2 do the same on their keys.
//
// One press of the check key sends one copy, nothing else: no clicks, no orbs, no other keys. Key presses go through
// uiohook-napi (MIT, prebuilt for Windows).

'use strict';

const { modifiersOf } = require('./keys.cjs');

/**
 * Which keys to let go before the copy: the check key's own modifiers, still held by the player. Windows would
 * otherwise send the game Alt+Ctrl+Alt+C, or Shift+Ctrl+Alt+C, which the game doesn't read as a copy.
 */
function keysToRelease(checkKey) {
  const names = { Ctrl: ['Ctrl', 'CtrlRight'], Alt: ['Alt', 'AltRight'], Shift: ['Shift', 'ShiftRight'] };
  return modifiersOf(checkKey).flatMap((m) => names[m] || []);
}

/**
 * A function that presses Ctrl+Alt+C for the check key `checkKey()`. `hook` is uiohook-napi's module (a fake in
 * tests); null when it couldn't load, and then the overlay says the player should press Ctrl+Alt+C themselves.
 */
function makeCopier(hook, checkKey) {
  if (!hook || !hook.uIOhook || !hook.UiohookKey) return null;
  const { uIOhook, UiohookKey: K } = hook;
  return () => {
    for (const name of keysToRelease(checkKey())) {
      if (K[name] !== undefined) uIOhook.keyToggle(K[name], 'up');
    }
    uIOhook.keyTap(K.C, [K.Ctrl, K.Alt]);
  };
}

/** uiohook-napi, or null on a machine where its prebuilt library won't load. */
function loadHook() {
  try { return require('uiohook-napi'); } catch { return null; }
}

module.exports = { keysToRelease, makeCopier, loadHook };
