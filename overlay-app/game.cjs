// Which window is in front, so the overlay can follow the game: shown while the game (or the overlay itself) is in
// front, hidden while the player is in another program, and the check key armed only over the game.
//
// It asks Windows for the foreground window's title (user32 GetForegroundWindow / GetWindowTextW, through koffi) and
// nothing more: no game memory, no screen reading. Esc in the overlay hands the game the focus back
// (SetForegroundWindow). Off Windows, or if user32 can't be reached, `foreground()` answers null and the overlay
// behaves as it did before 0.3.0: always shown, the check key always armed.

'use strict';

let api;

function load() {
  if (api !== undefined) return api;
  api = null;
  if (process.platform !== 'win32') return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    koffi.pointer('HWND', koffi.opaque());
    api = {
      koffi,
      GetForegroundWindow: user32.func('HWND __stdcall GetForegroundWindow(void)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(HWND hWnd, uint16_t *lpString, int nMaxCount)'),
      SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(HWND hWnd)'),
    };
  } catch {
    api = null;
  }
  return api;
}

/** The window in front: its handle, its address (to compare with ours) and its title. Null when unknown. */
function foreground() {
  const a = load();
  if (!a) return null;
  try {
    const hwnd = a.GetForegroundWindow();
    if (!hwnd) return { hwnd: null, address: 0n, title: '' };
    const buf = Buffer.alloc(512 * 2);
    const n = a.GetWindowTextW(hwnd, buf, 512);
    return { hwnd, address: BigInt(a.koffi.address(hwnd)), title: buf.toString('utf16le', 0, Math.max(0, n) * 2) };
  } catch {
    return null;
  }
}

/** Bring a window to the front (the game, on Esc). Windows allows it because the overlay is in front then. */
function focus(hwnd) {
  const a = load();
  if (!a || !hwnd) return false;
  try { return Boolean(a.SetForegroundWindow(hwnd)); } catch { return false; }
}

/** An Electron window's handle (getNativeWindowHandle's buffer) as an address, to compare with `foreground()`. */
function addressOf(handleBuffer) {
  if (!Buffer.isBuffer(handleBuffer) || handleBuffer.length < 4) return 0n;
  return handleBuffer.length >= 8 ? handleBuffer.readBigUInt64LE(0) : BigInt(handleBuffer.readUInt32LE(0));
}

/**
 * What to do with what is in front. `front` is foreground()'s answer, `mine` the addresses of the overlay's own
 * windows, `seenGame` whether the game has been in front since launch, `hiddenByPlayer` whether the player hid the
 * window with the show/hide key.
 *
 * - The check key is armed only while the game is in front, so Alt+S keeps its meaning in every other program.
 * - The window shows while the game or one of the overlay's own windows is in front, and hides while another
 *   program is. Until the game has been seen it stays up, so a player can open a plan from the browser first.
 * - Unknown (off Windows): armed and shown, as before.
 * - No window in front (focus is moving): null, change nothing.
 */
function decide({ front, gameTitle, mine, seenGame, hiddenByPlayer }) {
  if (!front) return { isGame: false, arm: true, show: !hiddenByPlayer };
  // Windows has no window in front for a moment while focus moves: change nothing then.
  if (front.address === 0n) return null;
  const isGame = front.title === gameTitle;
  const isMine = mine.some((m) => m !== 0n && m === front.address);
  const seen = seenGame || isGame;
  if (hiddenByPlayer) return { isGame, arm: isGame, show: false };
  return { isGame, arm: isGame, show: !seen || isGame || isMine };
}

module.exports = { foreground, focus, addressOf, decide };
