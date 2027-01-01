import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { leftEnglish } from '../test/leftEnglish.ts';
import { withOthers } from './cardFacts.ts';
import { levelsOf, saidOf, walkthrough, LADDER_CARDS } from './words.ts';
import { planView } from './planView.ts';
import { foldId, foldMap, planMap, MAIN_MAX } from './planMap.ts';
import { layoutOf } from './PlanMap.tsx';
import type { ItemLook } from './StateStrip.tsx';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]) =>
  ({ applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges }) as unknown as EngineMarkovResult;
const viewOf = (m: EngineMarkovResult, cap = LADDER_CARDS, look: Partial<ItemLook> = {}) => planView({ levels: levelsOf(m), steps: walkthrough(m, (n) => n.key, cap), goal: m.nodes.find((n) => n.isGoal), finishOf: undefined, look: { base: 'Item', wanted: (t) => [t], ...look }, caps: { prefixes: 3, suffixes: 3 } });
const mapOf = (m: EngineMarkovResult, cap = LADDER_CARDS, look: Partial<ItemLook> = {}) => planMap(m, viewOf(m, cap, look));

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

  // It called the suffixes part 2 is for "unwanted", beside a card that draws them "Suffix, for part 2" (2026-12-31).
  it('says what a roll did in the words of the card and the recipe, a mod for the next part included', () => {
    const roll = plan([
      node('S', { isStart: true, rarity: 'rare', junkSuffixes: 1, action: 'Exalt + Omen of Greater Exaltation' }), node('A', { rarity: 'rare', junkSuffixes: 3, action: 'Annul' }),
      node('B', { rarity: 'rare', junkSuffixes: 2, junkPrefixes: 1, action: 'Annul' }), node('C', { rarity: 'rare', junkSuffixes: 1, junkPrefixes: 1, action: 'Exalt' }), node('D', { rarity: 'rare', junkSuffixes: 2, action: 'Annul' }), node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ], [edge('S', 'A', 0.5), edge('S', 'B', 0.5), edge('A', 'D', 1), edge('D', 'S', 0.5), edge('D', 'G', 0.5), edge('B', 'G', 0.5), edge('B', 'S', 0.4), edge('B', 'C', 0.1), edge('C', 'B', 1)]);
    const look = { later: 'suffix' } as const, view = viewOf(roll, LADDER_CARDS, look), d = mapOf(roll, LADDER_CARDS, look);
    const said = [...d.byId.values()].flatMap((c) => c.results.map((r) => r.what));
    expect(said).toContain('Two suffixes for part 2 land');
    expect(said).toContain('Unwanted prefix lands, Suffix, for part 2 lands');
    expect(said).toContain('Suffix, for part 2 removed');
    expect(said.filter((x) => /unwanted suffix|suffixes you/i.test(x))).toEqual([]);
    expect(leftEnglish(said)).toEqual([]);
    const L = view.level(0);
    expect(new Set(L.rows.flatMap((_, ri) => { const c = L.card(ri); return c.results.map((r) => c.rowSaid(r, c.diffOf(c.outcome(r), r, r.did))); }))).toEqual(new Set(said));
  });

  it('says which of two copies came off, the Essence\'s or the rolled one: each has a card of its own', () => {
    const made = { id: 'made', text: '+# to maximum Life', type: 'prefix', essence: true } as const, rolled = { id: 'rolled', text: made.text, type: 'prefix' } as const;
    const item = (key: string, o: Partial<EnginePolicyNode>) => node(key, { rarity: 'rare', junkSuffixes: 1, action: 'Chaos', ...o });
    const p = plan([item('S', { isStart: true, junkSuffixes: 0, present: [rolled], obstacles: [made] }), item('A', { present: [rolled] }), item('B', { present: [made], action: 'Exalt' }), node('G', { isGoal: true, rarity: 'rare', present: [life] })],
      [edge('S', 'A', 0.5, 'Chaos'), edge('S', 'B', 0.5, 'Chaos'), edge('A', 'G', 0.5), edge('A', 'S', 0.5), edge('B', 'G', 0.5), edge('B', 'S', 0.5)]);
    const said = [...mapOf(p).byId.values()].flatMap((c) => c.results.map((r) => r.what)).filter((w) => /suffix lands/.test(w));
    expect(said.sort()).toEqual(['+X to maximum Life (essence) removed, unwanted suffix lands', 'Unwanted prefix removed (+X to maximum Life), unwanted suffix lands']);
    expect(leftEnglish(said)).toEqual([]);
  });

  it('says a mod that is no low roll came off as the card draws it, where every tier of the mod asked for would do', () => {
    const low = { id: 'life', text: '+# to maximum Life', type: 'prefix' } as const, look = { base: 'Ring', wanted: (t: string) => [t], anyTier: () => true };
    const item = (key: string, o: Partial<EnginePolicyNode>) => node(key, { rarity: 'rare', action: 'Chaos', ...o });
    const p = plan([item('S', { isStart: true, blocked: [low] }), item('A', { junkPrefixes: 1 }), item('B', { action: 'Annul', blocked: [low], junkPrefixes: 1 }), node('G', { isGoal: true, rarity: 'rare', present: [low] })],
      [edge('S', 'A', 0.6, 'Chaos'), edge('S', 'B', 0.4, 'Chaos'), edge('A', 'G', 0.5), edge('A', 'B', 0.5), edge('B', 'A', 0.5, 'Annul'), edge('B', 'S', 0.5, 'Annul')]);
    const said = [...mapOf(p, LADDER_CARDS, look).byId.values()].flatMap((c) => c.results.map((r) => r.what)).filter((w) => /maximum Life/.test(w) && !/^\+X to maximum Life lands$/i.test(w));
    expect(said.filter((w) => / removed/.test(w))).toContain('A different mod that blocks +X to maximum Life removed');
    expect(said.filter((w) => /low roll|below your tier/.test(w))).toEqual([]);
    expect(leftEnglish(said)).toEqual([]);
    // "Show every outcome" and the Fracturing Orb's own words.
    const gone = (on: 'removed' | 'lands' | 'locked') => saidOf(withOthers({ changes: [{ on, as: 'low', mods: ['Life'] }] }, () => true), (x) => x);
    expect([gone('lands'), gone('removed'), gone('locked')]).toEqual(['A different mod that blocks Life lands', 'A different mod that blocks Life is removed', 'The Fracturing Orb locks a different mod that blocks Life']);
    expect(saidOf(withOthers({ changes: [{ on: 'removed', as: 'low', mods: ['Life'] }] }, () => false), (x) => x)).toBe('The low roll of Life is removed');
  });

  // The map searched the plan's own words for your mods, and never found one of two lines ("X% increased Physical Damage +X to Accuracy
  // Rating"); a suffix the card calls "for part 2" was "not wanted" in "You have" and in "Show every outcome" (2026-12-31).
  it('says the item a card holds as the card names it: a mod of two lines with your numbers, and a mod for the next part', () => {
    const two = { text: '#% increased Physical Damage\n+# to Accuracy Rating', tier: 3, type: 'prefix' } as never;
    const look: Partial<ItemLook> = { later: 'suffix', nextPart: 2, wanted: (t) => [t === 'X% increased Physical Damage and +X to Accuracy Rating' ? '(35–44)% increased Physical Damage and +(47–72) to Accuracy Rating' : t] };
    const { have } = viewOf(small, LADDER_CARDS, look), hybrid = '(35–44)% increased Physical Damage and +(47–72) to Accuracy Rating';
    const said = [
      have(node('A', { blocked: [two], junkPrefixes: 1, junkSuffixes: 1, desecratedJunk: 'suffix' })), have(node('B', { rarity: 'rare', present: [two], junkPrefixes: 1, junkSuffixes: 2 })),
      have(node('C', { junkSuffixes: 1 })), have(node('D', { rarity: 'rare', present: [two], junkSuffixes: 1 })), have(node('E', { junkPrefixes: 1 })),
      have(node('F', { rarity: 'rare', present: [two, life], fracturedTarget: '#% increased Physical Damage\n+# to Accuracy Rating', fracturedAlso: ['+# to maximum Life'] })),
    ];
    expect(said).toEqual([
      `Magic · one prefix you did not ask for, and one suffix for part 2; ${hybrid} is below the tier you asked; one suffix for part 2 came from a Desecration`,
      `Rare · ${hybrid}, and one prefix you did not ask for, and two suffixes for part 2`,
      'Magic · one suffix for part 2', `Rare · ${hybrid}, and one suffix for part 2`, 'Magic · one prefix, none of them wanted',
      `Rare · ${hybrid} + +X to maximum Life; ${hybrid} and +X to maximum Life are fractured`,
    ]);
    const later = { side: 'suffix', part: 2 } as const, junk = { as: 'junk', side: 'suffix' } as const;
    const did = [saidOf({ changes: [{ on: 'lands', n: 1, ...junk }] }, (t) => t, later), saidOf({ changes: [{ on: 'lands', n: 2, ...junk }] }, (t) => t, later), saidOf({ changes: [{ on: 'removed', n: 1, ...junk }, { on: 'lands', as: 'junk', side: 'prefix', n: 1 }] }, (t) => t, later)];
    expect(did).toEqual(['A suffix for part 2 lands', 'Two suffixes for part 2 land', 'A suffix for part 2 is removed · a prefix you did not ask for lands']);
    expect(leftEnglish([...said, ...did])).toEqual([]);
  });

  // A Bloodvial puts its mod on in place of a junk suffix, so it needs no free slot: an amulet with one junk suffix and one free slot said
  // "Only one suffix slot left for two mods", above "Next: Bloodvial of Sevira on a junk suffix" (2027-01-01).
  it('counts no slot for a Bloodforged mod while the item has a junk suffix to put its Bloodvial on', () => {
    const blood = { id: 'Amulets/Blood_AmuletOpeningStrikeLeech1', text: 'Opening Blows Leech #% of Physical Attack Damage as Life', tier: 1, type: 'suffix' as const };
    const crit = { id: 'Amulets/CriticalStrikeChance', text: '#% increased Critical Hit Chance', tier: 3, type: 'suffix' as const };
    const why = (landed: Partial<EnginePolicyNode>, want: EnginePolicyNode['present']) => {
      const m = plan([node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation' }), node('A', { ...landed, action: 'Regal Orb' }), node('G', { isGoal: true, rarity: 'rare', present: want })],
        [edge('S', 'A', 0.5), edge('S', 'G', 0.5), edge('A', 'S', 1)]);
      const card = viewOf(m).level(0).card(0);
      return card.results.map((r) => card.roomWhy(r).trim()).filter(Boolean);
    };
    expect(why({ junkSuffixes: 2 }, [blood, crit])).toEqual([]);
    expect(why({ junkSuffixes: 3 }, [blood])).toEqual([]);
    expect(why({ junkSuffixes: 2, blocked: [crit] }, [blood])).toEqual([]);
    // The other mod still needs a slot of its own, and is the one named.
    expect(why({ junkSuffixes: 3 }, [blood, crit])).toEqual([expect.stringMatching(/^No suffix slot left for .*Critical Hit Chance\.$/)]);
    // No Bloodvial goes on an item with a fractured or a desecrated mod.
    expect(why({ junkSuffixes: 3, desecratedJunk: 'suffix' }, [blood])).toEqual([expect.stringMatching(/^No suffix slot left for Opening Blows/)]);
    expect(why({ junkSuffixes: 3, fracturedJunk: 'suffix' }, [blood])).toEqual([expect.stringMatching(/^No suffix slot left for Opening Blows/)]);
    expect(why({ junkSuffixes: 2 }, [{ ...crit, id: 'Amulets/Other', text: '#% increased Cast Speed' }, crit])).toEqual(['Only one suffix slot left for two mods.']);
  });

  // Some amulets and rings hold four suffixes: the count was left in English, and with three places free for four mods the card said "Only two
  // suffix slots left for three mods". The Mark is on the item too, outside the junk counts (2026-12-31).
  it('counts past three, in every language, and says the Mark the item holds', () => {
    const want = ['Fire', 'Cold', 'Lightning', 'Chaos'].map((x) => ({ id: x, text: `+#% to ${x} Resistance`, tier: 1, type: 'suffix' as const }));
    const four = plan([node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation' }), node('A', { junkSuffixes: 1, action: 'Start over' }), node('G', { isGoal: true, rarity: 'rare', present: want })],
      [edge('S', 'A', 0.5), edge('S', 'G', 0.5), edge('A', 'S', 1)]);
    const view = planView({ levels: levelsOf(four), steps: walkthrough(four, (n) => n.key, LADDER_CARDS), goal: four.nodes[2], finishOf: undefined, look: { base: 'Item', wanted: (t) => [t] }, caps: { prefixes: 2, suffixes: 4 } });
    const card = view.level(0).card(0), why = card.results.map((r) => card.roomWhy(r).trim()).filter(Boolean);
    expect(why).toEqual(['Only three suffix slots left for four mods.']);
    const said = [view.have(node('B', { rarity: 'rare', junkPrefixes: 1, junkSuffixes: 4 })), view.have(node('C', { rarity: 'rare', present: want.slice(0, 1), junkPrefixes: 5, abyssMark: true }))];
    expect(said).toEqual(['Rare · one prefix + four suffixes, none of them wanted', 'Rare · +X% to Fire Resistance + Mark of the Abyssal Lord, and five prefixes you did not ask for']);
    expect(leftEnglish([...said, ...why])).toEqual([]);
  });

  // Neither line was in any phrase file: the whole of "You have" and the step's label stayed English (2026-12-31).
  it('says a mod in the way, and an essence\'s mod you did not ask for, in every language', () => {
    const { have } = viewOf(small), dex = { text: '+# to Dexterity', tier: 3, type: 'suffix' as const };
    const said = [have(node('A', { rarity: 'rare', junkPrefixes: 1, junkSuffixes: 1, obstacles: [{ ...dex, essence: true }] })), have(node('B', { rarity: 'rare', present: [life], obstacles: [dex] })), have(node('C', { obstacles: [dex] }))];
    expect(said).toEqual(['Rare · one prefix + one suffix, none of them wanted; +X to Dexterity is not one you asked for', 'Rare · +X to maximum Life; +X to Dexterity blocks a mod you want', 'Magic · +X to Dexterity blocks a mod you want']);
    expect(leftEnglish(said)).toEqual([]);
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
