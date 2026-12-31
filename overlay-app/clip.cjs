// Watches the clipboard for the text the game puts there, kept apart from Electron so `npm test` checks it.
//
// Electron 45's `clipboard.readText()` answers with a promise. 0.1.0 compared that promise as if it were the text, so
// no item the game copied ever reached the step cards (2026-12-30). Awaited here, which takes a plain string too.

'use strict';

/**
 * `read` gives the clipboard's text (or a promise of it), `onText` hears each new one. `start` notes what is there
 * already, which is old: only a copy made from then on counts. `poll` looks once; one look at a time, so a slow read
 * can't hand over an older text after a newer one.
 */
function watchClipboard({ read, onText }) {
  let last = '';
  let busy = false;
  const look = async (hear) => {
    if (busy) return;
    busy = true;
    try {
      let text;
      try { text = await read(); } catch { return; }
      if (typeof text !== 'string' || text === last) return;
      last = text;
      if (hear) onText(text);
    } finally { busy = false; }
  };
  return { start: () => look(false), poll: () => look(true) };
}

module.exports = { watchClipboard };
