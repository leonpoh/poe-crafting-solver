import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { holdJumps, keepPreviousIfThin, LAST_SHEET, startFrom } from './priceGuard.mjs';

const now = Date.parse('2026-12-31T06:00:00Z');
const repo = { league: 'Old', updated: '2026-11-10', prices: { chaos: 33 }, bones: { rib: 9 }, omens: { A: 1 }, omenQuotes: { A: {} }, unit: 'ex' };
const live = { league: 'New', updated: '2026-12-30', prices: { chaos: 20 } };

describe('the sheet a refresh falls back to', () => {
  it('is the live site’s last one', () => {
    expect(startFrom(repo, live, 'New', now)).toEqual({ sheet: live, last: true });
  });

  it('carries no price over from another league', () => {
    const { sheet, last } = startFrom(repo, undefined, 'New', now);
    expect(last).toBe(false);
    expect(sheet).toMatchObject({ unit: 'ex', prices: {}, bones: {}, omens: {} });
    expect(sheet.omenQuotes).toBeUndefined();
    expect(startFrom(repo, live, 'Newer', now).sheet.prices).toEqual({});
  });

  it('is the repo’s where the live one is old, broken or missing', () => {
    for (const bad of [undefined, null, {}, { ...live, league: 'Old', updated: '2026-11-11' }, { ...live, league: 'Old', updated: 'soon' }]) {
      expect(startFrom(repo, bad, 'Old', now)).toEqual({ sheet: repo, last: false });
    }
  });
});

describe('a thin line that moved', () => {
  it('keeps its previous price, and is taken where there is none', () => {
    expect(keepPreviousIfThin({ a: 900, b: 5, c: 7 }, { a: 10, b: 4 }, new Set(['a', 'c']))).toEqual({ prices: { a: 10, b: 5, c: 7 }, kept: ['a'] });
  });
});

describe('a price that jumps over ten times', () => {
  const before = { prices: { a: 10, b: 10, c: 10, free: 0 } };
  it('waits for the next refresh, up or down, and one within ten times does not', () => {
    const r = holdJumps({ prices: { a: 101, b: 0.9, c: 99, free: 50, fresh: 1 } }, before);
    expect(r.sections.prices).toEqual({ a: 10, b: 10, c: 99, free: 50, fresh: 1 });
    expect(r.pending).toEqual({ 'prices.a': 101, 'prices.b': 0.9 });
  });

  it('is taken once a second refresh says the same way, and held again where it says the other', () => {
    expect(holdJumps({ prices: { a: 140 } }, before, { 'prices.a': 101 })).toEqual({ sections: { prices: { a: 140 } }, pending: {}, confirmed: ['prices.a'] });
    expect(holdJumps({ prices: { a: 0.5 } }, before, { 'prices.a': 101 }).sections.prices).toEqual({ a: 10 });
  });
});

it('the update leaves the live sheet where the refresh reads it, and git ignores it', () => {
  expect(readFileSync('deploy/update.sh', 'utf8')).toMatch(/docker compose cp app:\/app\/data\/patches\/0\.5\.0\/prices\.json last-prices\.json .*\|\| /);
  expect(readFileSync('.gitignore', 'utf8')).toContain(LAST_SHEET);
});
