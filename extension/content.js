// The add-on on poecraftingsolver.com: says it is installed, and passes the page's searches to the background and the
// answers back. Talks to the page only through messages on the page's own window (src/lib/priceHelper.ts).
/* global chrome, browser, window */
(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const version = api.runtime.getManifest().version;
  const say = (msg) => window.postMessage({ source: 'poecs-helper', ...msg }, window.location.origin);
  const failed = { ok: false, error: 'failed' };

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== window.location.origin) return;
    const d = e.data;
    if (!d || d.source !== 'poecs-page' || typeof d.type !== 'string') return;
    if (d.type === 'hello') { say({ type: 'ready', version }); return; }
    if (typeof d.id !== 'string' || d.id.length > 64) return;
    // An updated or removed add-on leaves this script behind with no background: sendMessage then throws at once.
    const send = (msg) => { try { return Promise.resolve(api.runtime.sendMessage(msg)); } catch (err) { return Promise.reject(err); } };
    if (d.type === 'cancel') { send({ type: 'cancel', id: d.id }).catch(() => {}); return; }
    if (d.type !== 'check') return;
    send({ type: 'check', id: d.id, league: d.league, query: d.query })
      .then((r) => say({ type: 'result', id: d.id, ...(r && typeof r === 'object' ? r : failed) }), () => say({ type: 'result', id: d.id, ...failed }));
  });

  say({ type: 'ready', version });
})();
