import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';
import { planView } from './planView.ts';
import { foldId, foldMap, planMap, MAIN_MAX } from './planMap.ts';
import { layoutOf } from './PlanMap.tsx';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]) =>
  ({ applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges }) as unknown as EngineMarkovResult;
const mapOf = (m: EngineMarkovResult, cap = LADDER_CARDS) => planMap(m, planView({ levels: levelsOf(m), steps: walkthrough(m, (n) => n.key, cap), goal: m.nodes.find((n) => n.isGoal), finishOf: undefined, look: { base: 'Item', wanted: (t) => [t] }, caps: { prefixes: 3, suffixes: 3 } }));

// The same small plan as LevelLadder.test.tsx: Transmute (1.1) → Augment (1.2) → Regal (1.3), the Regal's miss a new base.
const small = plan([
  node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
  node('A', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
  node('B', { junkSuffixes: 1, junkPrefixes: 1, action: 'Regal Orb', actionCost: 1 }),
  node('G', { isGoal: true, rarity: 'rare', present: [life] }),
], [
  edge('S', 'A', 0.7), edge('S', 'G', 0.3),
  edge('A', 'B', 0.6), edge('A', 'G', 0.4),
  edge('B', 'G', 0.5), edge('B', 'S', 0.5),
]);

describe('the plan as a map', () => {
  it('has the step cards, numbered as the step cards number them, and every result of every move', () => {
    const d = mapOf(small);
    expect(d.columns.map((c) => c.cards.map((x) => x.no))).toEqual([['1.1', '1.2', '1.3']]);
    for (const c of d.byId.values()) expect(c.results.reduce((a, r) => a + r.p, 0)).toBeCloseTo(1, 9);
    const arrows = Object.fromEntries(d.edges.map((e) => [`${e.from}>${e.to}`, e.p]));
    expect(arrows).toEqual({ '1-1>1-2': 0.7, '1-1>done': 0.3, '1-2>1-3': 0.6, '1-2>done': 0.4, '1-3>done': 0.5 });
    // The Regal's miss starts over: a result of the card, not an arrow.
    expect(d.byId.get('1-3')!.results.find((r) => r.to.kind === 'restart')?.p).toBeCloseTo(0.5, 9);
    // How often each card is reached, start overs included: the start is reached 1 / (1 - 0.7·0.6·0.5) times.
    expect(d.byId.get('1-1')!.visits).toBeCloseTo(1 / (1 - 0.21), 6);
  });

  // A plan past the cap of cards (here 2): the map named one orb without its omen and the card after several, where the step card says so (2026-12-30).
  it('says a result with no card as the step card does: the orb with its omen, more moves between, or the card that draws the same item', () => {
    const far = plan([
      node('S', { isStart: true, rarity: 'rare', action: 'Chaos Orb' }), node('A', { rarity: 'rare', junkSuffixes: 1, action: 'Chaos Orb' }),
      node('B', { rarity: 'rare', junkPrefixes: 1, action: 'Exalt + Omen of Dextral Exaltation' }), node('C', { rarity: 'rare', junkPrefixes: 1, junkSuffixes: 1, action: 'Annul' }),
      node('A2', { rarity: 'rare', junkSuffixes: 1, action: 'Chaos Orb' }), node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ], [edge('S', 'A', 0.7), edge('S', 'B', 0.2), edge('S', 'A2', 0.1), edge('A', 'S', 0.5), edge('A', 'G', 0.5), edge('B', 'C', 1), edge('C', 'A', 1), edge('A2', 'S', 0.5), edge('A2', 'G', 0.5)]);
    const d = mapOf(far, 2);
    const on = d.byId.get('1-1')!.results;
    const past = on.find((r) => r.via)!;
    expect(past.via).toMatch(/Exalted Orb.*Omen of Dextral Exaltation/);
    expect([past.far, past.to]).toEqual([true, { kind: 'card', id: '1-2' }]);
    const straight = on.filter((r) => !r.via);
    expect(straight.map((r) => r.to)).toEqual([{ kind: 'card', id: '1-2' }]);
    expect(straight[0]!.p).toBeCloseTo(0.8, 9);
  });

  it('folds a level\'s rarely reached cards into one chip, and arrows into them go into the chip', () => {
    // One Chaos Orb from the start: the goal 10%, one common junk state (60%) and 30 rare ones (1% each),
    // each of which takes the same Chaos again. Kept apart by their junk counts, so none fold into one card.
    const rare = Array.from({ length: 30 }, (_, i) => node(`R${i}`, { junkPrefixes: 1 + (i % 3), junkSuffixes: 1 + Math.floor(i / 3), rarity: 'rare', action: `Chaos Orb ${i}`, actionCost: 1 }));
    const nodes = [
      node('S', { isStart: true, rarity: 'rare', action: 'Chaos Orb', actionCost: 1 }),
      node('C', { junkPrefixes: 3, rarity: 'rare', action: 'Chaos Orb', actionCost: 1 }),
      ...rare,
      node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ];
    const edges = [
      // 0.09 visits each, clear of the 0.1 that folds a card (exactly 0.1 fell on either side of it by rounding).
      edge('S', 'G', 0.1), edge('S', 'C', 0.63), ...rare.map((r) => edge('S', r.key, 0.009)),
      edge('C', 'S', 1),
      ...rare.map((r) => edge(r.key, 'S', 1)),
    ];
    const d = mapOf(plan(nodes, edges));
    expect(d.byId.size).toBe(32);
    const f = foldMap(d, new Set());
    const shown = f.shown.flat();
    expect(shown.length).toBeLessThanOrEqual(1 + MAIN_MAX);
    // The start and the common junk state stay; the 0.9% states fold into the chip.
    const start = [...d.byId.values()].find((c) => c.lead.node.key === 'S')!;
    expect(shown.map((c) => c.id)).toContain(start.id);
    expect(shown.map((c) => c.lead.node.key)).toContain('C');
    expect(f.folds[0]?.count).toBe(32 - shown.length);
    expect(f.folds[0]?.rare).toBe(true);
    const intoChip = f.edges.find((e) => e.from === start.id && e.to === foldId(0));
    expect(intoChip?.p).toBeCloseTo(0.27, 9);
    // Nothing drawn points at a card that is folded away.
    const on = new Set([...shown.map((c) => c.id), foldId(0), 'done']);
    for (const e of f.edges) { expect(on.has(e.from)).toBe(true); expect(on.has(e.to)).toBe(true); }
    // Opened, the level shows every card, and the layout places each one.
    const all = foldMap(d, 'all');
    expect(all.shown.flat()).toHaveLength(32);
    expect(all.folds[0]).toBeUndefined();
    const L = layoutOf(all);
    expect(L.at.size).toBe(32);
    // A level wraps into card columns, so the map is wider than tall rather than one long strip.
    expect(L.width).toBeGreaterThan(L.height);
  });

  it('never folds just one or two cards: they are shown', () => {
    // The start, a common junk state, and two states only 1 craft in 100 reaches.
    const nodes = [
      node('S', { isStart: true, rarity: 'rare', action: 'Chaos Orb', actionCost: 1 }),
      node('C', { junkPrefixes: 3, rarity: 'rare', action: 'Chaos Orb', actionCost: 1 }),
      node('R0', { junkPrefixes: 1, rarity: 'rare', action: 'Chaos Orb 0', actionCost: 1 }),
      node('R1', { junkPrefixes: 2, rarity: 'rare', action: 'Chaos Orb 1', actionCost: 1 }),
      node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ];
    const edges = [edge('S', 'G', 0.38), edge('S', 'C', 0.6), edge('S', 'R0', 0.01), edge('S', 'R1', 0.01), edge('C', 'S', 1), edge('R0', 'S', 1), edge('R1', 'S', 1)];
    const d = mapOf(plan(nodes, edges));
    expect([...d.byId.values()].filter((c) => c.visits < 0.1)).toHaveLength(2);
    const f = foldMap(d, new Set());
    expect(f.shown.flat()).toHaveLength(4);
    expect(f.folds[0]).toBeUndefined();
  });

  // 2026-12-29: the route's cards sat by how often each is reached (2.7, 2.4, 2.8…), so its gold line ran back and forth.
  it('sets the route out in the plan\'s own order, however often each card is reached', () => {
    const nodes = [
      node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
      node('A', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
      node('B', { junkSuffixes: 1, junkPrefixes: 1, rarity: 'rare', action: 'Chaos Orb', actionCost: 1 }),
      node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ];
    const d = mapOf(plan(nodes, [edge('S', 'A', 1), edge('A', 'B', 1), edge('B', 'B', 0.9), edge('B', 'G', 0.1)]));
    const route = foldMap(d, new Set()).shown[0]!.filter((c) => c.onRoute);
    expect(route.length).toBeGreaterThan(2);
    // The last card is reached ten times as often as the first.
    expect(route.at(-1)!.visits).toBeGreaterThan(5 * route[0]!.visits);
    expect(route.map((c) => c.no)).toEqual(['1.1', '1.2', '1.3']);
  });
});
