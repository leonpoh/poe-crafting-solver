import { describe, expect, it } from 'vitest';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { Did } from './cardFacts.ts';
import { moneyTogether } from './money.ts';
import { keptWords, chanceWhy, finishFrom, finishTitle, moveWhy, toFinish, type WhyResult } from './why.ts';

const node = (expectedCost: number, extra: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key: `k${expectedCost}`, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 1, visitRate: 1, expectedCost, ...extra,
});
const money = (xs: readonly number[]) => xs.map((x) => `${Math.round(x)} ex`);

describe('moveWhy', () => {
  it('compares the plan\'s move with the next best one, by their costs to finish', () => {
    const t = moveWhy({ node: node(412, { nextBest: { action: 'Exalt + Dextral', expectedCost: 455 } }), use: 'Desecrate', effect: 'Adds a hidden mod', money, nextUse: (l) => `«${l}»` });
    expect(t.title).toBe('Why Desecrate?');
    expect(t.rows).toEqual([
      { label: 'This move, to finish', cost: '412 ex', mine: true },
      { label: 'Next best: «Exalt + Dextral»', cost: '455 ex' },
    ]);
  });
  it('says when the next best move costs about the same', () => {
    const t = moveWhy({ node: node(400, { nextBest: { action: 'Perfect Transmute', expectedCost: 401 } }), use: 'Transmute', effect: 'x', money });
    expect(t.lines.join(' ')).toMatch(/about the same here/);
  });
  it('leaves the comparison out on a plan saved without a next best move', () => {
    const t = moveWhy({ node: node(412), use: 'Exalt', effect: 'Adds a random mod', money });
    expect(t.rows.map((r) => r.label)).toEqual(['This move, to finish']);
    expect(t.lines.join(' ')).not.toMatch(/least/);
  });
});

describe('chanceWhy', () => {
  const lead = node(412, { keepsOne: true });
  const junk: WhyResult = { kind: 'same', p: 0.9999, what: 'unwanted suffix lands', did: { changes: [{ on: 'lands', as: 'junk', side: 'suffix', n: 1 }] }, then: { use: 'Orb of Annulment + Omen of Light' }, item: node(398) };
  const crit: WhyResult = { kind: 'progress', p: 1 / 16346, what: 'Crit Damage lands', did: { changes: [] }, item: node(187) };

  it('says a Desecration\'s chance is of what you keep, and prices what else you could keep', () => {
    const t = chanceWhy({ r: junk, pct: '≈100%', keeps: true, lead, others: [junk, crit], money });
    expect(t.lines[0]).toMatch(/keeping this .* not the chance it is offered/);
    expect(t.lines.join(' ')).toMatch(/Omen of Light removes desecrated junk/);
    expect(t.rows).toEqual([
      { label: 'From here, to finish', cost: '398 ex', mine: true },
      { label: 'Keep Crit Damage, to finish', cost: '187 ex' },
      { label: 'Before this move', cost: '412 ex' },
    ]);
  });
  it('names what else you could keep, never as a roll that "lands"', () => {
    expect(['Crit Damage lands', 'Life and Mana land', 'Life lands, but below your tier', 'a different mod that blocks Life lands', 'unwanted suffix lands', 'nothing you need'].map(keptWords))
      .toEqual(['Crit Damage', 'Life and Mana', 'Life below your tier', 'a different mod that blocks Life', 'an unwanted suffix', 'an unwanted mod']);
  });
  it('reads "1 in N" as uses, and says not to plan on it', () => {
    const t = chanceWhy({ r: crit, pct: '1 in 16,346', keeps: true, lead, others: [junk, crit], money });
    expect(t.lines.join(' ')).toMatch(/About 1 use in 16,346 ends this way\. Don’t plan on it\./);
    expect(t.lines.join(' ')).toMatch(/gives you a wanted mod, one more than before/);
    expect(t.lines.join(' ')).not.toMatch(/Omen of Light/);
  });
  // Boots with a Fire Resistance a Flux would turn into the Cold asked for: a low Cold landing beside it stops that, and the box said the
  // Fire was lost and had to land again while the card still drew it (2026-12-30).
  it('says a mod no longer counts beside a low roll, not that you lost it', () => {
    const said = (kind: 'setback' | 'progress', ...changes: Did['changes']) => chanceWhy({ r: { kind, p: 0.05, what: 'x', did: { changes }, item: node(440) }, pct: '5%', keeps: false, lead: node(112), others: [], money }).lines[1];
    const low = { on: 'lands', as: 'low', mods: ['Cold'] } as const, off = { on: 'removed', as: 'low', mods: ['Cold'] } as const;
    expect(said('setback', low)).toBe('One of your mods no longer counts while the low roll that landed is on the item.');
    expect(said('setback', low, { on: 'removed', as: 'want', mods: ['Fire'] })).toMatch(/^It costs you a wanted mod/);
    expect(said('progress', off, { on: 'lands', as: 'junk', side: 'suffix', n: 1 })).toBe('The low roll is gone, so one of your mods counts now.');
    expect(said('progress', off, { on: 'lands', as: 'want', mods: ['Cold'] })).toMatch(/^It gives you a wanted mod/);
    // A Chaos takes off one drawn as junk, "Junk: Lightning Resistance", or lands one: no wanted mod came or went (2026-12-30).
    const junkFire = { ...node(300), present: [{ text: 'Fire', type: 'suffix', count: 1, tier: 1, extra: true }] } as unknown as EnginePolicyNode;
    const on = (kind: 'setback' | 'progress', at: EnginePolicyNode, to: EnginePolicyNode, ...changes: Did['changes']) => chanceWhy({ r: { kind, p: 0.05, what: 'x', did: { changes }, item: to }, pct: '5%', keeps: false, lead: at, others: [], money }).lines[1];
    expect(on('setback', junkFire, node(440), low, { on: 'removed', as: 'want', mods: ['Fire'] })).toMatch(/^One of your mods no longer counts/);
    expect(on('progress', node(440), junkFire, off, { on: 'lands', as: 'want', mods: ['Fire'] })).toMatch(/^The low roll is gone/);
  });
  it('says nothing about the Omen of Light on a move that is not a Desecration', () => {
    const t = chanceWhy({ r: junk, pct: '50%', keeps: false, lead: node(412), others: [junk, crit], money });
    expect(t.lines[0]).toMatch(/each time you use this move/);
    expect(t.lines.join(' ')).not.toMatch(/Omen of Light/);
    expect(t.rows).toEqual([{ label: 'From here, to finish', cost: '398 ex' }, { label: 'Before this move', cost: '412 ex' }]);
  });
  // A bow that costs 2.4 div said "From here, to finish: 0.46 div" on every card of part 1, and "It finishes the item" (2026-12-29).
  it('names the part a card finishes, where another part follows', () => {
    const m = moveWhy({ node: { ...node(412), nextBest: { action: 'Chaos', expectedCost: 500 } }, use: 'Exalted Orb', effect: '', money, part: 1 });
    expect(m.rows[0]!.label).toBe('This move, to finish part 1');
    expect(m.lines.join(' ')).toBe('The plan picks the move that costs the least on average to finish part 1.');
    const t = chanceWhy({ r: junk, pct: '50%', keeps: true, lead: node(412), others: [junk, crit], money, part: 1 });
    expect(t.rows.map((x) => x.label).slice(0, 2)).toEqual(['From here, to finish part 1', expect.stringMatching(/^Keep .*, to finish part 1$/)]);
    expect(chanceWhy({ r: { kind: 'done', p: 1, what: 'x', did: { changes: [] }, item: node(0) }, pct: '100%', keeps: false, lead, others: [], money, part: 1 }).lines.join(' ')).toMatch(/It finishes part 1\.$/);
  });
  it('says the roll, not the item, on part 0 of a fracture-first plan', () => {
    expect(finishTitle('roll')).toBe('Finish the roll');
    expect(toFinish('roll')).toBe('to finish the roll');
    expect(chanceWhy({ r: { kind: 'done', p: 1, what: 'x', did: { changes: [], done: true }, item: lead }, pct: '100%', keeps: false, lead, others: [], money, part: 'roll' }).lines.join(' ')).toMatch(/It finishes the roll\.$/);
  });
  it('costs nothing more from a result that finishes the item', () => {
    expect(finishFrom({ kind: 'done', p: 1, what: 'x', did: { changes: [] }, item: node(0) })).toBe(0);
    expect(chanceWhy({ r: { kind: 'done', p: 1, what: 'x', did: { changes: [] }, item: node(0) }, pct: '100%', keeps: false, lead, others: [], money }).rows).toEqual([]);
  });

  it('writes every cost of one box in one unit', () => {
    const inDiv = (xs: readonly number[]) => moneyTogether(xs, { divine: 350 }, true);
    // 0.2 ex is too little for divines, and "Before this move" alone is 0.15 div.
    const near: WhyResult = { kind: 'onward', p: 0.5, what: 'x', did: { changes: [] }, item: node(0.2) };
    expect(chanceWhy({ r: near, pct: '50%', keeps: false, lead: node(52), others: [], money: inDiv }).rows.map((x) => x.cost)).toEqual(['0.2 ex', '52 ex']);
    expect(moveWhy({ node: node(3, { nextBest: { action: 'Chaos', expectedCost: 5 } }), use: 'x', effect: '', money: inDiv }).rows.map((x) => x.cost)).toEqual(['3.0 ex', '5.0 ex']);
  });
});
