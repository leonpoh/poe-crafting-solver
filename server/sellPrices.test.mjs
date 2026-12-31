import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_MANY, readCheck, readMany, sellPriceList, summaryOf } from './sellPrices.mjs';

// THE SHARED PRICE LIST: one check per player per craft, the newest shown with its time, a lone troll can't set it once
// several have checked, checks go after three days, and the list goes when the game data changes.

const DAY = 24 * 3600 * 1000;
const spec = { base: 'Wands', league: 'Fate of the Vaal', mods: [['Wands/WandMoreSpellDamage', 1, 0, 0]] };
const other = { base: 'Wands', league: 'Fate of the Vaal', mods: [['Wands/WandMoreSpellDamage', 2, 0, 0]] };

function list(opts = {}) {
  let t = Date.parse('2026-12-01T05:00:00Z');
  const l = sellPriceList({ dataHash: 'd1', delayMs: 1, now: () => t, ...opts });
  return { l, later: (ms) => { t += ms; } };
}

describe('the shared price list', () => {
  it('reads a look-up or a check strictly', () => {
    expect(readCheck(JSON.stringify({ spec }))?.spec.base).toBe('Wands');
    expect(readCheck(JSON.stringify({ spec, price: 400 }), { withPrice: true })?.price).toBe(400);
    expect(readCheck(JSON.stringify({ spec, price: -1 }), { withPrice: true })).toBeNull();
    expect(readCheck(JSON.stringify({ spec }), { withPrice: true })).toBeNull();
    expect(readCheck('{"spec":{}}')).toBeNull();
    expect(readCheck('not json')).toBeNull();
  });

  it('reads a look-up of many crafts strictly, a bad spec null in its place', () => {
    const many = readMany(JSON.stringify({ specs: [spec, { base: 'x' }, other] }));
    expect(many?.map((s) => s?.mods[0]?.[1] ?? null)).toEqual([1, null, 2]);
    expect(readMany(JSON.stringify({ specs: Array.from({ length: MAX_MANY + 1 }, () => spec) }))).toBeNull();
    expect(readMany(JSON.stringify({ spec }))).toBeNull();
    expect(readMany('not json')).toBeNull();
  });

  it('keeps the tiers a price was read at with it', () => {
    const { l } = list();
    expect(l.report(spec, 600, { address: 'a', tiers: [['Boots/Life', 1]] })).toMatchObject({ price: 600, tiers: [['Boots/Life', 1]] });
    expect(l.report(spec, 500, { address: 'a' })?.tiers).toBeUndefined();
  });

  it('keeps the three prices behind an average, and drops them with the check they came from', () => {
    const { l, later } = list();
    expect(l.report(spec, 600, { address: 'a', three: [300, 600, 900] })).toMatchObject({ price: 600, three: [300, 600, 900] });
    expect(l.look(spec)?.three).toEqual([300, 600, 900]);
    later(1000);
    expect(l.report(spec, 500, { address: 'a' })?.three).toBeUndefined();
  });

  it('shows the newest check with its time, per craft', () => {
    const { l, later } = list();
    expect(l.look(spec)).toBeNull();
    l.report(spec, 400, { address: 'a' });
    later(60_000);
    const s = l.report(spec, 420, { address: 'b' });
    expect(s).toMatchObject({ price: 420, players: 2 });
    expect(l.look(spec)).toEqual(s);
    expect(l.look(other)).toBeNull();
  });

  it('keeps one check per player: a re-check replaces their own', () => {
    const { l, later } = list();
    l.report(spec, 400, { address: 'a', agent: 'x' });
    later(60_000);
    expect(l.report(spec, 380, { address: 'a', agent: 'x' })).toMatchObject({ price: 380, players: 1 });
  });

  it('counts a player who checks again on a later day once, not once a day', () => {
    // The player's hash changes every day, so a check on day 2 used to sit beside their day-1 check: one player
    // over three days read as "3 players checked it", and could outvote two real ones on the far-off rule.
    const { l, later } = list();
    l.report(spec, 400, { address: 'a', agent: 'x' });
    later(DAY);
    l.report(spec, 390, { address: 'a', agent: 'x' });
    later(DAY);
    expect(l.report(spec, 380, { address: 'a', agent: 'x' })).toMatchObject({ price: 380, players: 1 });
    later(1000);
    expect(l.report(spec, 370, { address: 'b', agent: 'x' })).toMatchObject({ price: 370, players: 2 });
  });

  it('confirms a price only once another player checked within 25% of it', () => {
    const { l, later } = list();
    expect(l.report(spec, 400, { address: 'a' }).confirmed).toBeUndefined();
    later(1000);
    expect(l.report(spec, 200, { address: 'b' }).confirmed).toBeUndefined();
    later(1000);
    expect(l.report(spec, 450, { address: 'c' })).toMatchObject({ price: 450, confirmed: true });
  });

  it('confirms a price, and counts its players, only by checks of the same result', () => {
    // A craft that can land better than asked is priced as one of its results (SellPicks.tsx): another player's price for
    // better tiers is for another item, however near the two are.
    const at = (life, res) => [['Boots/Life', life], ['Boots/Fire', res]];
    const { l, later } = list();
    l.report(spec, 400, { address: 'a' });
    later(1000);
    const better = l.report(spec, 420, { address: 'b', tiers: at(1, 2) });
    expect(better).toMatchObject({ price: 420, tiers: at(1, 2), players: 1 });
    expect(better.confirmed).toBeUndefined();
    later(1000);
    // Other tiers again; and an average of three results is no one result's price.
    expect(l.report(spec, 430, { address: 'c', tiers: at(2, 1) })).toEqual({ price: 430, tiers: at(2, 1), at: expect.any(Number), players: 1 });
    later(1000);
    expect(l.report(spec, 410, { address: 'd', three: [300, 410, 520] })).toEqual({ price: 410, three: [300, 410, 520], at: expect.any(Number), players: 1 });
    later(1000);
    // The same tiers, whatever order they were sent in.
    expect(l.report(spec, 440, { address: 'e', tiers: at(1, 2).reverse() })).toMatchObject({ price: 440, players: 2, confirmed: true });
  });

  it('does not let one far-off price set it once three players have checked', () => {
    const { l, later } = list();
    l.report(spec, 400, { address: 'a' });
    later(1000);
    l.report(spec, 410, { address: 'b' });
    later(1000);
    expect(l.report(spec, 5, { address: 'troll' })).toMatchObject({ price: 410, players: 3 });
  });

  it('counts one machine once, whatever browser name it sends', () => {
    // The User-Agent is the browser's word like the first X-Forwarded-For entry was: one machine sending three made-up
    // browser names counted as three players, and past three the far-off rule follows the middle, so it set the price.
    const { l, later } = list();
    l.report(spec, 400, { address: 'a', agent: 'x' });
    later(1000);
    l.report(spec, 410, { address: 'b', agent: 'x' });
    later(1000);
    l.report(spec, 5, { address: 'troll', agent: 'one' });
    later(1000);
    l.report(spec, 5, { address: 'troll', agent: 'two' });
    later(1000);
    expect(l.report(spec, 5, { address: 'troll', agent: 'three' })).toMatchObject({ price: 410, players: 3 });
  });

  it('keeps the last searched price with its time after three days, but counts only the last three days\' players', () => {
    const { l, later } = list();
    l.report(spec, 400, { address: 'a' });
    later(1000);
    const at = l.report(spec, 420, { address: 'b' }).at;
    later(10 * DAY);
    l.sweep();
    // The newest check, as one player's, with the time it was searched.
    expect(l.look(spec)).toEqual({ price: 420, at, players: 1 });
    expect(l.size).toBe(1);
    // A new check counts its player alone: the old ones are past three days.
    expect(l.report(spec, 380, { address: 'c' })).toMatchObject({ price: 380, players: 1 });
  });

  it('outlasts a restart, and is wiped when the game data changes', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sell-')), 'sell.json');
    const { l } = list({ file });
    l.report(spec, 400, { address: 'a' });
    l.flush();
    const saved = readFileSync(file, 'utf8');
    expect(saved).not.toContain('"a"');
    expect(list({ file }).l.look(spec)?.price).toBe(400);
    expect(list({ file, dataHash: 'd2' }).l.look(spec)).toBeNull();
  });

  it('summarises nothing from nothing', () => {
    expect(summaryOf([], 0)).toBeNull();
  });
});
