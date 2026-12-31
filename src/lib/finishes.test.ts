import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from './solve.ts';
import { finishesOf, joinSteps, playFinishes, playStep, type Landed } from './finishes.ts';
import { forChecking } from '../simple/serverCache.ts';
import { unpack, pack } from './pack.ts';

// WHAT A CRAFT LANDS AS (finishes.ts): a solved plan played out without solving, each finished item read for the tier
// its wanted mods landed at, and how many crafts landed each kind of item. Code the browser runs: on the shipped patch.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 };
const lab: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix, suffix], effort, spare: { prefixes: 2, suffixes: 2 } };
const held: SolveRequest = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, suffix], effort };
const crafts = (of: [number, number, number][]): Landed[][] => of.flatMap(([a, b, n]) => Array.from({ length: n }, () => [{ modId: prefix.modId, tier: a }, { modId: suffix.modId, tier: b }]));

describe('playing a solved plan out', () => {
  it('finishes every craft with each wanted mod at its tier or better, most of them better', { timeout: 300_000 }, () => {
    const played = playFinishes(eng, playStep(lab, runSolve(eng, lab).markov)!)!;
    expect(played.length).toBeGreaterThanOrEqual(1000);
    for (const c of played) {
      expect(c.map((l) => l.modId).sort()).toEqual([suffix.modId, prefix.modId].sort());
      for (const l of c) expect(l.tier).toBeLessThanOrEqual(l.modId === prefix.modId ? 8 : 5);
    }
    const f = finishesOf(eng.data, 82, [prefix, suffix], joinSteps([played], [prefix, suffix]))!;
    expect(f.better).toBeGreaterThan(0.5);
    for (const o of f.odds) expect(o.tiers.reduce((a, t) => a + t.share, 0)).toBeCloseTo(1, 9);
    expect(f.odds.every((o) => o.tiers.length > 1)).toBe(true);
  });

  it('plays a plan kept on the server the same way: cut to its route and packed', { timeout: 300_000 }, () => {
    const r = runSolve(eng, lab);
    const kept = unpack(pack(forChecking(r))) as typeof r;
    expect(playFinishes(eng, playStep(lab, kept.markov)!, 400)).toEqual(playFinishes(eng, playStep(lab, r.markov)!, 400));
  });

  it('marks the mod a held item keeps, so an earlier step\'s roll can be put back in its place', { timeout: 300_000 }, () => {
    const played = playFinishes(eng, playStep(held, runSolve(eng, held).markov)!)!;
    const kept = played.filter((c) => c.find((l) => l.modId === prefix.modId)!.kept).length / played.length;
    expect(kept).toBeGreaterThan(0.2);
    expect(played.every((c) => !c.find((l) => l.modId === suffix.modId)!.kept)).toBe(true);
    for (const c of played) for (const l of c) if (l.kept) expect(l.tier).toBe(8);
  });

  // A plan that ends on any resistance a Flux turns was played as if only the wanted one would do (2026-12-29): the Life it
  // began with was rolled away again and again before a Chaos Resistance landed, so far fewer items kept it.
  it('plays a plan that a Flux may finish as solved, the turned resistance at the tier the Flux makes of it', { timeout: 300_000 }, () => {
    const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 }, chaos = { modId: 'Rings/ChaosResistance', tierDisplay: 4 };
    const req: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] }, targets: [life, chaos], spare: { prefixes: 2, suffixes: 2 }, effort };
    const cheap = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, 'flux:chaos': 0.1 } } };
    const m = runSolve(cheap, req).markov;
    expect(m.flux?.key).toBe('flux:chaos');
    const played = playFinishes(cheap, playStep(req, m)!)!;
    for (const c of played) {
      expect(c.map((l) => l.modId).sort()).toEqual([chaos.modId, life.modId]);
      for (const l of c) if (l.modId === chaos.modId) expect(l.tier).toBeLessThanOrEqual(4);
    }
    expect(played.filter((c) => c.some((l) => l.kept)).length / played.length).toBeGreaterThan(0.8);
  });

  it('has nothing to say on a plan that is only a floor', () => {
    expect(playStep(lab, { feasible: true, bound: 'lower', routes: {} } as never)).toBeNull();
    expect(playStep(lab, { feasible: true, bound: 'exact' } as never)).toBeNull();
  });
});

describe('putting the steps together', () => {
  const T = [{ modId: 'a', tierDisplay: 3 }, { modId: 'fire', tierDisplay: 3, slot: 1 }, { modId: 'cold', tierDisplay: 3, slot: 1 }];
  it('keeps an earlier step\'s roll where the later one kept its stand-in, and the new roll where it did not', () => {
    const one = [[{ modId: 'a', tier: 1 }], [{ modId: 'a', tier: 1 }]];
    const two: Landed[][] = [[{ modId: 'a', tier: 3, kept: true }, { modId: 'fire', tier: 2 }], [{ modId: 'a', tier: 2 }, { modId: 'fire', tier: 2 }]];
    expect(joinSteps([one, two], T)).toEqual([[{ modId: 'a', tier: 1 }, { modId: 'fire', tier: 2 }], [{ modId: 'a', tier: 2 }, { modId: 'fire', tier: 2 }]]);
  });
  it('puts back whichever mod of a group landed', () => {
    expect(joinSteps([[[{ modId: 'cold', tier: 1 }]], [[{ modId: 'fire', tier: 3, kept: true }, { modId: 'a', tier: 3 }]]], T))
      .toEqual([[{ modId: 'cold', tier: 1 }, { modId: 'a', tier: 3 }]]);
  });
});

describe('the typical item', () => {
  it('sorts the crafts from worst to best and takes one item from the middle third', () => {
    const f = finishesOf(eng.data, 82, [prefix, suffix], crafts([[8, 5, 100], [6, 3, 100], [1, 1, 100]]))!;
    expect(f.typical.map((l) => l.tier)).toEqual([6, 3]);
    expect(f.landed.map((k) => [k.finish.map((l) => l.tier), k.n])).toEqual([[[8, 5], 100], [[6, 3], 100], [[1, 1], 100]]);
    expect(f.better).toBeCloseTo(2 / 3, 9);
    // The order the crafts were played in changes nothing.
    const back = finishesOf(eng.data, 82, [prefix, suffix], crafts([[1, 1, 100], [6, 3, 100], [8, 5, 100]]))!;
    expect(back.typical).toEqual(f.typical);
  });
  // A staff's Attack Speed came from an essence at tier 2 nearly always; the 1 in 100 at tier 1 stood for a third.
  it('never lets a rare finish stand for the middle third, even where it sits nearest the average', () => {
    const asked = [{ modId: 'Quarterstaves/LocalPhysicalDamagePercent', tierDisplay: 3 }, { modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: 3 }];
    const craft = (phys: number, speed: number): Landed[] => [{ modId: asked[0]!.modId, tier: phys }, { modId: asked[1]!.modId, tier: speed }];
    // The middle third is half (3, 2) and half (1, 2), its average between them: right where the two (2, 2) sit.
    const crafts = [...Array<Landed[]>(499).fill(craft(3, 2)), ...Array<Landed[]>(2).fill(craft(2, 2)), ...Array<Landed[]>(499).fill(craft(1, 2))];
    expect(finishesOf(eng.data, 82, asked, crafts)!.typical.map((l) => l.tier)).not.toEqual([2, 2]);
  });

  it('gives a mod asked at the top tier its row too', () => {
    const top = { modId: suffix.modId, tierDisplay: 1 };
    const f = finishesOf(eng.data, 82, [prefix, top], crafts([[8, 1, 300]]))!;
    expect(f.odds.find((o) => o.modId === top.modId)).toEqual({ modId: top.modId, share: 1, tiers: [{ tier: 1, share: 1 }] });
  });

  it('says nothing on too few crafts, or where a finished item can\'t be read', () => {
    expect(finishesOf(eng.data, 82, [prefix, suffix], crafts([[8, 5, 20]]))).toBeNull();
    expect(finishesOf(eng.data, 82, [prefix, suffix], [...crafts([[8, 5, 300]]), [{ modId: prefix.modId, tier: 8 }]])).toBeNull();
  });
});
