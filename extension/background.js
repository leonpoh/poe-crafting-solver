// The add-on's background: takes one search from the content script on poecraftingsolver.com and runs it (trade.js).
// Chrome loads this file alone as a service worker and pulls trade.js in; Firefox loads both as scripts.
/* global chrome, browser, importScripts, self, fetch, URL, AbortController */
if (typeof self.PoecsTrade === 'undefined' && typeof importScripts === 'function') importScripts('trade.js');

const api = typeof browser !== 'undefined' ? browser : chrome;
const SITES = ['https://poecraftingsolver.com', 'https://www.poecraftingsolver.com'];
const STATE_KEY = 'tradeLimits';
// What the checker knows about the trade site's limits (a penalty, a limit one hit from full, the last search) is kept
// in the add-on's storage: Chrome stops an idle service worker after about 30 s, and a fresh one must not forget a
// penalty and ask again early. storage.local, not storage.session, so it outlives a browser restart too.
let checkerReady = null;
function getChecker() {
  if (!checkerReady) {
    checkerReady = Promise.resolve()
      .then(() => api.storage.local.get(STATE_KEY))
      .then((got) => (got && got[STATE_KEY]) || null, () => null)
      .then((saved) => self.PoecsTrade.makeChecker({
        fetchFn: (url, init) => fetch(url, init),
        saved,
        onState: (state) => { try { Promise.resolve(api.storage.local.set({ [STATE_KEY]: state })).catch(() => {}); } catch { /* none */ } },
      }));
  }
  return checkerReady;
}
const running = new Map();

/** Only our own pages may ask (and localhost, for development: a store copy's content script never runs there). */
function fromOurSite(sender) {
  try {
    const u = new URL(sender.url || '');
    return SITES.includes(u.origin) || u.hostname === 'localhost';
  } catch { return false; }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object' || typeof msg.id !== 'string' || !fromOurSite(sender)) return false;
  if (msg.type === 'cancel') { running.get(msg.id)?.abort(); return false; }
  if (msg.type !== 'check') return false;
  const ctl = new AbortController();
  running.set(msg.id, ctl);
  getChecker().then((checker) => checker.check(msg.league, msg.query, ctl.signal))
    .then((r) => sendResponse(r), () => sendResponse({ ok: false, error: 'failed' }))
    .finally(() => running.delete(msg.id));
  return true;
});
