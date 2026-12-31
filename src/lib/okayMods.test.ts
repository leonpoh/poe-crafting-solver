// The mods left okay in "Anything except mods I don't want", counted instead of kept track of one by one (okayMods.ts):
// the pool they are averaged into, how close the cost is to the exact one, and that everything that reads the plan again
// (the browser's check, what it lands as, the drawn route) reads it right.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { familiesOf, modTierWeight } from '../../packages/engine/src/pool.ts';
import { listable } from '../simple/buyInstead.ts';
import { DESECRATIONS, FRACTURE_KEYS } from '../simple/orbOptions.ts';
import { WHITTLING_OMEN } from '../../packages/optimizer/src/cost.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { onRealItems } from '../test/okayPlay.ts';
import { checkAnswer } from './checkAnswer.ts';
import { rulesOf } from './solveRules.ts';
import { checkItemMarkov, routeFor, type Engine } from './engine.ts';
import { buildItemState } from './engineMap.ts';
import type { ItemModInput, TargetInput } from './engineTypes.ts';
import { playFinishes, playStep } from './finishes.ts';
import { averaged, okayShare, okaySide } from './okayMods.ts';
import { runSolve, type SolveRequest } from './solve.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const eng: Engine = { data, prices: loadFrozenPrices() };
const BASE = 'Boots_dex_int';
const LEVEL = 82;
const excluded = [...FRACTURE_KEYS, WHITTLING_OMEN];
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 1e7, solver: 'policy' as const, stepRoutes: false, fractureOrb: true };

type Side = 'prefix' | 'suffix';
/** One side's mods, one a family, each okay at `tier` or better. */
function okay(base: string, side: Side, need: number, slot: number, o: { n?: number; tier?: number; carved?: boolean; not?: string } = {}): TargetInput[] {
  const { normal, desecrated } = data.bases.get(base)!.pools;
  const k = side === 'prefix' ? 'prefixes' : 'suffixes';
  const seen = new Set(o.not ? familiesOf(data.mods.get(o.not)!) : []);
  return [...normal[k], ...(o.carved ? desecrated[k] : [])].filter((id) => {
    const f = familiesOf(data.mods.get(id)!);
    if (f.some((x) => seen.has(x))) return false;
    for (const x of f) seen.add(x);
    return true;
  }).slice(0, o.n ?? 99).map((id) => ({ modId: id, tierDisplay: Math.min(o.tier ?? 4, data.mods.get(id)!.tiers.length), slot, need, okay: true as const }));
}
const plain = (t: readonly TargetInput[]): TargetInput[] => t.map(({ okay: _o, ...x }) => x);
const held = (t: readonly TargetInput[], n: number): ItemModInput[] => t.slice(0, n).map(({ modId, tierDisplay }) => ({ modId, tierDisplay }));

const speed: TargetInput = { modId: `${BASE}/MovementVelocity`, tierDisplay: 2 };
const suffixes = okay(BASE, 'suffix', 3, 2, { n: 6 });
/** Step 1: three okay suffixes from a white base. Step 2: movement speed and two okay prefixes beside them. */
const step1: SolveRequest = { kind: 'lab', from: { baseId: BASE, level: LEVEL }, targets: suffixes, spare: { prefixes: 3, suffixes: 0 }, baseCost: 1, excluded: [...excluded, ...DESECRATIONS], effort };
const step2 = {
  kind: 'item', item: { baseId: BASE, level: LEVEL, rarity: 'rare', prefixes: [], suffixes: held(suffixes, 3) },
  targets: [speed, ...okay(BASE, 'prefix', 2, 1, { n: 3, not: speed.modId }), ...suffixes], spare: { prefixes: 0, suffixes: 0 }, excluded, effort,
} satisfies SolveRequest;

describe('the okay mods as stand-ins', () => {
  it('leaves a request that names none as it is', () => {
    const req = { ...step2, targets: plain(step2.targets) };
    const a = averaged(eng, req);
    expect(a.req).toBe(req);
    expect(a.eng).toBe(eng);
  });

  it('says how often a rolled mod is an okay one, by the real weights at the item\'s level', () => {
    const weight = (id: string, best = Infinity) => data.mods.get(id)!.tiers.reduce((a, t, i, l) => a + (t.ilvl <= LEVEL && l.length - i <= best ? t.weight : 0), 0);
    const all = data.bases.get(BASE)!.pools.normal.suffixes.reduce((a, id) => a + weight(id), 0);
    const okays = suffixes.reduce((a, t) => a + weight(t.modId, t.tierDisplay), 0);
    expect(okays / all).toBeGreaterThan(0.05);
    expect(okayShare(eng, step1, 'suffix')).toBeCloseTo(okays / all, 9);
    expect(okayShare(eng, step1, 'prefix')).toBe(0);
    expect(okayShare(eng, { ...step2, targets: plain(step2.targets) }, 'suffix')).toBe(0);
  });

  it('keeps the pool’s whole weight for every orb’s Minimum Modifier Level, and each okay roll’s share of it', () => {
    const a = averaged(eng, step2);
    const weigh = (e: Engine, floor: number, from: (id: string) => number): number => {
      const { prefixes, suffixes: s } = e.data.bases.get(BASE)!.pools.normal;
      return [...prefixes, ...s].reduce((x, id) => x + modTierWeight(e.data.mods.get(id)!, floor, LEVEL, from(id)), 0);
    };
    const asked = new Map(step2.targets.filter((t) => t.okay).map((t) => [t.modId, data.mods.get(t.modId)!.tiers.length - t.tierDisplay]));
    // A mod's best tier rolls whatever the orb's level, so each okay mod's does, and a low roll is never the best.
    for (const floor of [0, 35, 44, 50, 70]) {
      expect(weigh(a.eng, floor, () => 0)).toBeCloseTo(weigh(eng, floor, () => 0), 6);
      expect(weigh(a.eng, floor, (id) => (okaySide(id) ? 0 : Infinity))).toBeCloseTo(weigh(eng, floor, (id) => asked.get(id) ?? Infinity), 6);
    }
  });

  it('never asks for more mods than the solver can keep track of, on any base, with everything okay', () => {
    for (const [base, b] of data.bases) {
      if (!b.pools.normal.prefixes.length || !b.pools.normal.suffixes.length) continue;
      const targets = [...okay(base, 'prefix', 3, 1, { carved: true }), ...okay(base, 'suffix', 3, 2, { carved: true })];
      const a = averaged(eng, { kind: 'lab', from: { baseId: base, level: LEVEL }, targets, baseCost: 1, excluded, effort });
      expect(a.req.targets.length, base).toBeLessThanOrEqual(18);
      for (const side of ['prefix', 'suffix'] as const) expect(a.req.targets.filter((t) => okaySide(t.modId) === side).length, `${base} ${side}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('reads the held okay mods as stand-ins, and one below its okay tier as an unwanted mod', () => {
    const { item } = step2;
    const low = { ...item.suffixes[0]!, tierDisplay: data.mods.get(item.suffixes[0]!.modId)!.tiers.length };
    const a = averaged(eng, { ...step2, item: { ...item, suffixes: [low, item.suffixes[1]!, item.suffixes[2]!] } });
    const got = (a.req as { item: { suffixes: readonly ItemModInput[] } }).item.suffixes.map((m) => m.modId);
    expect(okaySide(got[0]!)).toBeUndefined();
    expect(a.req.targets.map((t) => t.modId)).not.toContain(got[0]);
    expect(got.slice(1).map(okaySide)).toEqual(['suffix', 'suffix']);
    expect(new Set(got).size).toBe(3);
  });
});

describe('a plan solved on them', () => {
  const s1 = runSolve(eng, step1);
  const s2 = runSolve(eng, step2);

  it('costs about what the exact solve says', () => {
    const exact = runSolve(eng, { ...step1, targets: plain(step1.targets) }).markov;
    expect(exact.bound).toBe('exact');
    expect(s1.markov.expectedCost / exact.expectedCost).toBeGreaterThan(0.9);
    expect(s1.markov.expectedCost / exact.expectedCost).toBeLessThan(1.15);
  }, 120_000);

  it('costs what playing it on real items in the game emulator costs, within 15%', () => {
    for (const [req, s] of [[step1, s1], [step2, s2]] as const) {
      const a = averaged(eng, req);
      const start = buildItemState(data, req.kind === 'item' ? req.item : { baseId: BASE, level: LEVEL, rarity: 'normal', prefixes: [], suffixes: [] });
      const { emulator } = onRealItems(data, a, start);
      const at = a.req.kind === 'item' ? a.req.item : { baseId: BASE, level: LEVEL, rarity: 'normal' as const, prefixes: [], suffixes: [] };
      const r = checkItemMarkov(a.eng, at, a.req.targets, {
        ...rulesOf(a.eng, a.req), ...(req.kind === 'lab' ? { restartCost: 1 } : {}), checkRoute: s.markov.routes!, playRoute: { runs: 4000, seed: 3, emulator },
      });
      if (!r.ok) throw new Error(r.reason);
      expect(r.expectedCost / s.markov.expectedCost).toBeGreaterThan(0.85);
      expect(r.expectedCost / s.markov.expectedCost).toBeLessThan(1.15);
    }
  }, 120_000);

  it('passes the browser’s check, and names an okay mod as one', () => {
    for (const [req, s] of [[step1, s1], [step2, s2]] as const) {
      const c = checkAnswer(eng, req, s);
      expect(c.ok ? '' : c.reason).toBe('');
      const t = s.markov.routes!;
      const route = routeFor(eng, s.markov, t.keys[t.restartIdx]!)!;
      const names = new Set(route.nodes.flatMap((n) => n.present.map((p) => p.text)));
      expect(names).toContain('Any okay suffix');
      expect([...names].some((x) => x.includes('Okay_'))).toBe(false);
      // Any mod, so no tier to print and nothing one trade search could find.
      const any = route.nodes.filter((n) => n.present.some((p) => p.okay));
      expect(any.flatMap((n) => n.present.filter((p) => p.okay && p.tier !== undefined))).toEqual([]);
      expect(any.filter(listable)).toEqual([]);
    }
  }, 120_000);

  it('lands as real okay mods, each at its okay tier or better and no two of a family', () => {
    const got = playFinishes(eng, playStep(step1, s1.markov)!, 600)!;
    const asked = new Map(step1.targets.map((t) => [t.modId, t.tierDisplay]));
    for (const craft of got) {
      expect(craft).toHaveLength(3);
      for (const l of craft) expect(l.tier).toBeLessThanOrEqual(asked.get(l.modId) ?? 0);
      expect(new Set(craft.flatMap((l) => familiesOf(data.mods.get(l.modId)!))).size).toBe(3);
    }
    expect(new Set(got.flat().map((l) => l.modId)).size).toBe(6);
  }, 120_000);
});
