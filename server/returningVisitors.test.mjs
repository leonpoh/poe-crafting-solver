import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { returningVisitors, reportOf, idOf, dayOf, weekOf, isoOf, KEEP_DAYS, NEW_PER_ADDRESS } from './returningVisitors.mjs';

// RETURNING VISITORS: a random id per browser and the days it was seen, nothing else; grouped by first week for the
// owner's page, with the owner's own browser and bots left out.

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const player = (address = '1.1.1.1') => ({ address, userAgent: CHROME });
const ping = (id) => JSON.stringify({ id });
const A = 'aaaaaaaaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbbbbbbbb';
const C = 'cccccccccccccccccccccc';

function clock(iso) {
  let t = new Date(iso);
  return { now: () => t, go: (days) => { t = new Date(t.getTime() + days * 86_400_000); } };
}

describe('returning visitors: what is kept', () => {
  it('reads only a well-formed id', () => {
    expect(idOf(ping(A))).toBe(A);
    expect(idOf(ping('short'))).toBeNull();
    expect(idOf(ping('has spaces in it here!!'))).toBeNull();
    expect(idOf('{"id":5}')).toBeNull();
    expect(idOf('nope')).toBeNull();
  });

  it('weeks start on Monday (UTC)', () => {
    expect(isoOf(weekOf(dayOf(new Date('2026-12-18T10:00:00Z'))))).toBe('2026-12-14');
    expect(isoOf(weekOf(dayOf(new Date('2026-12-14T00:00:00Z'))))).toBe('2026-12-14');
    expect(isoOf(weekOf(dayOf(new Date('2026-12-13T23:59:00Z'))))).toBe('2026-12-07');
  });

  it('keeps each id once a day, only the days, and lasts a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'returning-')), 'r.json');
    const c = clock('2026-12-01T05:00:00Z');
    const r = returningVisitors({ file, now: c.now });
    expect(r.add(ping(A), player())).toBe(true);
    expect(r.add(ping(A), player())).toBe(true);
    c.go(1);
    r.add(ping(A), player());
    r.flush();
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const d = dayOf(new Date('2026-12-01T05:00:00Z'));
    expect(saved).toEqual({ v: 1, seen: { [A]: [d, d + 1] }, owners: [] });
    const again = returningVisitors({ file, now: c.now });
    expect(again.seen[A]).toEqual([d, d + 1]);
  });

  it('drops bots and bad bodies', () => {
    const r = returningVisitors({ now: () => new Date('2026-12-01T05:00:00Z') });
    expect(r.add(ping(A), { address: '1.1.1.1', userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false);
    expect(r.add(ping(A), { address: '1.1.1.1', userAgent: '' })).toBe(false);
    expect(r.add('{"id":"x"}', player())).toBe(false);
    expect(Object.keys(r.seen)).toEqual([]);
  });

  it('lets one address start only a few new ids a day, but never stops a known one', () => {
    const c = clock('2026-12-01T05:00:00Z');
    const r = returningVisitors({ now: c.now });
    const ids = Array.from({ length: NEW_PER_ADDRESS + 3 }, (_, i) => `id${String(i).padStart(20, '0')}`);
    const took = ids.map((id) => r.add(ping(id), player('9.9.9.9')));
    expect(took.filter(Boolean).length).toBe(NEW_PER_ADDRESS);
    expect(r.add(ping(B), player('8.8.8.8'))).toBe(true);
    c.go(1);
    expect(r.add(ping(ids[0]), player('9.9.9.9'))).toBe(true);
    expect(r.add(ping(ids.at(-1)), player('9.9.9.9'))).toBe(true);
  });

  it('deletes an id not seen for KEEP_DAYS', () => {
    const c = clock('2026-12-01T05:00:00Z');
    const r = returningVisitors({ now: c.now });
    r.add(ping(A), player());
    r.add(ping(B), player('2.2.2.2'));
    c.go(KEEP_DAYS - 1);
    r.add(ping(B), player('2.2.2.2'));
    c.go(1);
    r.add(ping(C), player('3.3.3.3'));
    expect(Object.keys(r.seen).sort()).toEqual([B, C]);
  });
});

describe('returning visitors: the owner report', () => {
  const mon = dayOf(new Date('2026-11-02T12:00:00Z')); // a Monday

  it('groups browsers by their first week and counts who came back within 1, 7 and 30 days', () => {
    const seen = {
      a: [mon, mon + 1],          // back the next day
      b: [mon + 2, mon + 9],      // back within 7 days (exactly 7)
      c: [mon + 3, mon + 20],     // back within 30 days only
      d: [mon + 6],               // never back
    };
    const today = mon + 6 + 31;
    const r = reportOf(seen, new Set(), today);
    const row = r.cohorts.find((x) => x.start === '2026-11-02');
    expect(row).toEqual({ start: '2026-11-02', browsers: 4, nextDay: 1 / 4, week: 2 / 4, month: 3 / 4 });
    expect(r.headline.month).toEqual({ share: 3 / 4, browsers: 4, from: '2026-11-02', to: '2026-11-02' });
  });

  it('shows no rate until every browser in the week has had the whole window', () => {
    const seen = { a: [mon, mon + 1] };
    const r = reportOf(seen, new Set(), mon + 6 + 7); // the week's last day + 7 is today: not over yet
    const row = r.cohorts.find((x) => x.start === '2026-11-02');
    expect(row.nextDay).toBe(1);
    expect(row.week).toBeNull();
    expect(row.month).toBeNull();
    expect(r.headline.month).toBeNull();
  });

  it('leaves the owner out', () => {
    const seen = { a: [mon, mon + 1], owner: [mon, mon + 1, mon + 2] };
    const r = reportOf(seen, new Set(['owner']), mon + 3);
    expect(r.cohorts[0].browsers).toBe(1);
    expect(r.days.at(-2)).toEqual({ day: isoOf(mon + 2), visitors: 0, returning: 0 });
    expect(r.headline.visitorsLast7Days).toBe(1);
  });

  it('counts each day\'s visitors and how many had come before', () => {
    const today = mon + 10;
    const seen = { a: [mon + 9, mon + 10], b: [mon + 10], c: [mon + 1, mon + 10] };
    const r = reportOf(seen, new Set(), today);
    expect(r.days.at(-1)).toEqual({ day: isoOf(today), visitors: 3, returning: 2 });
    expect(r.days).toHaveLength(14);
    expect(r.headline.visitorsLast7Days).toBe(3);
    expect(r.headline.returningLast7Days).toBe(2);
  });

  it('marks an owner through the counter and keeps it across a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'returning-')), 'r.json');
    const r = returningVisitors({ file, now: () => new Date('2026-12-01T05:00:00Z') });
    r.add(ping(A), player());
    r.add(ping(B), player('2.2.2.2'));
    r.owner(A);
    r.flush();
    const again = returningVisitors({ file, now: () => new Date('2026-12-01T05:00:00Z') });
    expect(again.report().cohorts[0].browsers).toBe(1);
  });
});
