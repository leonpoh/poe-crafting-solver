import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { markovFromItem, actionCostOf } from './markovFromItem.ts';
import type { Prices } from './cost.ts';
import { mulberry32 } from './simulate.ts';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { loadPrices } from './loadPrices.ts';
import { FLAG_NONE, decodeState, type StateKey } from './markovState.ts';

/**
 * The tolerance these hand-computed cases need.
 *
 * The DEFAULT stopping rule is scale-aware — a thousandth of the craft's cheapest action — because a
 * flat 1e-9 makes a multi-million-exalt solve grind fifteen decades of residual for digits nobody has.
 * These tests are pinning the model's ARITHMETIC to nine decimals, not the stopping rule, so they ask
 * for the precision they assert. A test that the default is scale-aware lives in markovFromItem.test.ts.
 */
const EXACT = { tolerance: 1e-12 } as const;

// Synthetic base built so every desecration outcome is hand-countable:
//   normal    prefixes [NP1]        suffixes []               ← empty suffix pool ⇒ no ordinary junk
//   desecrated prefixes [DP1]       suffixes [DS1, DS2, DS3]  ← all tagged kurgal (Blackblooded), weight 1
// A bone settles its SIDE when it is used (bone.ts), so with both open an unconstrained one is a prefix hand half the time —
// DP1 for certain, the only one there — and otherwise the three junk suffixes; a Sinistral Necromancy omen makes it a
// prefix one ⇒ P=1. That contrast is exactly the modelling decision this file pins. (Until 2026-12-31 the three were
// drawn from both sides at once and missed DP1 one time in four.)
// Base O holds its four desecrated mods on ONE side: the three offered are DIFFERENT (the game never repeats one), so they
// miss DP1 one time in four, C(3,3)/C(4,3) = ¼, whatever a reroll does.
const mk = (
  id: string, type: 'prefix' | 'suffix', family: string, source: Mod['source'], tags: string[] = [],
): Mod => ({
  id, source, type, family, tags, text: id,
  tiers: [{ name: 't1', ilvl: 1, weight: source === 'normal' ? 100 : 1, ranges: [] }],
});

const base: ItemBase = {
  id: 'S', name: 'S', category: 'Wands', // a real Weapon category: boss omens are "Weapon or Jewellery" only (bossOmenAllowed)
  pools: {
    normal: { prefixes: ['NP1'], suffixes: [] },
    desecrated: { prefixes: ['DP1'], suffixes: ['DS1', 'DS2', 'DS3'] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const oneSide: ItemBase = { ...base, id: 'O', pools: { ...base.pools, desecrated: { prefixes: ['DP1', 'DP2', 'DP3', 'DP4'], suffixes: [] } } };
const data: PatchData = {
  patch: 't',
  mods: new Map([
    ...['DP2', 'DP3', 'DP4'].map((id) => [id, mk(id, 'prefix', `F${id}`, 'desecrated', ['kurgal_mod'])] as const),
    ['NP1', mk('NP1', 'prefix', 'Fp1', 'normal')],
    ['DP1', mk('DP1', 'prefix', 'FdP', 'desecrated', ['kurgal_mod'])],
    ['DS1', mk('DS1', 'suffix', 'FdS', 'desecrated', ['kurgal_mod'])],
    ['DS2', mk('DS2', 'suffix', 'FdS2', 'desecrated', ['kurgal_mod'])],
    ['DS3', mk('DS3', 'suffix', 'FdS3', 'desecrated', ['kurgal_mod'])],
  ]),
  bases: new Map([['S', base], ['O', oneSide]]),
};

const placed = (modId: string, fractured = false): ItemState['prefixes'][number] =>
  fractured ? { modId, tierName: 't1', fractured: true } : { modId, tierName: 't1' };
const rare = (pre: ItemState['prefixes'], suf: ItemState['suffixes']): ItemState =>
  ({ base, level: 100, rarity: 'rare', prefixes: pre, suffixes: suf });

describe('markovFromItem — Desecration as an MDP action (hand-computed)', () => {
  // Start [NP1 (fractured) | —], target {NP1, DP1}. NP1 is fractured and its family is the whole normal
  // prefix pool, so NO exalt, annul or chaos is ever available from the start — the only lever is a
  // Desecration, which makes the arithmetic exact.
  const start = rare([placed('NP1', true)], []);
  const start1: ItemState = { ...start, base: oneSide };
  const targets = [{ modId: 'NP1' }, { modId: 'DP1' }];

  it('an unconstrained boss desecration is of either side, evenly (E = 3)', () => {
    // Blackblooded has kurgal mods on both sides and both are open, so the bone settles on one of them:
    //   ½ → the prefixes, where DP1 is all there is ⇒ goal
    //   ½ → the three junk suffixes, so you are forced to take desecrated junk ⇒ it blocks
    //       re-desecrating until annulled (P=1: nothing else is removable, since NP1 is fractured),
    //       costing 1 to get back to start.
    //   E = 1 + ½·0 + ½·(1 + E)  ⇒  E = 3
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: {} };
    const r = markovFromItem(data, prices, start, targets, EXACT);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(3, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    // In THIS base the untargeted draw and the Blackblooded one are the same distribution: NP1's
    // family is occupied (it's the fractured start mod) so the normal pool contributes nothing, and
    // both desecrated mods are kurgal. Two identical actions at an identical cost — the planner takes
    // the one that needs no omen. The arithmetic above is what this test is really pinning.
    expect(s0.action).toEqual({ currency: 'desecrate' });
    // The brick is a real regression edge, not a silent no-op — and the graph must publish the odds
    // the PLAYER faces (½, a suffix bone), never the per-draw ¾. `simulatePolicyMean` samples
    // these very edges, so a per-draw number here would have the validator confirm a cost the solver
    // never computed.
    expect(r.edges.some((e) => e.from === s0.key && e.regress && Math.abs(e.prob - 1 / 2) < 1e-9)).toBe(true);
    expect(r.edges.some((e) => e.from === s0.key && e.regress && Math.abs(e.prob - 0.75) < 1e-9)).toBe(false);
  });

  it('a Sinistral Necromancy omen narrows the draw to one side (P=1, E = 1.2) and the policy buys it', () => {
    // Constrained to prefixes, DP1 is the only kurgal candidate, so every offer is DP1 ⇒ P=1 for
    // 1 + 0.2. That 1.2 beats the unconstrained route's 3, so VI must prefer paying.
    const prices: Prices = {
      currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 },
      omens: { OmenofSinistralNecromancy: 0.2 },
    };
    const r = markovFromItem(data, prices, start, targets, EXACT);
    expect(r.expectedCost).toBeCloseTo(1.2, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    // Same tie as above on the boss half; what matters is that the SIDE omen is bought.
    expect(s0.action).toEqual({ currency: 'desecrate', side: 'prefix' });
  });

  it('a dear side omen is declined in favour of the cheaper unconstrained draw', () => {
    // Same shapes, but the omen now costs 4: constrained E = 5 vs unconstrained E = 3, so the policy
    // takes the offer and eats the recovery. Pins that the omen is weighed, not always taken.
    const prices: Prices = {
      currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 },
      omens: { OmenofSinistralNecromancy: 4 },
    };
    const r = markovFromItem(data, prices, start, targets, EXACT);
    expect(r.expectedCost).toBeCloseTo(3, 9);
    // No `side` key: the omen was weighed and declined.
    expect(r.nodes.find((nd) => nd.isStart)!.action).toEqual({ currency: 'desecrate' });
  });

  /**
   * The Omen of Abyssal Echoes: see the three, and pay the omen to throw them all back once for a fresh
   * three — which may repeat the first — spending it only then (both confirmed 2026-09-10). On the
   * one-sided base, 5/3 without it (E = 1 + ¼·(1 + E)). Wanting DP1 you throw back exactly when the offer is all junk (¼) and the omen is worth
   * it: V(junk) = 1 + E against c + τ, τ = ¼·V(junk), i.e. while c < ¾·V(junk) = 2. Then
   *
   *   E = 1 + ¼·(c + ¼·(1 + E))  ⇒  E = (17 + 4c) / 15
   *
   * — 29/25 at c = 0.1, the brick down from ¼ to 1/16. At c = 2 it meets the plain offer's 5/3.
   */
  const echoesAt = (c: number): Prices => ({
    currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: { OmenofAbyssalEchoes: c },
  });

  it('an Omen of Abyssal Echoes rerolls a bad offer, spent only then: E = 29/25 at 0.1, brick 1 in 16', () => {
    const r = markovFromItem(data, echoesAt(0.1), start1, targets, EXACT);
    expect(r.expectedCost).toBeCloseTo(29 / 25, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).toEqual({ currency: 'desecrate', echoes: true });
    // One bone, plus the omen on the ¼ of offers it is thrown at.
    expect(s0.actionCost).toBeCloseTo(1 + 0.1 / 4, 12);
    // The graph publishes what the player faces with the omen — two offers missing, not one.
    expect(r.edges.some((e) => e.from === s0.key && e.regress && Math.abs(e.prob - 1 / 16) < 1e-12)).toBe(true);
    expect(r.edges.some((e) => e.from === s0.key && Math.abs(e.prob - 1 / 4) < 1e-9)).toBe(false);
  });

  /** The closed-form policy evaluation is a second place the spend must be counted. It runs only once a
   *  restart is on the table, so this offers one no policy would take. */
  it('counts the omen’s spend in the closed-form policy evaluation too', () => {
    const r = markovFromItem(data, echoesAt(0.1), start1, targets, { ...EXACT, restartCost: 100, solver: 'policy' });
    expect(r.expectedCost).toBeCloseTo(29 / 25, 9);
  });

  it('still rerolls just under the break-even (c = 1.9 < 2): E = 24.6/15, under 5/3', () => {
    const r = markovFromItem(data, echoesAt(1.9), start1, targets, EXACT);
    expect(r.expectedCost).toBeCloseTo(24.6 / 15, 9);
    expect(r.nodes.find((nd) => nd.isStart)!.action).toEqual({ currency: 'desecrate', echoes: true });
  });

  /** Above it the reroll is never worth taking, so the omen is never spent — and the step reads as the
   *  plain bone it then is, since a player without the omen can play it. */
  it('never rerolls above it (c = 4), and then reads as the plain bone, at the plain 5/3', () => {
    const r = markovFromItem(data, echoesAt(4), start1, targets, EXACT);
    expect(r.expectedCost).toBeCloseTo(5 / 3, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).toEqual({ currency: 'desecrate' });
    expect(s0.actionCost).toBeCloseTo(1, 12);
  });

  /**
   * A player shown these odds has to follow the reroll rule they assume, so the plan says where the line
   * is: throw the offer back when even its best costs more to finish from than a fresh three plus the
   * omen — c + τ, with τ = ¼·V(junk) and V(junk) = 1 + E. At c = 0.1 that is 0.1 + (1 + 29/25)/4: the
   * junk sits above it and is thrown back, the target below it and is kept.
   */
  it('publishes the line it rerolls below: c + ¼·(1 + E), junk above it and the target below', () => {
    const r = markovFromItem(data, echoesAt(0.1), start1, targets, EXACT);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.rerollAbove).toBeCloseTo(0.1 + (1 + 29 / 25) / 4, 9);
    const ends = r.edges.filter((e) => e.from === s0.key).map((e) => r.nodes.find((nd) => nd.key === e.to)!.expectedCost);
    expect(Math.max(...ends)).toBeGreaterThan(s0.rerollAbove!);
    expect(Math.min(...ends)).toBeLessThanOrEqual(s0.rerollAbove!);
  });

  it('draws no reroll line where the plan never rerolls (c = 4)', () => {
    const r = markovFromItem(data, echoesAt(4), start1, targets, EXACT);
    expect(r.nodes.find((nd) => nd.isStart)!.rerollAbove).toBeUndefined();
  });

  /** The reroll, played out: the published edges and each step's average cost must land on 29/25, or the
   *  graph and the figure describe two different processes (see the 5/3 walk below). */
  it('100k runs of the published Echoes graph land on the hand-computed 29/25', () => {
    const r = markovFromItem(data, echoesAt(0.1), start1, targets, EXACT);
    const byKey = new Map(r.nodes.map((nd) => [nd.key, nd]));
    const outs = new Map<string, { to: string; prob: number }[]>();
    for (const e of r.edges) outs.set(e.from, [...(outs.get(e.from) ?? []), { to: e.to, prob: e.prob }]);
    for (const [, list] of outs) expect(list.reduce((acc, o) => acc + o.prob, 0)).toBeCloseTo(1, 9);
    const rng = mulberry32(11);
    const startKey = r.nodes.find((nd) => nd.isStart)!.key;
    let total = 0;
    const RUNS = 100_000;
    for (let run = 0; run < RUNS; run++) {
      let cur = startKey;
      for (let guard = 0; guard < 10_000; guard++) {
        const nd = byKey.get(cur)!;
        if (nd.isGoal) break;
        total += nd.actionCost!;
        const list = outs.get(cur)!;
        let x = rng();
        let next = list[list.length - 1]!.to;
        for (const o of list) { x -= o.prob; if (x < 0) { next = o.to; break; } }
        cur = next;
      }
    }
    const mc = total / RUNS;
    expect(mc).toBeGreaterThan((29 / 25) * 0.99);
    expect(mc).toBeLessThan((29 / 25) * 1.01);
  });

  /**
   * The offer math, played out rather than derived.
   *
   * Value iteration and the published edge odds are two separate computations of the same mechanic
   * (`offerValue` and `realizedDist`), so they can drift apart silently — and if they do, every
   * percentage in the policy graph would describe a process the cost figure was never computed from.
   * Walking the graph with dice is the only check that binds them: it samples the EDGES and must land
   * on the hand-computed 5/3 the solver reports.
   */
  it('100k runs of the published graph land on the hand-computed 5/3', () => {
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: {} };
    const r = markovFromItem(data, prices, start1, targets, EXACT);
    const byKey = new Map(r.nodes.map((nd) => [nd.key, nd]));
    const outs = new Map<string, { to: string; prob: number }[]>();
    for (const e of r.edges) outs.set(e.from, [...(outs.get(e.from) ?? []), { to: e.to, prob: e.prob }]);
    // Every non-goal state's published odds must be a distribution, or the walk below is meaningless.
    for (const [, list] of outs) {
      expect(list.reduce((acc, o) => acc + o.prob, 0)).toBeCloseTo(1, 9);
    }
    const rng = mulberry32(7);
    const startKey = r.nodes.find((nd) => nd.isStart)!.key;
    let total = 0;
    const RUNS = 100_000;
    for (let run = 0; run < RUNS; run++) {
      let cur = startKey;
      for (let guard = 0; guard < 10_000; guard++) {
        const nd = byKey.get(cur)!;
        if (nd.isGoal) break;
        total += actionCostOf(prices, nd.action!);
        const list = outs.get(cur)!;
        let x = rng();
        let next = list[list.length - 1]!.to;
        for (const o of list) { x -= o.prob; if (x < 0) { next = o.to; break; } }
        cur = next;
      }
    }
    const mc = total / RUNS;
    expect(mc).toBeGreaterThan((5 / 3) * 0.97);
    expect(mc).toBeLessThan((5 / 3) * 1.03);
    expect(mc).toBeCloseTo(r.expectedCost, 1);
  });

  /**
   * The flag, hand-computed end to end.
   *
   * Start [NP1 (fractured) | —], target {NP1, DP1}. NP1 is present and locked, so the only lever is a
   * bone, and a bone leaves the item flagged whatever it lands. That is what this pins:
   *
   *   bone (cost 1) → ½ a prefix bone: DP1        ⇒ goal
   *                   ½ the three junk suffixes     ⇒ flagged junk suffix
   *   from there, the ONLY way back to a bone is to remove the flagged mod: an Annulment at cost 1,
   *   certain because the junk is the item's only removable mod (NP1 is fractured).
   *
   *   E = 1 + ½·0 + ½·(1 + E)  ⇒  E = 3
   *
   * The arithmetic is the same as before the flag existed, and that is the point: on this fixture the
   * old `desJunk` axis and the new flag agree, because the thing the bone landed happened to be from
   * the desecrated pool. What the flag adds is the case the old axis could not see at all — a bone
   * that lands an ORDINARY mod and blocks the item just as firmly.
   */
  it('blocks a second bone until the flagged mod is removed', () => {
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: {} };
    const r = markovFromItem(data, prices, start, targets, EXACT);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(3, 9);

    const byKey = new Map(r.nodes.map((nd) => [nd.key, nd]));
    // Every state the policy visits that carries a flagged mod must be clearing it, not desecrating.
    const flaggedStates = r.nodes.filter((nd) => nd.desecratedJunk !== undefined || nd.desecratedTarget !== undefined);
    expect(flaggedStates.length).toBeGreaterThan(0);
    for (const nd of flaggedStates) {
      if (nd.isGoal) continue; // finished is finished, flag or no flag
      expect(nd.action?.currency).not.toBe('desecrate');
    }
    // …and the state a bone leaves you in when it misses is exactly one Annulment from being free.
    const missed = flaggedStates.find((nd) => !nd.isGoal)!;
    const outs = r.edges.filter((e) => e.from === missed.key);
    expect(outs).toHaveLength(1);
    expect(outs[0]!.prob).toBeCloseTo(1, 12);
    expect(byKey.get(outs[0]!.to)!.desecratedJunk).toBeUndefined();
  });

  /**
   * Two desecrated mods in two SLOTS OF THEIR OWN is still impossible: every way of filling the target
   * lands both, and an item carries one.
   *
   * The rule used to be "at most one desecrated mod in the target", which is a different and stricter
   * claim — it also refused "carved Cast Speed, or failing that a normal one" in two slots, where only
   * one carved mod ever ends up on the item. The test below (`allows carved ALTERNATIVES`) covers that
   * side; this one pins the case that really is unsatisfiable.
   */
  it('rejects a target needing two desecrated mods at once', () => {
    const twoDes: PatchData = {
      patch: 't',
      mods: new Map<string, Mod>([
        ...data.mods,
        ['DS2', mk('DS2', 'suffix', 'FdS2', 'desecrated', ['amanamu_mod'])],
      ]),
      bases: new Map([['S', {
        ...base,
        pools: { ...base.pools, desecrated: { prefixes: ['DP1'], suffixes: ['DS1', 'DS2'] } },
      }]]),
    };
    const b2 = twoDes.bases.get('S')!;
    const prices: Prices = { currency: { exalt: 1, annul: 1, desecrate: 1 }, omens: {} };
    // The fractured NP1 is not a target, so it stays on the finished item and takes a free prefix
    // (TODO 28) — given here so the rejection this pins is the one that fires.
    const r = markovFromItem(twoDes, prices, { ...rare([placed('NP1', true)], []), base: b2 },
      [{ modId: 'DP1' }, { modId: 'DS2' }], { spare: { prefixes: 1, suffixes: 0 } });
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/at most one desecrated mod, and this target needs two/i);
  });

  // This used to be a rejection ("no boss omen to select it"), from back when every desecrate action
  // carried one. A boss tag decides only whether the draw can be NARROWED — the untargeted draw
  // reaches everything in the pool — so an untagged desecrated mod is reachable, just at longer odds.
  it('reaches a desecrated target with no boss omen, via the untargeted draw', () => {
    const noBoss: PatchData = {
      patch: 't',
      mods: new Map([...data.mods, ['DP1', mk('DP1', 'prefix', 'FdP', 'desecrated')]]), // no boss tag
      bases: new Map([['S', base]]),
    };
    // chaos: 99 like the fixtures above — `stepCost` treats a MISSING price as 0, so leaving it out
    // hands the policy a free Chaos Orb and the hand-computed arithmetic below collapses (E = 2).
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 }, omens: {} };
    const r = markovFromItem(noBoss, prices, start, targets, EXACT);
    expect(r.feasible).toBe(true);
    // Untagged DP1 is in no boss pool, so a Blackblooded draw could never produce it. Only the
    // untargeted action can, which is what the policy must be playing.
    const desecrations = [...r.policy.values()].filter((a) => a.currency === 'desecrate');
    expect(desecrations.length).toBeGreaterThan(0);
    expect(desecrations.every((a) => a.boss === undefined)).toBe(true);
    // Same shape as the tagged case (NP1's family is occupied, so only DP1 and the three junk suffixes
    // are legal), of either side:  E = 1 + ½·(1 + E) ⇒ E = 3.
    expect(r.expectedCost).toBeCloseTo(3, 9);
  });
});

describe('markovFromItem — Omen of Light clears desecrated junk (hand-computed)', () => {
  // Start [NP1 | DS1], target {NP1}: DS1 is desecrated junk squatting the suffix. Three ways to shift it:
  //   plain annul   — 1, but only ½ hits DS1 (NP1 is removable too) and the miss loses the target
  //   Dextral annul — priced dear at 5 here, P=1
  //   Omen of Light — 1 + 0.3, P=1 outright
  // ⇒ Light is the cheapest certainty at 1.3, so VI must pick it over both.
  const start = rare([placed('NP1')], [placed('DS1')]);
  const prices: Prices = {
    currency: { exalt: 1, annul: 1, chaos: 99, desecrate: 1 },
    omens: { OmenofLight: 0.3, OmenofDextralAnnulment: 5 },
  };

  it('removes the desecrated mod outright (E = 1.3) and is chosen over a random or side annul', () => {
    const r = markovFromItem(data, prices, start, [{ modId: 'NP1' }]);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(1.3, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).toEqual({ currency: 'annul', light: true });
    // Deterministic: exactly one outgoing edge, at P=1, straight to the goal.
    const outs = r.edges.filter((e) => e.from === s0.key);
    expect(outs).toHaveLength(1);
    expect(outs[0]!.prob).toBeCloseTo(1, 12);
    expect(r.nodes.find((nd) => nd.key === outs[0]!.to)!.isGoal).toBe(true);
  });

  it('without the omen priced, the same craft falls back to the random annul', () => {
    // Drop OmenofLight from the sheet: the lever disappears (a missing price can't mint a free omen),
    // so the best remaining certainty is the dear Dextral annul at 5 — strictly worse than 1.3.
    const noLight: Prices = { ...prices, omens: { OmenofDextralAnnulment: 5 } };
    const r = markovFromItem(data, noLight, start, [{ modId: 'NP1' }]);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).not.toEqual({ currency: 'annul', light: true });
    expect(r.expectedCost).toBeGreaterThan(1.3);
  });
});

describe('markovFromItem — Perfect Essence as an MDP action (hand-computed)', () => {
  // Base P: normal prefix NP1 + normal suffix NS1, and a PERFECT-ESSENCE prefix PE1 in the essence pool.
  // PE1 has weight 0 — a perfect-essence mod never rolls from the normal pool, it is only ever forced on.
  const pbase: ItemBase = {
    id: 'P', name: 'P', category: 'Wands', // a real Weapon category: boss omens are "Weapon or Jewellery" only (bossOmenAllowed)
    pools: {
      normal: { prefixes: ['NP1'], suffixes: ['NS1'] },
      desecrated: { prefixes: [], suffixes: [] },
      essence: { prefixes: ['PE1'], suffixes: [] },
    },
  };
  const pdata: PatchData = {
    patch: 't',
    mods: new Map([
      ['NP1', mk('NP1', 'prefix', 'Fp1', 'normal')],
      ['NS1', mk('NS1', 'suffix', 'Fs1', 'normal')],
      ['PE1', { ...mk('PE1', 'prefix', 'Fpe', 'perfect_essence'), tiers: [{ name: 't1', ilvl: 1, weight: 0, ranges: [] }] }],
    ]),
    bases: new Map([['P', pbase]]),
  };
  const prare = (pre: ItemState['prefixes'], suf: ItemState['suffixes']): ItemState =>
    ({ base: pbase, level: 100, rarity: 'rare', prefixes: pre, suffixes: suf });

  it('a Crystallisation omen makes the removal certain, so the essence alone costs E = 15', () => {
    // Start [NP1 | NS1], target {NS1, PE1}. NP1 is the junk to feed the essence; NS1 must survive.
    // Raw essence: the removal is uniform over the 2 mods.
    //   ½ → eats NP1 ⇒ goal
    //   ½ → eats NS1 ⇒ PE1 lands but the wanted suffix is gone, and NS1 must be re-added
    // A Sinistral Crystallisation omen constrains the removal to prefixes, where NP1 is the only
    // candidate ⇒ P=1. Priced free here, so it strictly dominates: E = the essence price alone.
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, perfect_essence: 15 }, omens: { OmenofSinistralCrystallisation: 0 } };
    const r = markovFromItem(pdata, prices, prare([placed('NP1')], [placed('NS1')]), [{ modId: 'NS1' }, { modId: 'PE1' }]);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(15, 9);
    expect(r.nodes.find((nd) => nd.isStart)!.action)
      .toEqual({ currency: 'perfect-essence', target: 'PE1', side: 'prefix' });
  });

  it('without the Crystallisation omen priced, the raw ½ essence is the only route', () => {
    // Same craft, omen unpriced ⇒ not offered (no free omens). The raw essence eats NS1 half the time,
    // and recovering costs an exalt to put NS1 back: E = 15 + ½·(cost of re-adding NS1).
    const prices: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, perfect_essence: 15 }, omens: {} };
    const r = markovFromItem(pdata, prices, prare([placed('NP1')], [placed('NS1')]), [{ modId: 'NS1' }, { modId: 'PE1' }]);
    expect(r.feasible).toBe(true);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).toEqual({ currency: 'perfect-essence', target: 'PE1' });
    // The uniform removal over the item's 2 mods, pinned exactly: two outcomes at ½ each, and only the
    // one that ate the junk NP1 reaches the goal — the other keeps PE1 but has swallowed NS1.
    const outs = r.edges.filter((e) => e.from === s0.key);
    expect(outs).toHaveLength(2);
    for (const e of outs) expect(e.prob).toBeCloseTo(0.5, 12);
    expect(outs.filter((e) => r.nodes.find((nd) => nd.key === e.to)?.isGoal)).toHaveLength(1);
    expect(r.expectedCost).toBeGreaterThan(15); // strictly dearer than the guaranteed-removal route
  });

  it('takes one of its own side when that side is full, whatever the other side holds', () => {
    // Prefixes full (NP1 + two junk) and the essence wants a prefix: the removal is a prefix for certain, never the
    // wanted suffix (tried in game 2026-12-31), so one essence finishes the item and no omen is worth a price.
    const three: ItemState = prare(
      [placed('NP1'), placed('J1'), placed('J2')], [placed('NS1')]);
    const withJunk: PatchData = {
      ...pdata,
      mods: new Map([...pdata.mods,
        ['J1', mk('J1', 'prefix', 'Fj1', 'normal')], ['J2', mk('J2', 'prefix', 'Fj2', 'normal')]]),
    };
    const noOmen: Prices = { currency: { exalt: 1, annul: 1, chaos: 99, perfect_essence: 15 }, omens: {} };
    const spare = { prefixes: 2, suffixes: 2 };
    const rNo = markovFromItem(withJunk, noOmen, three, [{ modId: 'NS1' }, { modId: 'PE1' }], { spare });
    expect(rNo.nodes.find((nd) => nd.isStart)!.action).toEqual({ currency: 'perfect-essence', target: 'PE1' });
    expect(rNo.expectedCost).toBeCloseTo(15, 9);

    const withOmen: Prices = { ...noOmen, omens: { OmenofSinistralCrystallisation: 1, OmenofDextralCrystallisation: 1 } };
    const rYes = markovFromItem(withJunk, withOmen, three, [{ modId: 'NS1' }, { modId: 'PE1' }], { spare });
    expect(rYes.nodes.find((nd) => nd.isStart)!.action).toEqual({ currency: 'perfect-essence', target: 'PE1' });
  });

  it('rejects a perfect-essence target that is not in the base essence pool', () => {
    const offPool: PatchData = {
      ...pdata,
      bases: new Map([['P', { ...pbase, pools: { ...pbase.pools, essence: { prefixes: [], suffixes: [] } } }]]),
    };
    const b = offPool.bases.get('P')!;
    const prices: Prices = { currency: { exalt: 1, annul: 1, perfect_essence: 15 }, omens: {} };
    const r = markovFromItem(offPool, prices, { ...prare([placed('NP1')], [placed('NS1')]), base: b },
      [{ modId: 'NS1' }, { modId: 'PE1' }]);
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/essence pool/i);
  });
});

/**
 * CARVED ALTERNATIVES — two slots may each offer a desecrated mod, so long as one of them can be
 * filled another way.
 *
 * The old rule counted carved mods in the TARGET and refused at two, which also refused "carved Cast
 * Speed, or failing that a normal one" in two slots — an ask where only one carved mod ever lands.
 * The limit is on the finished item, and it is now enforced structurally: the carved candidates go
 * into the lattice's conflict masks, so no state holds two. The action space already agreed (a bone
 * needs an item carrying no bone-placed mod), which is what makes the pruning sound.
 */
describe('markovFromItem — desecrated alternatives', () => {
  // A carved prefix (DP1) and a carved suffix (DS2), plus a ROLLABLE suffix so one of the two slots can
  // be filled without a bone — which is exactly the case the old rule refused outright.
  const twoCarved = (): PatchData => ({
    patch: 't',
    mods: new Map([
      ...data.mods,
      ['DS2', mk('DS2', 'suffix', 'FdS2', 'desecrated', ['amanamu_mod'])],
      ['NS1', mk('NS1', 'suffix', 'Fs1', 'normal')],
    ]),
    bases: new Map([['S', {
      ...base,
      pools: {
        normal: { prefixes: ['NP1'], suffixes: ['NS1'] },
        desecrated: { prefixes: ['DP1'], suffixes: ['DS1', 'DS2'] },
        essence: { prefixes: [], suffixes: [] },
      },
    }]]),
  });
  const prices: Prices = { currency: { exalt: 1, annul: 1, desecrate: 1 }, omens: {} };

  it('accepts two slots that each OFFER a carved mod, when one has a normal alternative', () => {
    const d = twoCarved();
    const b2 = d.bases.get('S')!;
    // The fractured NP1 is not a target: it stays, in a free prefix (TODO 28).
    const r = markovFromItem(d, prices, { ...rare([placed('NP1', true)], []), base: b2 }, [
      { modId: 'DP1', slot: 0 },
      { modId: 'DS2', slot: 1 }, { modId: 'NS1', slot: 1 },
    ], { spare: { prefixes: 1, suffixes: 0 } });
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeLessThan(Infinity);
  });

  /**
   * …and the finished item never carries two of them. This is the property the relaxation rests on:
   * loosening the target check would be wrong if the lattice could then reach an item the game
   * forbids, so the goal states are inspected directly rather than trusted.
   */
  it('never finishes on an item holding two carved mods', () => {
    const d = twoCarved();
    const b2 = d.bases.get('S')!;
    // The fractured NP1 is not a target: it stays, in a free prefix (TODO 28).
    const r = markovFromItem(d, prices, { ...rare([placed('NP1', true)], []), base: b2 }, [
      { modId: 'DP1', slot: 0 },
      { modId: 'DS2', slot: 1 }, { modId: 'NS1', slot: 1 },
    ], { spare: { prefixes: 1, suffixes: 0 } });
    expect(r.feasible).toBe(true);
    for (const nd of r.nodes) {
      expect(nd.present.filter((ids) => ids.includes('DP1') || ids.includes('DS2')).length).toBeLessThanOrEqual(1);
    }
  });
});

/**
 * THE ITEM YOU ALREADY HOLD counts toward the one-per-item caps — or the model plans a step the game
 * refuses.
 *
 * Both rules are "an item carries at most one of these", and the model reaches them by opposite
 * routes. A held CARVED mod is recognised: `classifyStart` flags it (from `PlacedMod.desecrated`, or
 * simply from its pool), and `hasDesecrated` then empties both bone builders, so `push` never even
 * stores the action. A held ESSENCE mod is not: it lands in `jp`/`js`, which is a bare count with no
 * marker, so nothing downstream can tell it from ordinary junk.
 *
 * The finished item is safe either way — `isAccepting` demands zero junk — so this is about the ROUTE,
 * and the illegal one is the cheap one: a Perfect Essence's swap does some of the annulling for free,
 * so the model prefers it and quotes a cost that comes in low.
 *
 * Real 0.5.0 data rather than the synthetic base above, because the point is which mods the shipped
 * pools actually contain.
 */
describe('markovFromItem — one carved mod, one essence modifier, counting the item you hold', () => {
  const real = loadPatch('data/patches/0.5.0');
  const rp = loadPrices('data/patches/0.5.0');
  const wand = real.bases.get('Wands')!;
  const placed = (id: string) => ({ modId: id, tierName: real.mods.get(id)!.tiers[0]!.name });
  const item = (prefixes: string[], suffixes: string[]): ItemState => ({
    base: wand, level: 82, rarity: 'rare',
    prefixes: prefixes.map(placed), suffixes: suffixes.map(placed),
  });
  const CAST = 'Wands/IncreasedCastSpeed';
  const CRIT = 'Wands/SpellCriticalStrikeChance';
  const HELD_ESS = 'Wands/PerfectEssence_EssenceAbyss';
  const WANT_ESS = 'Wands/PerfectEssence_FireDamage';
  const HELD_DES = 'Wands/Desecrated_DamageOverTime';
  const WANT_DES = 'Wands/Desecrated_SpellAreaOfEffect';

  // Refused until 2026-12-26, when a held essence mod nobody asked for was junk the model could not tell from any other.
  it('plays the wanted essence only where it is sure to take the unwanted essence modifier off', () => {
    const r = markovFromItem(real, rp, item([HELD_ESS], [CAST, CRIT]), [{ modId: WANT_ESS }]);
    expect(r.feasible).toBe(true);
    const playsEssence = (a: unknown): boolean => JSON.stringify(a ?? '').includes('essence');
    const held = r.nodes.filter((n) => n.obstacles?.some((ids) => ids.includes(HELD_ESS)));
    expect(held.length).toBeGreaterThan(0);
    // An essence takes a modifier off before it adds, so it plays only where the held one is sure to be what it takes:
    // alone on the item, or alone on the side an omen aims at.
    const beside = held.filter((n) => playsEssence(n.action) && (n.junkPrefixes > 0 || (n.junkSuffixes > 0 && !(n.action?.currency === 'perfect-essence' && n.action.side))));
    expect(beside).toEqual([]);
    expect(r.nodes.some((n) => playsEssence(n.action))).toBe(true);
  });

  it('refuses it where the one on the item is fractured and can never leave', () => {
    const start = item([HELD_ESS], [CAST, CRIT]);
    const r = markovFromItem(real, rp, { ...start, prefixes: start.prefixes.map((p) => ({ ...p, fractured: true })) }, [{ modId: WANT_ESS }]);
    expect(r.feasible).toBe(false);
    // Named by its words, not by its name in the game's files.
    expect(r.reason).toContain('Mark of the Abyssal Lord');
    expect(r.reason).not.toContain(HELD_ESS);
  });

  // With no essence target no essence is ever played: the held mod is only something to take off.
  it('plans normally when the held essence mod is just junk in the way', () => {
    const r = markovFromItem(real, rp, item([HELD_ESS], [CAST]), [{ modId: CRIT }]);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeGreaterThan(0);
  });

  // …and the held mod being the target itself is the ordinary "you already have it" case: it is
  // `present`, not junk, and `perfectEssenceOutcomes` already declines to add what is on the item.
  it('accepts the held essence mod when it IS the target', () => {
    const r = markovFromItem(real, rp, item([HELD_ESS], [CAST]), [{ modId: HELD_ESS }, { modId: CAST }]);
    expect(r.feasible).toBe(true);
  });

  /**
   * The desecration half, which needs no refusal because the state carries the fact. This is the
   * assertion the rule never had: a bone is not merely priced out of the policy but STRUCTURALLY
   * absent from every state where a carved mod is already on the item.
   */
  it('never plays a bone while a carved mod is already on the item', () => {
    const r = markovFromItem(real, rp, item([HELD_DES], [CAST]), [{ modId: WANT_DES }], { solver: 'policy' });
    expect(r.feasible).toBe(true);
    const start = r.nodes.find((nd) => nd.isStart)!;
    expect(start.desecratedJunk).toBe('prefix'); // recognised from its pool, with nothing marking it
    const bones = [...r.policy.entries()]
      .filter(([, a]) => a.currency === 'desecrate')
      .map(([key]) => decodeState(key as StateKey));
    // Not vacuous: the craft does desecrate, just never before the held carved mod is gone.
    expect(bones.length).toBeGreaterThan(0);
    expect(bones.every((st) => st.flagged === FLAG_NONE)).toBe(true);
  });
});
