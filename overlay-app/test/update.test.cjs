'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startUpdates, EVERY_MS } = require('../update.cjs');

function fakeUpdater({ fail = false } = {}) {
  const u = { checks: 0, listeners: {}, autoDownload: false, autoInstallOnAppQuit: false };
  u.on = (name, fn) => { u.listeners[name] = fn; return u; };
  u.checkForUpdates = () => { u.checks++; return fail ? Promise.reject(new Error('offline')) : Promise.resolve(null); };
  return u;
}

function fakeTimers() {
  const t = { ticks: [], cleared: [] };
  t.setInterval = (fn, ms) => { t.ticks.push({ fn, ms }); return t.ticks.length; };
  t.clearInterval = (id) => { t.cleared.push(id); };
  return t;
}

test('an installed overlay checks at once, then every few hours, and installs on close', () => {
  const u = fakeUpdater();
  const timers = fakeTimers();
  const stop = startUpdates({ updater: u, packaged: true, site: undefined, timers });
  assert.equal(u.checks, 1);
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, true);
  assert.equal(timers.ticks.length, 1);
  assert.equal(timers.ticks[0].ms, EVERY_MS);
  timers.ticks[0].fn();
  assert.equal(u.checks, 2);
  stop();
  assert.deepEqual(timers.cleared, [1]);
});

test('a development run, or a build pointed at another site, never updates', () => {
  for (const opts of [{ packaged: false, site: undefined }, { packaged: true, site: 'http://localhost:4173' }]) {
    const u = fakeUpdater();
    const timers = fakeTimers();
    startUpdates({ updater: u, timers, ...opts });
    assert.equal(u.checks, 0);
    assert.equal(timers.ticks.length, 0);
  }
});

test('an offline check or an updater error never throws', async () => {
  const u = fakeUpdater({ fail: true });
  startUpdates({ updater: u, packaged: true, site: undefined, timers: fakeTimers() });
  assert.equal(typeof u.listeners.error, 'function');
  u.listeners.error(new Error('net::ERR_INTERNET_DISCONNECTED'));
  await new Promise((r) => setImmediate(r));
  const throwing = fakeUpdater();
  throwing.checkForUpdates = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => startUpdates({ updater: throwing, packaged: true, site: undefined, timers: fakeTimers() }));
});
