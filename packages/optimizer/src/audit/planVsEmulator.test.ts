import { describe, it, expect } from 'vitest';
import { planStates, stepProbability, whiteItem, type PlanStep } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import type { AffixType, ItemState, PlacedMod } from '../../../engine/src/types.ts';
import type { McAction } from '../markovActions.ts';
import type { EmulatorEnv } from '../markovReplay.ts';
import { GameEmulator } from './gameEmulator.ts';

// THE STEP ROUTES, AUDITED AGAINST THE GAME EMULATOR.
//
// solveAudit.test.ts referees the MDP. The step routes (the "I have an item" routes, a step card's odds)
// score each move with `stepProbability` and walk the item with `planStates` (plan.ts), which nothing
// played against the emulator. Two bugs lived there unseen because a dropped route leaves no trace on
// screen: an Exalt after a Desecration forgot the item held a desecrated mod, so an Omen of Light annul
// scored 0 (a legal route thrown away); and a bone was scored on an item already holding a desecrated mod
// (an illegal route offered).
//
// So: random crafts are played move by move with the emulator, and the route layer walks beside them.
//  - LEGAL: every move the emulator makes, named as the route step that lands that outcome, scores > 0
//    on the route's own item, and the route's walk lands the same mods and rarity.
//  - REFUSED: every move the emulator refuses scores 0 for EVERY outcome it could have named.

const data = loadShippedPatch('data/patches/0.5.0');
const emu = new GameEmulator(data);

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
const ids = (i: ItemState): string[] => all(i).map((p) => p.modId).sort();
/** Mods in `b` not in `a` (by id; an item never holds one id twice). */
const added = (a: ItemState, b: ItemState): PlacedMod[] => all(b).filter((p) => !all(a).some((q) => q.modId === p.modId));

/** The landed tier as "this tier or better", so the route walks the same tier the emulator rolled. */
function tierIndex(id: string, tierName: string): number {
  const i = data.mods.get(id)!.tiers.findIndex((t) => t.name === tierName);
  return i < 0 ? 0 : i;
}

/** The moves played: every base-strength orb, the side omens, Light, Whittling, a plain bone and an Altered Collarbone. */
type Move =
  | { readonly kind: 'transmute' | 'augment' | 'regal' }
  | { readonly kind: 'exalt'; readonly side?: AffixType }
  | { readonly kind: 'annul'; readonly side?: AffixType; readonly light?: true }
  | { readonly kind: 'chaos'; readonly side?: AffixType; readonly whittle?: true }
  | { readonly kind: 'desecrate'; readonly altered?: true };

const MOVES: readonly Move[] = [
  { kind: 'transmute' }, { kind: 'augment' }, { kind: 'regal' },
  { kind: 'exalt' }, { kind: 'exalt' }, { kind: 'exalt', side: 'prefix' }, { kind: 'exalt', side: 'suffix' },
  { kind: 'annul' }, { kind: 'annul', side: 'prefix' }, { kind: 'annul', side: 'suffix' }, { kind: 'annul', light: true },
  { kind: 'chaos' }, { kind: 'chaos', side: 'suffix' }, { kind: 'chaos', whittle: true },
  { kind: 'desecrate' }, { kind: 'desecrate' }, { kind: 'desecrate', altered: true },
];

function toAction(m: Move): McAction {
  switch (m.kind) {
    case 'transmute': case 'augment': case 'regal': return { currency: m.kind, strength: 'base' };
    case 'exalt': return { currency: 'exalt', strength: 'base', ...(m.side ? { side: m.side } : {}) };
    case 'annul': return { currency: 'annul', ...(m.side ? { side: m.side } : {}), ...(m.light ? { light: true as const } : {}) };
    case 'chaos': return { currency: 'chaos', ...(m.side ? { side: m.side } : {}), ...(m.whittle ? { whittle: true as const } : {}) };
    case 'desecrate': return { currency: 'desecrate', ...(m.altered ? { altered: true as const } : {}) };
  }
}

/** The route step that names the outcome `from` → `to` (one add, one removal, or both). */
function stepFor(m: Move, from: ItemState, to: ItemState): PlanStep {
  const gained = added(from, to)[0];
  const lost = added(to, from)[0];
  const add = gained ? { add: gained.modId, minTierIndex: tierIndex(gained.modId, gained.tierName) } : undefined;
  switch (m.kind) {
    case 'transmute': case 'augment': case 'regal': return { currency: m.kind, ...add! };
    case 'exalt': return { currency: 'exalt', ...add!, ...(m.side ? { constrainTo: m.side } : {}) };
    case 'annul': return { currency: 'annul', remove: lost!.modId, ...(m.light ? { omen: 'light' as const } : m.side ? { omen: m.side === 'prefix' ? 'sinistral' as const : 'dextral' as const } : {}) };
    case 'chaos': return {
      currency: 'chaos', remove: lost!.modId, ...add!,
      ...(m.whittle ? { omen: 'whittling' as const } : m.side ? { omen: m.side === 'prefix' ? 'sinistral' as const : 'dextral' as const } : {}),
    };
    case 'desecrate': return { currency: 'desecrate', add: gained!.modId, ...(m.altered ? { altered: true } : {}) };
  }
}

/** Every route step a refused move could have named on `item`: each mod it might add or remove. */
function everyStep(m: Move, item: ItemState): PlanStep[] {
  const pool = item.base.pools;
  const normal = [...pool.normal.prefixes, ...pool.normal.suffixes];
  const held = all(item).map((p) => p.modId);
  switch (m.kind) {
    case 'transmute': case 'augment': case 'regal': return normal.map((add) => ({ currency: m.kind, add }));
    case 'exalt': return normal.map((add) => ({ currency: 'exalt', add, ...(m.side ? { constrainTo: m.side } : {}) }));
    case 'annul': return held.map((remove) => ({ currency: 'annul', remove, ...(m.light ? { omen: 'light' as const } : m.side ? { omen: m.side === 'prefix' ? 'sinistral' as const : 'dextral' as const } : {}) }));
    case 'chaos': return held.flatMap((remove) => normal.map((add): PlanStep => ({
      currency: 'chaos', remove, add,
      ...(m.whittle ? { omen: 'whittling' as const } : m.side ? { omen: m.side === 'prefix' ? 'sinistral' as const : 'dextral' as const } : {}),
    })));
    case 'desecrate': return [...normal, ...pool.desecrated.prefixes, ...pool.desecrated.suffixes, ...(pool.altered?.prefixes ?? []), ...(pool.altered?.suffixes ?? [])]
      .map((add) => ({ currency: 'desecrate', add, ...(m.altered ? { altered: true } : {}) }));
  }
}

/**
 * The route's walk of `step`, with the emulator's tiers laid back on (a bone's step names no tier, so the
 * walk places its best; the tiers matter to Whittling later). Every flag the walk set is kept.
 */
function walk(state: ItemState, step: PlanStep, real: ItemState): ItemState {
  const next = planStates(data, state, [step, { currency: 'annul', remove: '' }])[1]!;
  const tierOf = (p: PlacedMod): PlacedMod => {
    const r = all(real).find((q) => q.modId === p.modId);
    return r ? { ...p, tierName: r.tierName } : p;
  };
  return { ...next, prefixes: next.prefixes.map(tierOf), suffixes: next.suffixes.map(tierOf) };
}

interface Finding { readonly at: string; readonly move: string; readonly what: string }

function play(baseId: string, seed: number, moves: number): Finding[] {
  const base = data.bases.get(baseId)!;
  const r = rng(seed);
  const env: EmulatorEnv = { rng: r, start: whiteItem(base, 82), worth: () => r() };
  let real = whiteItem(base, 82);
  let route = real;
  const found: Finding[] = [];
  const say = (m: Move, what: string): void => {
    found.push({ at: `${baseId} seed ${seed} [${ids(real).join(', ')}] ${real.rarity}`, move: JSON.stringify(m), what });
  };
  for (let k = 0; k < moves; k++) {
    const m = MOVES[Math.floor(r() * MOVES.length)]!;
    const out = emu.play(toAction(m), real, env);
    if ('illegal' in out) {
      const scored = everyStep(m, route).filter((s) => stepProbability(data, route, s) > 0);
      if (scored.length > 0) say(m, `refused (${out.illegal}) but the route scores ${JSON.stringify(scored[0])}`);
      continue;
    }
    const next = out.item;
    if (ids(next).join() === ids(real).join() && next.rarity === real.rarity) continue; // nothing changed
    const step = stepFor(m, real, next);
    const p = stepProbability(data, route, step);
    if (!(p > 0)) say(m, `played, but the route scores ${JSON.stringify(step)} at ${p}`);
    const walked = walk(route, step, next);
    if (ids(walked).join() !== ids(next).join() || walked.rarity !== next.rarity) {
      say(m, `the route walks to [${ids(walked).join(', ')}] ${walked.rarity}, the game to [${ids(next).join(', ')}] ${next.rarity}`);
    }
    real = next;
    route = walked;
    // Now and then start over on a fresh white item, as a player would, so early moves keep being played.
    if (r() < 0.05) { real = whiteItem(base, 82); route = real; }
  }
  return found;
}

describe('step routes vs the game emulator', () => {
  // Every base the data ships (about 4 s in all): Traps and the Tablets were left out, and a Desecration scored
  // above 0 on both, where no bone desecrates them (2026-12-17).
  for (const baseId of data.bases.keys()) {
    it(`${baseId}: every move the game plays scores > 0, every move it refuses scores 0`, () => {
      const found = Array.from({ length: 20 }, (_, i) => i + 1).flatMap((seed) => play(baseId, seed, 200));
      // One example of each kind of disagreement, so a failure reads as a list of distinct bugs.
      const byKind = new Map<string, Finding>();
      for (const f of found) {
        const kind = `${f.move} ${f.what.replace(/\{.*\}/, '{…}').replace(/\[.*\]/g, '[…]')}`;
        if (!byKind.has(kind)) byKind.set(kind, f);
      }
      expect([...byKind.values()]).toEqual([]);
    }, 120_000);
  }
});
