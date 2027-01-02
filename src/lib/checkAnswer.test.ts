import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from './solve.ts';
import { checkAnswer, recostAnswer } from './checkAnswer.ts';
import { forChecking } from '../simple/serverCache.ts';

// The browser's quick check of an answer it did not solve (2026-11-25): a big step the server keeps unchecked.
// Every kind of request the simple page sends: a step from a white base, a held step, and a held item priced in
// the plan from a new base (`orFresh`). Code the browser runs: on the shipped patch.
const sheet = loadFrozenPrices();
const currency: Record<string, number> = { ...sheet.currency, 'emotion:Liquid Paranoia': 3, 'flux:fire': 5 };
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...sheet, currency } };
const div = eng.prices.currency.divine!;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 8 };
const ring = ['Rings/FireResistance', 'Rings/ColdResistance'].map((modId) => ({ modId, tierDisplay: 2 }));

const CRAFTS: readonly [string, SolveRequest][] = [
  ['from a white base', { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix, suffix], effort, spare: { prefixes: 2, suffixes: 2 } }],
  ['a held step', { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, suffix], effort }],
  ['a held item priced from a new base', { kind: 'lab', targets: ring, spare: { prefixes: 3, suffixes: 1 }, effort: { ...effort, fractureOrb: true }, baseCost: div, orFresh: true,
    from: { item: { baseId: 'Rings', level: 82, rarity: 'magic', prefixes: [], suffixes: [{ modId: 'Rings/FireResistance', tierDisplay: 2 }] } } }],
  // 2026-12-29: a plan that ends beside a low roll of the mod its essence gave, and one that uses an emotion on a full side.
  ['a ring done beside a low roll', { kind: 'lab', from: { baseId: 'Rings', level: 82 }, effort, baseCost: div, spare: { prefixes: 3, suffixes: 2 },
    targets: [{ modId: 'Rings/FireResistance', tierDisplay: 3, slot: 1 }, { modId: 'Rings/Essence_FireResistance', tierDisplay: 1, slot: 1 }] }],
  // 2026-12-29: "any 2 of three", each rolled or from an Essence, the two copies of one counted once.
  ['boots with any 2 of three resistances', { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, effort, baseCost: 5, spare: { prefixes: 3, suffixes: 1 },
    targets: ['Fire', 'Cold', 'Lightning'].flatMap((e) => [{ modId: `Boots_dex/${e}Resistance`, tierDisplay: 4, slot: 1, need: 2 },
      { modId: `Boots_dex/Essence_${e}Resistance`, tierDisplay: 1, slot: 1, need: 2, copyOf: `Boots_dex/${e}Resistance` }]) }],
  // 2026-12-29: a plan that may finish on another resistance and turn it with a Flux was checked as one that can't.
  ['a ring a Flux may finish', { kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 5 }, { modId: 'Rings/FireResistance', tierDisplay: 2 }],
    item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [{ modId: 'Rings/IncreasedLife', tierDisplay: 5 }], suffixes: [] } }],
  ['a jewel with a full side', { kind: 'item', effort, spare: { prefixes: 1, suffixes: 2 }, targets: [{ modId: 'Jewels/JewelAttackDamage', tierDisplay: 1 }],
    item: { baseId: 'Jewels_ruby', level: 82, rarity: 'rare', suffixes: [], prefixes: ['MaximumRage', 'LifeCost'].map((m) => ({ modId: `Jewels/Jewel${m}`, tierDisplay: 1 })) } }],
];

const solved = new Map<string, SolveResult>();
const solveOf = (name: string, req: SolveRequest): SolveResult => {
  let r = solved.get(name);
  if (!r) { r = runSolve(eng, req); solved.set(name, r); }
  return r;
};

describe('a browser checks an answer it did not solve (checkAnswer.ts)', () => {
  for (const [name, req] of CRAFTS) {
    it(`passes a right answer and draws its plan again: ${name}`, { timeout: 300_000 }, () => {
      const r = solveOf(name, req);
      expect(r.markov.bound).toBe('exact');
      if (name.includes('a Flux')) expect(r.markov.flux?.key).toBe('flux:fire');
      if (name.includes('new base')) expect(r.markov.freshFallback).toBe(true);
      // As it goes up: cut to the route, without its drawn plan.
      const c = checkAnswer(eng, req, forChecking(r));
      expect(c).toMatchObject({ ok: true });
      if (!c.ok) return;
      expect(c.answer.markov.expectedCost).toBe(r.markov.expectedCost);
      expect(c.answer.markov.nodes.map((n) => n.key)).toEqual(r.markov.nodes.map((n) => n.key));
      // Each mod with the tier asked for, and assumed odds still called so (2026-12-30).
      expect(c.answer.markov.nodes.map((n) => [n.present, n.blocked])).toEqual(r.markov.nodes.map((n) => [n.present, n.blocked]));
      expect(r.markov.nodes.some((n) => n.present.some((x) => x.tier !== undefined))).toBe(true);
      expect(c.answer.markov.assumedOdds).toBe(r.markov.assumedOdds);
      expect(c.answer.markov.edges.map((e) => [e.from, e.to, e.prob])).toEqual(r.markov.edges.map((e) => [e.from, e.to, e.prob]));
    });
  }

  it("costs a kept plan again at another price of a new base, a part 2 that starts over too", { timeout: 300_000 }, () => {
    // A base typed in divines, or a start over that redoes part 1, costs other exalts at every price refresh (2027-01-02).
    const name = 'a held item that can start over';
    const req: SolveRequest = { kind: 'lab', from: { item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] } }, targets: [prefix, suffix], effort, baseCost: 5, rebuyable: true };
    const r = solveOf(name, req);
    expect(r.markov.routes!.actions.some((a) => a.currency === 'restart')).toBe(true);
    const dear = { ...req, baseCost: 5.5 } as SolveRequest;
    const c = recostAnswer(eng, dear, forChecking(r));
    expect(c).toMatchObject({ ok: true });
    if (!c.ok) return;
    const exact = solveOf(`${name}, dearer`, dear).markov.expectedCost;
    expect(c.answer.markov).toMatchObject({ bound: 'upper', recosted: true });
    expect(c.answer.markov.expectedCost).toBeGreaterThanOrEqual(exact * (1 - 1e-6));
    expect(c.answer.markov.expectedCost).toBeLessThanOrEqual(exact * 1.1);
    const over = (x: SolveResult) => x.markov.routes!.actions.flatMap((a) => (a.currency === 'restart' ? [a.cost] : []));
    expect(over(c.answer)).toEqual(over(solveOf(`${name}, dearer`, dear)));
    // The plain check still wants the price asked about.
    expect(checkAnswer(eng, dear, forChecking(r))).toMatchObject({ ok: false });
  });

  it('calls a plan wrong that finishes on one resistance twice, where two different ones are asked for', { timeout: 300_000 }, () => {
    // Held already: only a Flux makes such a pair, an essence can't add one beside the other.
    const [, white] = CRAFTS.find(([n]) => n.includes('any 2 of three'))!;
    const both = [{ modId: 'Boots_dex/FireResistance', tierDisplay: 4 }, { modId: 'Boots_dex/Essence_FireResistance', tierDisplay: 1 }];
    const req = { kind: 'item', effort, spare: { prefixes: 3, suffixes: 1 }, targets: white.targets,
      item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: both } } as SolveRequest;
    const old = { ...req, targets: req.targets.map(({ copyOf: _c, ...t }) => t) } as SolveRequest;
    expect(checkAnswer(eng, req, forChecking(runSolve(eng, old)))).toMatchObject({ ok: false });
  });

  // Two rules a request can carry that the check once left out (2026-12-23), so it called these plans wrong and the
  // page dropped them from the server for everyone: a Breach Ring's own quality cap, and a step that has to end
  // without a desecrated mod.
  it("passes a Breach Ring's plan, whose catalysts go up to 40% quality", { timeout: 300_000 }, () => {
    const priced = { ...eng, prices: { ...eng.prices,
      currency: { ...eng.prices.currency, 'catalyst:xophs': 97.41, 'catalyst:tuls': 65.38, 'catalyst:eshs': 53.38 },
      omens: { ...eng.prices.omens, OmenofCatalysingExaltation: 33.35 } } };
    const three = ['Fire', 'Cold', 'Lightning'].map((e) => ({ modId: `Rings/${e}Resistance`, tierDisplay: 1 }));
    const req: SolveRequest = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: three, effort, spare: { prefixes: 3, suffixes: 0 }, baseCost: div, maxQuality: 40 };
    const r = forChecking(runSolve(priced, req));
    const t = r.markov.routes!;
    // The plan really raises a ring past the usual 20%, or this test would prove nothing.
    expect([...t.act].some((a, i) => a >= 0 && t.goal[i] === 0 && JSON.stringify(t.actions[a]).includes('"quality":40'))).toBe(true);
    expect(checkAnswer(priced, req, r)).toMatchObject({ ok: true, answer: { markov: { expectedCost: r.markov.expectedCost } } });
    expect(recostAnswer(priced, req, r)).toMatchObject({ ok: true });
    // …and the same plan on a ring that stops at 20% is still refused.
    const { maxQuality: _q, ...plain } = req;
    expect(checkAnswer(priced, plain, r).ok).toBe(false);
  });

  it('passes a step that has to end without a desecrated mod', { timeout: 300_000 }, () => {
    const req: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: ['Wands/WandMoreSpellDamage', 'Wands/IncreasedCastSpeed'].map((modId) => ({ modId, tierDisplay: 2 })),
      effort, spare: { prefixes: 2, suffixes: 2 }, baseCost: div, boneFreeEnd: true };
    const r = forChecking(runSolve(eng, req));
    expect(checkAnswer(eng, req, r)).toMatchObject({ ok: true, answer: { markov: { expectedCost: r.markov.expectedCost } } });
    const { boneFreeEnd: _b, ...plain } = req;
    expect(checkAnswer(eng, plain, r).ok).toBe(false);
  });

  it('refuses an answer that states another cost, plays another move, or answers another craft', { timeout: 300_000 }, () => {
    const [name, req] = CRAFTS[0]!;
    const r = forChecking(solveOf(name, req));
    const t = r.markov.routes!;
    const cheaper = { ...r, markov: { ...r.markov, expectedCost: r.markov.expectedCost * 0.99 } };
    const i = t.act.findIndex((a, k) => a >= 0 && t.goal[k] === 0);
    const act = Int32Array.from(t.act); act[i] = (act[i]! + 1) % t.actions.length;
    const moved = { ...r, markov: { ...r.markov, routes: { ...t, act } } };
    const other: SolveRequest = { ...req, targets: [prefix, { ...suffix, tierDisplay: 1 }] };
    for (const [q, a] of [[req, cheaper], [req, moved], [other, r]] as const) expect(checkAnswer(eng, q, a).ok).toBe(false);
    // …and never throws on something that is not an answer at all.
    expect(checkAnswer(eng, req, { kind: 'lab' } as unknown as SolveResult).ok).toBe(false);
    expect(checkAnswer(eng, req, { ...r, markov: { ...r.markov, routes: { ...t, keys: [] } } }).ok).toBe(false);
    // A refusal found something wrong with the plan: it is not `inconclusive`, so the page drops it for everyone.
    for (const [q, a] of [[req, cheaper], [req, moved], [other, r]] as const) expect(checkAnswer(eng, q, a)).not.toHaveProperty('inconclusive');
  });

  // A check that runs out of time (a slow phone on a big plan) has found nothing wrong: the page must not drop a
  // right plan from the server for everyone because of it (serverCache.ts `serverLookup`).
  it('says a check that ran out of time proved nothing, so a right plan is not dropped for it', { timeout: 300_000 }, () => {
    for (const [name, req] of CRAFTS) {
      const r = forChecking(solveOf(name, req));
      expect(checkAnswer(eng, req, r)).toMatchObject({ ok: true });
      expect(checkAnswer(eng, req, r, -1)).toMatchObject({ ok: false, inconclusive: true, reason: 'the check ran out of time' });
    }
  });

  // The plan library keeps its answers across the data change that gave a two-hand sword's Bloodvial a fourth result
  // (server/library.mjs `KEPT_AS`), on the word that this check refuses the plans it made wrong.
  it("refuses a plan from before a Bloodvial had one more result, and a shield's new suffix is planned", { timeout: 300_000 }, () => {
    const priced = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, 'bloodmark:komaki': 50, 'bloodmark:eldra': 50 } } };
    const id = 'TwoHand_Swords';
    const sword = eng.data.bases.get(id)!;
    const komaki = sword.pools.bloodforged!.komaki!;
    expect(komaki.suffixes).toHaveLength(4);
    const three = { ...sword, pools: { ...sword.pools, bloodforged: { komaki: { ...komaki, suffixes: komaki.suffixes.filter((s) => !s.includes('SandDisks')) } } } };
    const before = { ...priced, data: { ...eng.data, bases: new Map(eng.data.bases).set(id, three) } };
    const req: SolveRequest = { kind: 'lab', from: { baseId: id, level: 82 }, targets: [{ modId: `${id}/Blood_MeleeStrikesSplash1`, tierDisplay: 1 }], effort, spare: { prefixes: 3, suffixes: 2 }, baseCost: div };
    const old = runSolve(before, req);
    expect(checkAnswer(before, req, forChecking(old))).toMatchObject({ ok: true });
    const c = checkAnswer(priced, req, forChecking(old));
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.inconclusive ?? false).toBe(false);
    expect(runSolve(priced, req).markov.expectedCost).toBeGreaterThan(old.markov.expectedCost);
    const shield = runSolve(priced, { ...req, from: { baseId: 'Shields_str', level: 82 }, targets: [{ modId: 'Shields/Blood_ShieldMaxBlock1', tierDisplay: 1 }] });
    expect(shield.markov.bound).toBe('exact');
    expect(shield.markov.expectedCost).toBeGreaterThan(0);
  });
});
