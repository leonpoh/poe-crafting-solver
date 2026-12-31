import { describe, it, expect } from 'vitest';
import { stepProbability, whiteItem, type PlanStep } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import { desecrationOmenForMod } from '../../../engine/src/probability.ts';
import type { ItemState, PatchData, PlacedMod } from '../../../engine/src/types.ts';
import { loadPrices } from '../loadPrices.ts';
import type { McAction } from '../markovActions.ts';
import type { EmulatorEnv } from '../markovReplay.ts';
import { optimizePareto, type ParetoPlan, type TierTarget } from '../optimize.ts';
import { optimizeFromItem } from '../fromItem.ts';
import { GameEmulator } from './gameEmulator.ts';

// "ROLL FILLER, ANNUL IT OFF, THEN DESECRATE", PLAYED IN THE GAME EMULATOR.
//
// A Desecration needs a Rare. A target with too few rollable mods to spend the Transmutation, Augmentation
// and Regal on reaches one by rolling anything and annulling it off (`rareByFiller`, optimize.ts; the
// Magic opener in fromItem.ts). The step routes price those moves with `stepProbability`; here each route
// the planners hand out is played thousands of times by the emulator (gameEmulator.ts, which shares no
// rule with the engine), and every step's share of successes, and the whole route's, must sit on the
// route's own odds. A move the emulator refuses fails the test outright: a step a player cannot make.

const data: PatchData = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const emu = new GameEmulator(data);
const LEVEL = 82;
const RUNS = 6000;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const all = (i: ItemState): readonly PlacedMod[] => [...i.prefixes, ...i.suffixes];
const gained = (a: ItemState, b: ItemState): PlacedMod[] => all(b).filter((p) => !all(a).some((q) => q.modId === p.modId));
const sideOf = (i: ItemState, id: string): 'prefix' | 'suffix' => (i.prefixes.some((p) => p.modId === id) ? 'prefix' : 'suffix');
const omenSide = (o: string | undefined): 'prefix' | 'suffix' | undefined => (o === 'sinistral' ? 'prefix' : o === 'dextral' ? 'suffix' : undefined);

/** The emulator's move for a route step. */
function actionOf(step: PlanStep): McAction {
  switch (step.currency) {
    case 'throwaway':
      return step.orb === 'exalt'
        ? { currency: 'exalt', strength: step.tier ?? 'base', ...(step.constrainTo ? { side: step.constrainTo } : {}) }
        : { currency: step.orb, strength: step.tier ?? 'base' };
    case 'transmute': case 'augment': case 'regal': return { currency: step.currency, strength: step.tier ?? 'base' };
    case 'exalt': return { currency: 'exalt', strength: step.tier ?? 'base', ...(step.constrainTo ? { side: step.constrainTo } : {}) };
    case 'annul': {
      const side = omenSide(step.omen);
      return { currency: 'annul', ...(side ? { side } : {}), ...(step.omen === 'light' ? { light: true as const } : {}) };
    }
    case 'desecrate':
      return { currency: 'desecrate', ...(step.boss ? { boss: step.boss } : {}), ...(step.constrainTo ? { side: step.constrainTo } : {}), ...(step.altered ? { altered: true as const } : {}) };
    default: throw new Error(`not played here: ${step.currency}`);
  }
}

interface Played { readonly reached: number[]; readonly hit: number[]; readonly refused: string[] }

/** Play `steps` from `start` RUNS times; a run stops at its first miss (the route would start over). */
function play(start: ItemState, steps: readonly PlanStep[], seed: number): Played {
  const r = rng(seed);
  const reached = steps.map(() => 0);
  const hit = steps.map(() => 0);
  const refused: string[] = [];
  for (let run = 0; run < RUNS; run++) {
    let item = start;
    const filler = new Set<string>();
    for (let k = 0; k < steps.length; k++) {
      const step = steps[k]!;
      reached[k]!++;
      const want = step.currency === 'desecrate' ? step.add : undefined;
      const env: EmulatorEnv = { rng: r, start, worth: (i) => (want !== undefined && all(i).some((p) => p.modId === want) ? 0 : 1) };
      const out = emu.play(actionOf(step), item, env);
      if ('illegal' in out) { refused.push(`${JSON.stringify(step)}: ${out.illegal}`); break; }
      const next = out.item;
      const added = gained(item, next);
      const lost = gained(next, item);
      let ok: boolean;
      switch (step.currency) {
        case 'throwaway':
          ok = added.length === 1 && (step.throwaway.side === 'any' || sideOf(next, added[0]!.modId) === step.throwaway.side);
          for (const p of added) filler.add(p.modId);
          break;
        case 'annul':
          ok = lost.length === 1 && filler.has(lost[0]!.modId);
          break;
        case 'desecrate':
          ok = added.some((p) => p.modId === step.add);
          break;
        case 'transmute': case 'augment': case 'regal': case 'exalt': {
          const p = added[0];
          const tiers = data.mods.get(step.add)!.tiers;
          ok = p !== undefined && p.modId === step.add && tiers.findIndex((t) => t.name === p.tierName) >= (step.minTierIndex ?? 0);
          break;
        }
        default: ok = false;
      }
      if (!ok) break;
      hit[k]!++;
      item = next;
    }
  }
  return { reached, hit, refused };
}

/** |observed − p| within five standard errors of the binomial, or exact where p is 0 or 1. */
function agrees(hits: number, n: number, p: number): boolean {
  if (n === 0) return true;
  const se = Math.sqrt((p * (1 - p)) / n);
  return Math.abs(hits / n - p) <= 5 * se + 1e-12;
}

function check(start: ItemState, plans: readonly ParetoPlan[], seed: number): string[] {
  const out: string[] = [];
  plans.forEach((plan, i) => {
    const got = play(start, plan.steps, seed + i);
    if (got.refused.length > 0) out.push(`plan ${i} refused: ${got.refused[0]}`);
    plan.steps.forEach((step, k) => {
      const p = plan.result.steps[k]!.prob;
      if (!agrees(got.hit[k]!, got.reached[k]!, p)) {
        out.push(`plan ${i} step ${k} ${JSON.stringify(step)}: route ${p.toFixed(4)}, emulator ${got.hit[k]}/${got.reached[k]}`);
      }
    });
    const whole = got.hit.at(-1)!;
    if (!agrees(whole, RUNS, plan.probability)) out.push(`plan ${i}: route ${plan.probability.toFixed(4)}, emulator ${whole}/${RUNS}`);
  });
  return out;
}

/** A desecrated target a Desecration can aim at on `baseId` (its boss omen where the base takes one), and a rollable mod. */
function targetsOn(baseId: string): { des: string; normal: string } {
  const base = data.bases.get(baseId)!;
  const des = [...base.pools.desecrated.prefixes, ...base.pools.desecrated.suffixes]
    .find((id) => desecrationOmenForMod(data.mods.get(id)!) !== undefined && data.mods.get(id)!.tiers.some((t) => t.ilvl <= LEVEL))!;
  return { des, normal: base.pools.normal.prefixes[0]! };
}

const usesFiller = (plan: ParetoPlan): boolean => plan.steps.some((s) => s.currency === 'throwaway');

describe('the filler route in the game emulator', () => {
  // A weapon and a ring (the boss omens work there) and boots (armour: no boss omen, a weighted bone).
  for (const baseId of ['Wands', 'Rings_5p1s', 'Boots_str_int']) {
    const { des, normal } = targetsOn(baseId);
    const base = data.bases.get(baseId)!;

    it(`${baseId}: a lone desecrated target from white plays at its route's odds`, () => {
      const r = optimizePareto(data, prices, base, [{ modId: des }], { level: LEVEL });
      expect(r.frontier.length).toBeGreaterThan(0);
      expect(r.frontier.every(usesFiller)).toBe(true);
      expect(check(whiteItem(base, LEVEL), r.frontier, 1)).toEqual([]);
    }, 120_000);

    it(`${baseId}: one rollable mod and a desecrated one from white play at their routes' odds`, () => {
      const targets: TierTarget[] = [{ modId: normal }, { modId: des }];
      const r = optimizePareto(data, prices, base, targets, { level: LEVEL });
      expect(r.frontier.some(usesFiller)).toBe(true);
      expect(check(whiteItem(base, LEVEL), r.frontier, 100)).toEqual([]);
    }, 120_000);

    it(`${baseId}: a Magic item holding its one wanted mod reaches the Desecration by a Regal on filler`, () => {
      const t = data.mods.get(normal)!.tiers[0]!;
      const magic: ItemState = { ...whiteItem(base, LEVEL), rarity: 'magic', prefixes: [{ modId: normal, tierName: t.name }] };
      const r = optimizeFromItem(data, prices, magic, [{ modId: normal }, { modId: des }]);
      expect(r.frontier.length).toBeGreaterThan(0);
      expect(r.frontier.every(usesFiller)).toBe(true);
      expect(check(magic, r.frontier, 200)).toEqual([]);
    }, 120_000);
  }

  it('the filler steps are scored 0 where the game would make them depend on an unknown mod', () => {
    const base = data.bases.get('Wands')!;
    const white = whiteItem(base, LEVEL);
    const a = { id: 'f:a', side: 'any' as const };
    const b = { id: 'f:b', side: 'any' as const };
    const one: ItemState = { ...white, rarity: 'magic', prefixes: [{ modId: a.id, tierName: '', throwaway: true, sideUnknown: true }] };
    // A side omen needs the side the filler sits on, and an 'any' filler has none.
    expect(stepProbability(data, one, { currency: 'annul', remove: a.id, omen: 'sinistral' })).toBe(0);
    // A named mod rolled beside unknown filler would be priced against families nobody knows.
    expect(stepProbability(data, one, { currency: 'regal', add: base.pools.normal.suffixes[0]! })).toBe(0);
    // Filler onto filler, and a plain Annulment of it, are certain.
    expect(stepProbability(data, one, { currency: 'throwaway', orb: 'regal', throwaway: b })).toBe(1);
    expect(stepProbability(data, one, { currency: 'annul', remove: a.id })).toBe(1);
    // …at base strength only: a strength floor could empty a pool nobody can see.
    expect(stepProbability(data, one, { currency: 'throwaway', orb: 'regal', throwaway: b, tier: 'greater' })).toBe(0);
  });
});
