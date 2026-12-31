import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { visitSteps, stepsOf, stepsReport, KEEP_DAYS, NEW_PER_ADDRESS } from './visitSteps.mjs';

// HOW FAR EACH VISIT GETS: the newest beacon of a visit stands, strict bodies only, and the owner's report adds them up.

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const player = (address = '1.1.1.1') => ({ address, userAgent: CHROME });
const id = (c) => c.repeat(22);
const body = (over = {}) => ({ id: id('a'), v: id('v'), q: 1, k: 'planner', s: 0, t: 5, w: [], p: [], r: 'google', d: 'computer', ...over });
const text = (over) => JSON.stringify(body(over));

function clock(iso) {
  let t = new Date(iso);
  return { now: () => t, go: (days) => { t = new Date(t.getTime() + days * 86_400_000); } };
}

describe('visit steps: what is kept', () => {
  it('reads only a well-formed body', () => {
    expect(stepsOf(text())).not.toBeNull();
    for (const bad of [{ s: 6 }, { s: -1 }, { s: 1.5 }, { t: 'x' }, { k: 'home' }, { r: 'https://x.y' }, { d: 'tv' }, { w: [[1, 'left']] }, { w: Array(11).fill([1, 'plan']) }, { p: ['<b>'] }, { v: 'short' }, { id: null }]) {
      expect(stepsOf(text(bad)), JSON.stringify(bad)).toBeNull();
    }
    expect(stepsOf('nope')).toBeNull();
  });

  it('keeps the newest of a visit, on the day it began, and lasts a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'steps-')), 's.json');
    const c = clock('2026-12-23T23:59:00Z');
    const s = visitSteps({ file, now: c.now });
    expect(s.add(text({ q: 1, s: 1 }), player())).toBe(true);
    const began = s.visits[id('v')].day;
    c.go(1);
    expect(s.add(text({ q: 3, s: 4 }), player())).toBe(true);
    expect(s.add(text({ q: 2, s: 3 }), player())).toBe(false);
    expect(s.add(text({ q: 9, s: 5, id: id('b') }), player())).toBe(false);
    s.flush();
    const again = visitSteps({ file, now: c.now });
    expect(again.visits[id('v')]).toMatchObject({ s: 4, q: 3, day: began, id: id('a') });
  });

  it('drops bots, caps one address, and deletes old visits', () => {
    const c = clock('2026-12-01T05:00:00Z');
    const s = visitSteps({ now: c.now });
    expect(s.add(text(), { address: '1', userAgent: 'Googlebot/2.1' })).toBe(false);
    const took = Array.from({ length: NEW_PER_ADDRESS + 5 }, (_, i) => s.add(text({ v: `v${String(i).padStart(20, '0')}` }), player('9')));
    expect(took.filter(Boolean)).toHaveLength(NEW_PER_ADDRESS);
    c.go(KEEP_DAYS);
    s.add(text({ v: id('n') }), player('8'));
    expect(Object.keys(s.visits)).toEqual([id('n')]);
  });
});

describe('visit steps: the owner report', () => {
  const today = 20_000;
  const visit = (over) => ({ ...body(over), day: today, ...over });
  const none = new Set();

  it('counts visits from the planner at each step, and the middle time at the step they left from', () => {
    const r = stepsReport({
      a: visit({ s: 0, t: 10 }), b: visit({ s: 0, t: 20 }), c: visit({ s: 0, t: 90 }), d: visit({ s: 5, d: 'phone' }),
      link: visit({ s: 4, k: 'link' }), old: visit({ s: 1, day: today - 7 }), older: visit({ s: 1, day: today - 14 }),
      mine: visit({ s: 5, id: 'owner' }),
    }, {}, new Set(['owner']), today);
    expect(r.reached).toEqual([4, 1, 1, 1, 1, 1]);
    expect(r.leftAfter).toEqual([20, null, null, null, null]);
    expect(r.before.reached).toEqual([1, 1, 0, 0, 0, 0]);
    expect(r.devices).toEqual([{ key: 'computer', visits: 3, plans: 0 }, { key: 'phone', visits: 1, plans: 1 }]);
    expect(r.sources).toEqual([{ key: 'google', visits: 4, plans: 1 }]);
  });

  it('sorts searches by how long they ran; only one still open is left waiting', () => {
    const r = stepsReport({
      a: visit({ s: 4, w: [[9, 'plan'], [10, 'stopped']] }),
      b: visit({ s: 3, w: [[299, 'open']], p: ['nomod'] }),
      c: visit({ s: 3, w: [[300, 'open']], k: 'link' }),
      d: visit({ s: 4, p: ['nomod'] }),
    }, {}, none, today);
    expect(r.waits).toEqual([{ searches: 1, left: 0 }, { searches: 1, left: 0 }, { searches: 1, left: 1 }, { searches: 1, left: 1 }]);
    expect([r.searches, r.leftWaiting]).toEqual([4, 2]);
    expect(r.problems[0]).toEqual({ key: 'nomod', visits: 2, left: 1 });
  });

  it('groups new browsers by the furthest step of their first day, once their 7 days are over', () => {
    const d = today - 10;
    const r = stepsReport({
      a1: visit({ id: 'a', s: 1, day: d }), a2: visit({ id: 'a', s: 4, day: d }), a3: visit({ id: 'a', s: 5, day: d + 7 }),
      b: visit({ id: 'b', s: 0, day: d }),
      early: visit({ id: 'e', s: 0, day: today - 7 }),
      before: visit({ id: 'f', s: 5, day: d }),
    }, { a: [d, d + 7], b: [d, d + 8], e: [today - 7, today - 6], f: [d - 30, d] }, none, today);
    expect(r.back).toEqual([{ browsers: 1, back: 0 }, { browsers: 0, back: 0 }, { browsers: 1, back: 1 }, { browsers: 0, back: 0 }]);
  });
});
