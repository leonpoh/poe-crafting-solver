import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from './solve.ts';
import { followStep, walkthrough, withFreshBase, LADDER_CARDS } from '../simple/words.ts';
import { routeFor } from './engine.ts';
import { START_OVER } from './stateWords.ts';
import { playFinishes, playStep } from './finishes.ts';
import { checkAnswer } from './checkAnswer.ts';
import { heldKeyIn } from './heldInFresh.ts';

// A held item's own solve has no "start over" (it would land back on the item, which cannot be bought again), so
// once it went wrong the plan had to dig it out however dear. On 2026-11-20 a Magic ring holding one of three
// wanted resistances was priced at 109 div on the home page, beside 53 div for the same craft from a new base.
// `orFresh` prices the held item in the from-white plan too, read from its own state, and keeps the cheaper.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const div = eng.prices.currency.divine!;
const targets = ['Rings/FireResistance', 'Rings/ColdResistance'].map((modId) => ({ modId, tierDisplay: 2 }));
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const spare = { prefixes: 3, suffixes: 1 };
const item = { baseId: 'Rings', level: 82, rarity: 'magic' as const, prefixes: [], suffixes: [{ modId: 'Rings/FireResistance', tierDisplay: 5 }] };
const held: SolveRequest = { kind: 'lab', from: { item }, targets, spare, effort, baseCost: div };

describe('a held item never costs more than starting over on a new base', () => {
  it('prices the held ring in the plan from a white base, where that is cheaper', () => {
    const alone = runSolve(eng, held).markov;
    const fresh = runSolve(eng, { ...held, from: { baseId: 'Rings', level: 82 } }).markov;
    const either = runSolve(eng, { ...held, orFresh: true }).markov;
    expect(alone.bound).toBe('exact');
    expect(either.bound).toBe('exact');
    // The case this guards: alone, the held ring costs more than a new base and its whole craft.
    expect(alone.expectedCost).toBeGreaterThan(fresh.expectedCost + div);
    expect(either.freshFallback).toBe(true);
    expect(either.expectedCost).toBeLessThan(alone.expectedCost);
    expect(either.expectedCost).toBeLessThanOrEqual(fresh.expectedCost + div + 1e-6);
    // The plan starts from the ring the player holds, and starting over is one of its moves.
    expect(either.nodes.find((n) => n.isStart)?.rarity).toBe('magic');
    expect(either.nodes.some((n) => n.isRestart)).toBe(true);
    // …and its start over is a new white base, never "step 1", which is the ring itself.
    const said = walkthrough(either, (n) => n.key, LADDER_CARDS).flatMap((st) => [st.next, ...st.otherwise.map((o) => o.then)]);
    expect(said.some((t) => /new white base/.test(t))).toBe(true);
    expect(said.filter((t) => /from step 1/.test(t))).toEqual([]);
  }, 300_000);

  it('plays the plan out from the held item, so the page can say what budget to bring', () => {
    // A plan that sets the held item aside had no play-out (2026-11-20 audit), so the budget line was hidden.
    const either = runSolve(eng, { ...held, orFresh: true, playOut: true }).markov;
    expect(either.freshFallback).toBe(true);
    const rp = either.replay;
    expect(rp?.costPercentiles.length).toBeGreaterThan(90);
    // Played from the held ring, not from a white base: its mean is the held plan's cost, not the fresh one's.
    const fresh = runSolve(eng, { ...held, from: { baseId: 'Rings', level: 82 }, playOut: true }).markov;
    expect(Math.abs(rp!.meanCost - either.expectedCost)).toBeLessThan(Math.abs(rp!.meanCost - fresh.expectedCost));
    expect(Math.abs(rp!.meanCost - either.expectedCost) / either.expectedCost).toBeLessThan(0.1);
  }, 300_000);

  it('sends a player following the plan to a new white base when it starts over, never back to the held item', () => {
    // Start crafting followed a start over back to the plan's start, the held ring itself (2026-11-20 audit).
    const plan = runSolve(eng, { ...held, orFresh: true }).markov;
    const white = plan.nodes.find((n) => n.isRestart)!;
    const either = withFreshBase(plan, routeFor(eng, plan, white.key));
    const start = either.nodes.find((n) => n.isStart)!;
    const restarts = either.nodes.flatMap((n) => followStep(either, n.key)?.outcomes.filter((o) => o.kind === 'restart') ?? []);
    expect(restarts.length).toBeGreaterThan(0);
    for (const o of restarts) {
      expect(o.to).not.toBe(start.key);
      const base = either.nodes.find((n) => n.key === o.to)!;
      expect(base.rarity).toBe('normal');
      // …and the plan goes on from the new base.
      expect(followStep(either, o.to)?.outcomes.length).toBeGreaterThan(0);
    }
    // Every move's results still add up to one: nothing joined on is counted twice.
    for (const n of either.nodes) {
      const f = followStep(either, n.key);
      if (f) expect(f.outcomes.reduce((a, o) => a + o.chance, 0)).toBeCloseTo(1, 9);
    }
  }, 300_000);
});

// A modifier the Fracturing Orb locked is taken out of the held item's own craft (its slot and its family), so its state
// there names an item WITHOUT it. Read in the white base's plan by that name, the locked slot was free again: this ring's
// one spare suffix is locked, and it was priced as if it could still take both wanted ones (2026-12-29).
describe('a held item with a fractured modifier nobody asked for', () => {
  const rare = (mods: { modId: string; tierDisplay: number; fractured?: boolean }[]) =>
    ({ baseId: 'Rings', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: mods });
  const ask = (mods: Parameters<typeof rare>[0], more: Partial<SolveRequest> = {}): SolveRequest => ({ ...held, from: { item: rare(mods) }, ...more } as SolveRequest);
  const fresh = (more: Partial<SolveRequest> = {}) => runSolve(eng, { ...held, from: { baseId: 'Rings', level: 82 }, ...more } as SolveRequest).markov;
  const junk = [{ modId: 'Rings/Dexterity', tierDisplay: 1, fractured: true }];

  it('is never priced as if a locked unwanted mod were gone: it is set aside, for a new base and its whole craft', () => {
    const white = fresh({ playOut: true });
    const either = runSolve(eng, ask(junk, { orFresh: true, playOut: true })).markov;
    expect(either.freshFallback).toBe(true);
    expect(either.setAside).toBe(true);
    expect(either.expectedCost).toBeCloseTo(white.expectedCost + div, 6);
    // Its plan is one move, on an item drawn with the lock it holds.
    const start = either.nodes.find((n) => n.isStart)!;
    expect(start.action).toBe(START_OVER);
    expect(start.fracturedJunk).toBe('suffix');
    expect(either.nodes.find((n) => n.isRestart)?.expectedCost).toBeCloseTo(white.expectedCost, 6);
    // Played out, every craft is a white base's and one base more (a play-out runs to a clock, so its crafts vary).
    expect(either.replay!.costPercentiles[0]).toBeGreaterThan(div);
    expect(either.replay!.movesPerCraft.restart).toBeGreaterThanOrEqual(1);
    expect(Math.abs(either.replay!.meanCost - either.expectedCost) / either.expectedCost).toBeLessThan(0.1);
    const spent = either.replay!.spendByMove.reduce((a, m) => a + m.spent, 0);
    expect(spent).toBeCloseTo(either.replay!.meanCost, 4);
    // The step cards go from the item to the new base, and on through its plan.
    const whole = withFreshBase(either, routeFor(eng, either, either.nodes.find((n) => n.isRestart)!.key));
    expect(followStep(whole, start.key)?.outcomes.map((o) => o.kind)).toEqual(['restart']);
    // …and what a craft lands as is read from the same crafts.
    const step = playStep(ask(junk, { orFresh: true }), either)!;
    expect(playFinishes(eng, step, 300)?.length).toBe(300);
  }, 300_000);

  it('keeps its own plan where that is cheaper than a new base', () => {
    const roomy = { spare: { prefixes: 3, suffixes: 1 }, baseCost: div * 1000 };
    const alone = runSolve(eng, ask(junk, roomy)).markov;
    const either = runSolve(eng, ask(junk, { ...roomy, orFresh: true })).markov;
    expect(either.freshFallback).toBeUndefined();
    expect(either.expectedCost).toBe(alone.expectedCost);
  }, 300_000);
});

// The white base's plan names an item with a WANTED mod locked by the same key with the lock on it. Read without it, gloves
// whose Life was fractured lost that Life to an Annulment and were offered a second Fracturing Orb (2026-12-30).
describe('a held item with a wanted modifier already fractured', () => {
  const cheapOrb = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, fracturing: 20 } } };
  const fire = 'Rings/FireResistance';
  // Chaos beside it: a wanted Cold is cheaper to go on with than to start over for since the bone's offers changed (2026-12-31).
  const both = [{ modId: fire, tierDisplay: 1 }, { modId: 'Rings/ChaosResistance', tierDisplay: 2 }];
  /** A Rare ring with the wanted Fire locked, both other suffixes junk, and these junk prefixes. */
  const ring = (junk: readonly string[]) => ({ baseId: 'Rings', level: 82, rarity: 'rare' as const,
    prefixes: junk.map((m) => ({ modId: `Rings/${m}`, tierDisplay: 1 })),
    suffixes: [{ modId: fire, tierDisplay: 1, fractured: true }, ...['Dexterity', 'Strength'].map((m) => ({ modId: `Rings/${m}`, tierDisplay: 1 }))] });
  const ask = (junk: readonly string[], fractureOrb: boolean, more: Partial<SolveRequest> = {}): SolveRequest => ({
    kind: 'lab', from: { item: ring(junk) }, targets: both, spare: { prefixes: 0, suffixes: 0 }, baseCost: 1, effort: { ...effort, fractureOrb }, ...more } as SolveRequest);

  it('keeps the lock on every item the plan makes of it: nothing takes the mod off, and no second Fracturing Orb is used', () => {
    for (const junk of [[], ['IncreasedLife'], ['IncreasedLife', 'IncreasedMana']]) {
      const plan = runSolve(cheapOrb, ask(junk, true, { orFresh: true })).markov;
      expect(plan.freshFallback).toBe(true);
      const start = plan.nodes.find((n) => n.isStart)!;
      const seen = new Set([start.key]);
      for (const key of seen) for (const e of plan.edges) if (e.from === key && !plan.nodes.find((n) => n.key === e.to)!.isRestart) seen.add(e.to);
      for (const n of plan.nodes.filter((x) => seen.has(x.key))) {
        expect([junk, n.key, n.present.map((x) => x.text)]).toEqual([junk, n.key, expect.arrayContaining(['+#% to Fire Resistance'])]);
        expect(n.action ?? '').not.toMatch(/^Fractur/);
        // Every item but a finished one has a next move with its results.
        expect([n.key, n.isGoal || plan.edges.some((e) => e.from === n.key)]).toEqual([n.key, true]);
      }
      // Never dearer than its own plan, nor than a new base and its whole craft.
      expect(plan.expectedCost).toBeLessThan(runSolve(cheapOrb, ask(junk, true)).markov.expectedCost);
      expect(plan.expectedCost).toBeLessThanOrEqual(plan.nodes.find((n) => n.isRestart)!.expectedCost + 1 + 1e-6);
    }
  }, 300_000);

  it('is set aside at once where the plan plays no Fracturing Orb, as that plan has no such item', () => {
    const plan = runSolve(cheapOrb, ask([], false, { orFresh: true, targets: both.map((t) => ({ ...t, tierDisplay: 1 })) })).markov;
    expect(plan.setAside).toBe(true);
    expect(plan.nodes.find((n) => n.isStart)?.action).toBe(START_OVER);
  }, 300_000);
});

// A crafted modifier nobody asked for is tracked by itself in the held item's own craft (markovSiblings.ts), which a white
// base's plan never does, so these boots were no state of that plan and kept their own: 2,118 ex beside 172 (2026-12-29).
describe('a held item with a crafted modifier nobody asked for', () => {
  it('is set aside for a new base where that is cheaper, and its first step draws it as it is', () => {
    const junk = 'Boots_dex/Essence_Dexterity';
    const boots = { baseId: 'Boots_dex', level: 82, rarity: 'rare' as const, prefixes: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 3 }],
      suffixes: [{ modId: 'Boots_dex/FireResistance', tierDisplay: 3 }, { modId: junk, tierDisplay: 1 }] };
    const ask = { kind: 'lab' as const, effort: { ...effort, fractureOrb: false }, spare: { prefixes: 2, suffixes: 1 }, baseCost: 6.6,
      targets: [['MovementVelocity', 3], ['FireResistance', 4], ['ColdResistance', 4]].map(([m, tierDisplay]) => ({ modId: `Boots_dex/${m}`, tierDisplay: Number(tierDisplay) })) };
    const white = runSolve(eng, { ...ask, from: { baseId: 'Boots_dex', level: 82 }, playOut: true }).markov;
    const either = runSolve(eng, { ...ask, from: { item: boots }, orFresh: true, playOut: true }).markov;
    expect(either.setAside).toBe(true);
    expect(either.expectedCost).toBeCloseTo(white.expectedCost + 6.6, 6);
    const start = either.nodes.find((n) => n.isStart)!;
    expect(start.action).toBe(START_OVER);
    expect(start.present.map((m) => m.text).join()).toMatch(/Movement Speed.*Fire Resistance.*Dexterity/);
    // Its play-out and the plan it goes on with are the new base's.
    expect(either.replay!.movesPerCraft.restart).toBeGreaterThanOrEqual(1);
    const whole = withFreshBase(either, routeFor(eng, either, either.nodes.find((n) => n.isRestart)!.key));
    expect(followStep(whole, start.key)?.outcomes.map((o) => o.kind)).toEqual(['restart']);
  }, 300_000);
});

// One resistance asked for: the new base may take an Essence of it, and a Flux may finish the held item. Either can win on
// either side, so the held item's state is read in the new base's own table, whichever resistances that names (2026-12-29).
describe('a held Rare asking for one resistance', () => {
  const ring = { baseId: 'Rings', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [{ modId: 'Rings/ColdResistance', tierDisplay: 3 }] };
  const plain = [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }, { modId: 'Rings/FireResistance', tierDisplay: 4 }];
  const twinned = [plain[0]!, { ...plain[1]!, slot: 1 }, { modId: 'Rings/Essence_FireResistance', tierDisplay: 2, slot: 1 }];
  const flux = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, 'flux:fire': 64.86 } } };
  const ask = (targets: typeof twinned | typeof plain, baseCost: number) =>
    ({ kind: 'lab' as const, effort: { ...effort, fractureOrb: false }, spare: { prefixes: 2, suffixes: 2 }, baseCost, targets });
  it('costs no more than a new base with an Essence, nor than its own plan with a Flux', () => {
    for (const base of [4, 400, 4000]) {
      const white = runSolve(flux, { ...ask(twinned, base), from: { baseId: 'Rings', level: 82 } }).markov;
      const own = runSolve(flux, { ...ask(plain, base), from: { item: ring } }).markov;
      const either = runSolve(flux, { ...ask(twinned, base), from: { item: ring }, orFresh: true }).markov;
      expect(either.expectedCost).toBeLessThanOrEqual(white.expectedCost + base + 1e-6);
      expect(either.expectedCost).toBeLessThanOrEqual(own.expectedCost + 1e-6);
      const start = either.nodes.find((n) => n.isStart)!;
      expect(start.rarity).toBe('rare');
      // Drawn as the ring it is: a Cold Resistance (junk, or the one a Flux turns), never a Life or a Fire it has not.
      expect(start.present.map((m) => m.text).join()).not.toMatch(/Life|Fire/);
      expect(start.present.length + start.junkSuffixes).toBe(1);
    }
  }, 300_000);
});

// A new base's plan that finishes with a Flux goes without the wanted resistance's Essence copy unless told to keep a place
// for the one the item holds. Without that place gloves with a crafted Cold Resistance read as gloves with the Life still
// missing, and with a second Cold Resistance as finished, "0 ex, your item already has every mod you asked for" (2026-12-30).
describe('a held Rare with a crafted resistance the craft wants', () => {
  const targets = [{ modId: 'Gloves_str/ColdResistance', tierDisplay: 5, slot: 1 }, { modId: 'Gloves_str/Essence_ColdResistance', tierDisplay: 2, slot: 1 },
    { modId: 'Gloves_str/IncreasedLife', tierDisplay: 4, slot: 2 }, { modId: 'Gloves_str/Essence_IncreasedLife', tierDisplay: 2, slot: 2 }];
  const crafted = { modId: 'Gloves_str/Essence_ColdResistance', tierDisplay: 1 };
  const flux = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, 'flux:cold': 75.48 } } };
  const ask = { kind: 'lab' as const, effort: { ...effort, fractureOrb: false }, spare: { prefixes: 2, suffixes: 2 }, baseCost: 5280, targets };
  for (const [name, more] of [['on its own', []], ['beside a rolled one', [{ modId: 'Gloves_str/ColdResistance', tierDisplay: 4 }]]] as const) {
    it(`still has its Life to craft, ${name}`, () => {
      const item = { baseId: 'Gloves_str', level: 74, rarity: 'rare' as const, prefixes: [{ modId: 'Gloves_str/IncreasedAccuracy', tierDisplay: 4 }], suffixes: [...more, crafted] };
      // The new base's own plan does finish with a Flux: the case this guards.
      expect(runSolve(flux, { ...ask, from: { baseId: 'Gloves_str', level: 74 } }).markov.flux).toBeDefined();
      const own = runSolve(flux, { ...ask, from: { item } }).markov;
      const either = runSolve(flux, { ...ask, from: { item }, orFresh: true }).markov;
      const start = either.nodes.find((n) => n.isStart)!;
      expect(start.isGoal).toBe(false);
      expect(start.present.map((m) => m.text).join()).not.toMatch(/Life/);
      expect(start.present.map((m) => m.text).join()).toMatch(/Cold/);
      expect(either.expectedCost).toBeGreaterThan(0);
      expect(either.expectedCost).toBeLessThanOrEqual(own.expectedCost + 1e-6);
      expect(either.nodes.some((n) => !n.isStart && n.isGoal)).toBe(true);
    }, 300_000);

    // No Flux was weighed for such an item, nor in the new base's plan it was read in: 952 ex where 611 will do (2026-12-30).
    // Both keep a place for the crafted mod beside the resistances a Flux turns.
    // Beside a rolled one it is set aside at once where a new base pays (`sharesFamily`, 2026-12-31).
    it.each([['its own plan', 5280], ['the new base\'s', more.length ? 150 : 700]])(`weighs a Flux for it, ${name}, in %s`, (_plan, baseCost) => {
      const item = { baseId: 'Gloves_str', level: 74, rarity: 'rare' as const, prefixes: [{ modId: 'Gloves_str/IncreasedAccuracy', tierDisplay: 4 }], suffixes: [...more, crafted] };
      const req = { ...ask, baseCost, from: { item }, orFresh: true, playOut: true };
      const answer = runSolve(flux, req);
      const m = answer.markov;
      const without = runSolve(flux, { ...req, playOut: false, excluded: ['flux:cold'] }).markov;
      expect(m.freshFallback === true).toBe(baseCost !== 5280);
      expect(m.flux?.kept).toEqual(['Gloves_str/Essence_ColdResistance']);
      expect(m.expectedCost).toBeLessThan(0.95 * without.expectedCost);
      expect(m.nodes.find((n) => n.isStart)!.present.map((x) => x.text).join()).toMatch(/Cold/);
      // Finished with the crafted Cold on it, an item needs no Flux: what the plan really costs, played, is not above it.
      // Within what 20,000 crafts of it can tell: 262.3, 256.0, 261.2, 254.7 and 258.3 over five seeds, where it says 256.8 (2026-12-30).
      expect(m.replay!.meanCost).toBeLessThan(m.expectedCost + 3 * m.replay!.stdErr);
      expect(m.replay!.meanCost).toBeGreaterThan(0.85 * m.expectedCost);
      // An item set aside at once is no state of the new base's plan, so its answer is solved here and never checked.
      expect(checkAnswer(flux, req, answer)).toMatchObject(m.setAside ? { ok: false, inconclusive: true } : { ok: true });
      const crafts = playFinishes(flux, playStep(req, m)!)!;
      expect(crafts.every((c) => c.some((x) => /ColdResistance/.test(x.modId)) && c.some((x) => /Life/.test(x.modId)))).toBe(true);
    }, 300_000);
  }
});

// A rolled Cold Resistance beside an Essence's: a Flux makes such an item, and no plan from a white base does, so that plan has no
// state for it. These gloves kept their own plan at 258 ex, beside 107 for a new base and its whole craft (2026-12-31).
describe('a held item with two modifiers of one family', () => {
  it('is set aside at once where a new base costs less', () => {
    const cold = (essence: string, tierDisplay: number) => ({ modId: `Gloves_str/${essence}ColdResistance`, tierDisplay });
    const life = (essence: string, tierDisplay: number) => ({ modId: `Gloves_str/${essence}IncreasedLife`, tierDisplay });
    const ask = { kind: 'lab' as const, effort: { ...effort, fractureOrb: false }, spare: { prefixes: 2, suffixes: 2 }, baseCost: 50,
      targets: [...[cold('', 5), cold('Essence_', 2)].map((t) => ({ ...t, slot: 1 })), ...[life('', 4), life('Essence_', 2)].map((t) => ({ ...t, slot: 2 }))] };
    const item = { baseId: 'Gloves_str', level: 74, rarity: 'rare' as const, prefixes: [], suffixes: [cold('', 4), cold('Essence_', 1)] };
    const white = runSolve(eng, { ...ask, from: { baseId: 'Gloves_str', level: 74 } }).markov;
    const own = runSolve(eng, { ...ask, from: { item } }).markov;
    const either = runSolve(eng, { ...ask, from: { item }, orFresh: true }).markov;
    expect(own.expectedCost).toBeGreaterThan(white.expectedCost + 50);
    expect(either.setAside).toBe(true);
    expect(either.expectedCost).toBeCloseTo(white.expectedCost + 50, 6);
  }, 300_000);
});

// With the Omen of Whittling in a plan, an item's state says how many of its unwanted mods sit under the omen's level
// line (2026-12-30: the held item's own solve left it out of its start). The held item's plan and the new base's each
// weigh the omen by themselves, so one can read levels where the other does not.
describe('a held Rare with a low-level unwanted modifier, read in the plan from a new base', () => {
  const cheap = { data: eng.data, prices: { ...eng.prices, omens: { ...eng.prices.omens, OmenofWhittling: 1 } } };
  const rare = {
    baseId: 'Rings', level: 82, rarity: 'rare' as const,
    prefixes: [{ modId: 'Rings/IncreasedMana', tierDisplay: eng.data.mods.get('Rings/IncreasedMana')!.tiers.length }],
    suffixes: [{ modId: 'Rings/FireResistance', tierDisplay: 1 }],
  };
  const { effort: _e, ...rest } = held;
  const ask = (whittled: boolean): Extract<SolveRequest, { kind: 'lab' }> =>
    ({ ...rest, from: { item: rare }, effort: { ...effort, fractureOrb: false }, ...(whittled ? {} : { excluded: ['OmenofWhittling'] }) });
  const own = (whittled: boolean) => runSolve(cheap, ask(whittled)).markov;
  const white = (whittled: boolean) => runSolve(cheap, { ...ask(whittled), from: { baseId: 'Rings', level: 82 } }).markov;
  const keyOf = (m: ReturnType<typeof own>): string => m.nodes.find((n) => n.isStart)!.key;

  it('is found there as that plan spells it, whichever of the two weighs the omen', () => {
    const read = { yes: own(true), no: own(false) };
    const fresh = { yes: white(true).routes!, no: white(false).routes! };
    expect(read.yes.routes!.whittleLines).toBeDefined();
    expect(fresh.yes.whittleLines).toBeDefined();
    expect(fresh.no.whittleLines).toBeUndefined();
    expect(keyOf(read.yes)).not.toBe(keyOf(read.no));
    for (const mine of ['yes', 'no'] as const) {
      for (const theirs of ['yes', 'no'] as const) {
        const key = heldKeyIn(cheap, ask(theirs === 'yes'), rare, fresh[theirs], read[mine].routes, keyOf(read[mine]));
        expect(key, `own ${mine}, new base ${theirs}`).toBe(keyOf(read[theirs]));
        expect(fresh[theirs].keys).toContain(key);
      }
    }
  }, 300_000);
});
