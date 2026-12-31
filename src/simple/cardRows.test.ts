import { describe, expect, it } from 'vitest';
import { cardRows } from './cardRows.ts';
import type { WalkStep } from './words.ts';
import { START_OVER } from '../lib/stateWords.ts';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';

// Two items off the main route fold into one step card only when they look alike: the card draws the first.
const node = (key: string, extra: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 1, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 1, visitRate: 0.1, expectedCost: 10, action: 'Desecrate', ...extra,
});
const step = (n: number, nd: EnginePolicyNode): WalkStep =>
  ({ n, node: nd, onRoute: false, label: 'Desecrate', have: '', use: '', hope: '', chance: 0.5, finishes: false, next: '', did: { changes: [] }, after: { end: { k: 'keep' } }, otherwise: [] });

describe('cardRows', () => {
  it('folds off-route items that look alike', () => {
    expect(cardRows([step(1, node('a')), step(2, node('b'))])).toHaveLength(1);
  });

  it('keeps an item holding the Mark of the Abyssal Lord apart from one without it', () => {
    // The card draws the Mark as a line of its own (LevelLadder `useLines`), and the next Desecration replaces it:
    // folded together, one of the two items was drawn with a Mark it does not have, or without the one it has.
    const rows = cardRows([step(1, node('a')), step(2, node('b', { abyssMark: true }))]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.states.map((s) => s.node.key))).toEqual([['a'], ['b']]);
  });

  it('numbers a card added past the cap after the others, and leaves those as they were (2026-12-30)', () => {
    // Added as a player reaches it: a number on screen must stay that card's, even where the new card draws the same item with
    // another move, which splits the cards of a plan read whole.
    const low = { ...node('a'), lowJunk: { under: [{ prefixes: 1, suffixes: 0 }], levels: [40] } } as unknown as EnginePolicyNode, high = { ...node('b'), lowJunk: { under: [{ prefixes: 0, suffixes: 0 }], levels: [40] } } as unknown as EnginePolicyNode;
    const before = [step(1, low), step(2, high), step(3, node('c', { junkSuffixes: 1 }))];
    const keys = (xs: readonly WalkStep[]) => cardRows(xs).map((r) => r.states.map((s) => s.node.key));
    const late = [{ ...step(4, node('d')), label: 'Annul', late: true as const }, { ...step(5, node('e', { junkSuffixes: 1 })), late: true as const }];
    expect(keys([...before, ...late])).toEqual([['a', 'b'], ['c', 'e'], ['d']]);
  });

  it('folds main-route items that look alike, and keeps the route first', () => {
    // The route walks through look-alikes the solver tells apart only by how low the junk sits: each had a card of
    // its own, so one item and one orb were listed five times in a row (2026-12-17).
    const on = (n: number, nd: EnginePolicyNode): WalkStep => ({ ...step(n, nd), onRoute: true });
    const rows = cardRows([on(1, node('a')), on(2, node('b', { junkSuffixes: 1 })), on(3, node('c')), step(4, node('d')), step(5, node('e', { junkSuffixes: 1 }))]);
    expect(rows.map((r) => r.states.map((s) => s.node.key))).toEqual([['a', 'c', 'd'], ['b', 'e']]);
  });

  it('keeps an item with a mod in the way on its prefixes apart from one with it on its suffixes', () => {
    // Drawn as junk on their side; counted without it, one of the two items was drawn as the other (2026-12-27).
    const way = (type: 'prefix' | 'suffix') => ({ junkPrefixes: 0, obstacles: [{ text: 'Rarity', tier: 1, type }] });
    expect(cardRows([step(1, node('a', way('prefix'))), step(2, node('b', way('suffix')))])).toHaveLength(2);
    expect(cardRows([step(1, node('a', way('prefix'))), step(2, node('b', way('prefix')))])).toHaveLength(1);
  });

  it('keeps an item with a second Fire Damage apart from one with a second Physical Damage', () => {
    // "Any 2 of" three damages with one of them twice: the card names which, and one card stood for both items, so a result with
    // "second added Fire Damage" opened "second added Physical Damage" (2026-12-30).
    const mod = (text: string, essence = false) => ({ text, tier: 4, type: 'prefix' as const, ...(essence ? { essence } : {}) });
    const fire = 'Adds # to # Fire Damage', phys = 'Adds # to # Physical Damage';
    const twice = (x: string) => ({ junkPrefixes: 0, present: [mod(fire), mod(phys)], obstacles: [mod(x, true)] });
    expect(cardRows([step(1, node('a', twice(fire))), step(2, node('b', twice(phys))), step(3, node('c', twice(fire)))]).map((r) => r.states.map((s) => s.node.key))).toEqual([['a', 'c'], ['b']]);
  });

  it('keeps look-alike items apart when their moves differ', () => {
    const rows = cardRows([{ ...step(1, node('a')), onRoute: true }, { ...step(2, node('b')), onRoute: true, label: 'Chaos Orb' }]);
    expect(rows).toHaveLength(2);
  });

  it('keeps junk at another level apart where another card draws the same item with another move', () => {
    // A Greater Exalted Orb on one and a Chaos Orb on the other, both drawn as the same item (2026-12-29).
    const lo = (n: number) => ({ junkSuffixes: 2, lowJunk: { prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] } });
    const chaos = (n: number, nd: EnginePolicyNode): WalkStep => ({ ...step(n, nd), label: 'Chaos Orb' });
    const rows = cardRows([step(1, node('a', lo(0))), step(2, node('b', lo(1))), chaos(3, node('c', lo(2))), step(4, node('d', { ...lo(0), junkSuffixes: 1 })), step(5, node('e', { ...lo(1), junkSuffixes: 1 }))]);
    expect(rows.map((r) => [r.states.map((s) => s.node.key).join(), r.noted])).toEqual([['a', true], ['b', true], ['c', true], ['d,e', false]]);
  });

  it('keeps junk at another level apart where a roll sets the look-alike aside', () => {
    const lo = (n: number) => ({ junkSuffixes: 2, lowJunk: { prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] } });
    const aside: WalkStep = { ...step(1, node('a', lo(1))), otherwise: [{ chance: 0.5, what: '', then: '', did: { changes: [] }, after: { end: { k: 'keep' } }, node: node('z', { ...lo(0), action: START_OVER }) }] };
    expect(cardRows([aside, step(2, node('b', lo(2)))]).map((r) => [r.states.length, r.noted])).toEqual([[1, true], [1, true]]);
    expect(cardRows([{ ...aside, otherwise: [] }, step(2, node('b', lo(2)))]).map((r) => [r.states.length, r.noted])).toEqual([[2, false]]);
  });

  it('keeps a mod the item has as a prefix apart from the same words as a suffix', () => {
    // Rarity of Items found on an amulet: the card drew the suffix for an item with the prefix, and a bone's on the wrong one (2026-12-29).
    const [p, x] = [{ text: 'Rarity', type: 'prefix' as const }, { text: 'Rarity', type: 'suffix' as const }];
    expect(cardRows([step(1, node('a', { present: [p] })), step(2, node('b', { present: [x] }))])).toHaveLength(2);
    expect(cardRows([step(1, node('a', { blocked: [p] })), step(2, node('b', { blocked: [x] }))])).toHaveLength(2);
    const both = (desecratedSide: 'prefix' | 'suffix') => node(desecratedSide, { present: [p, x], desecratedTarget: 'Rarity', desecratedSide });
    expect(cardRows([step(1, both('prefix')), step(2, both('suffix'))])).toHaveLength(2);
  });

  // One card draws one item's results. A bow's Regal Orb card stood for junk above and under the Omen of Whittling's line and drew the
  // rarer one, so a low roll sent every player to the omen, where the usual item wants an Orb of Annulment (2026-12-30).
  const junkAt = (n: number, visitRate: number) => ({ junkSuffixes: 1, visitRate, lowJunk: { prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] } });
  const goesOn = (st: WalkStep, action: string, chance: number): WalkStep => ({ ...st, otherwise: [{ chance, what: '', then: '', did: { changes: [] }, after: { end: { k: 'keep' } }, node: node(`to-${action}`, { junkPrefixes: 2, action }) }] });
  const rowsOf = (chance: number, second = 'Annul') => cardRows([goesOn(step(1, node('rare', junkAt(0, 0.1))), 'Chaos + Omen of Whittling', chance), goesOn(step(2, node('usual', junkAt(1, 0.9))), second, chance)])
    .map((r) => [r.states.map((s) => s.node.key).join(), r.noted]);

  it('keeps junk at another level apart where the same result goes on with another move', () => {
    expect(rowsOf(0.2)).toEqual([['rare', true], ['usual', true]]);
    expect(rowsOf(0.2, 'Chaos + Omen of Whittling')).toEqual([['usual,rare', false]]);
  });

  it('draws the item a player most often holds, and leaves a result of one in thousands on one card', () => {
    expect(rowsOf(0.01)).toEqual([['usual,rare', false]]);
  });

  it('draws the item a plan starts from whatever its visits', () => {
    const rows = cardRows([step(1, node('start', { ...junkAt(0, 0.1), isStart: true })), step(2, node('b', junkAt(1, 0.9)))]);
    expect(rows.map((r) => r.states.map((s) => s.node.key))).toEqual([['start', 'b']]);
  });
});
