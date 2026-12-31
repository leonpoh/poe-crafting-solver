// FRACTURE FIRST IN A SAVED PLAN (sharePlan.ts).
//
// A fracture-first plan's step 0 is not a solve of its own: it is priced from the roll of the one mod from a white
// base and the orbs' prices (fractureFirst.ts `stepZeroCost`), and its steps 1 and 2 are asked with that price in
// them (step 1 starts over at it). Until 2026-11-24 an opened saved plan never showed the way: the page worked out
// the lock only in a fresh run, so a plan whose cheapest way was fracture first opened on a dearer one. Now the
// page saves step 0 as it priced it (`zero`, on step 0's stage) and reads the way back from the plan:
//  - step 1 is the Lab step from a Rare holding the one mod, fractured, and nothing else, able to start over at
//    step 0's price (`rebuyable`, `baseCost`);
//  - step 0 is the stage just before it, the roll of that mod alone from a white base.
// A plan saved before `zero` was kept can still show the way at today's prices (the roll answered today and the
// orbs priced, `todayZero`), never at its own: the orbs' prices of its day are not in it.

import type { SideCounts } from '../../packages/engine/src/types.ts';
import { startOverCost } from '../lib/newBase.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import type { ItemModInput } from '../lib/engineTypes.ts';
import { stepZeroCost, stepZeroPrices, type StepZero } from './fractureFirst.ts';
import type { SharedStage } from './sharePlan.ts';

const ORBS = new Set(['augment', 'regal', 'exalt']);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The orbs a try takes on average, as saved: undefined where the plan kept none (before 2026-12-29), null where it is no such count. */
function readFills(x: unknown): Record<string, number> | null | undefined {
  if (x === undefined) return undefined;
  if (!isObject(x)) return null;
  const all = Object.entries(x);
  return all.every((e): e is [string, number] => ORBS.has(e[0]) && num(e[1]) && e[1] >= 0 && e[1] <= 4) ? Object.fromEntries(all) : null;
}

/** Step 0 as a saved plan carries it, checked: anyone can save a plan, so a bad one is no step 0. */
export function readZero(x: unknown): StepZero | null {
  if (!x || typeof x !== 'object') return null;
  const z = x as Record<string, unknown>;
  const fill = (z.fill ?? {}) as Record<string, unknown>;
  if (!num(z.cost) || z.cost < 0 || !num(z.perAttempt) || z.perAttempt < 0 || !num(z.success) || !(z.success > 0 && z.success <= 1)
    || !num(z.annuls) || z.annuls < 0 || !num(z.roll) || z.roll < 0) return null;
  if (!['normal', 'magic', 'rare'].includes(String(fill.rarity)) || !num(fill.mods) || !Array.isArray(fill.orbs)
    || fill.orbs.length > 8 || !fill.orbs.every((o) => typeof o === 'string' && ORBS.has(o))) return null;
  const fills = readFills(z.fills);
  if (fills === null) return null;
  return {
    cost: z.cost, perAttempt: z.perAttempt, success: z.success, annuls: z.annuls, roll: z.roll, ...(fills ? { fills } : {}),
    fill: { rarity: fill.rarity as StepZero['fill']['rarity'], mods: fill.mods, orbs: [...fill.orbs as string[]] },
  };
}

/** A saved plan's fracture-first way, read back: the mod it locks, step 0's roll and answer, and step 0's price. */
export interface SavedFracture {
  readonly lock: Pick<ItemModInput, 'modId' | 'tierDisplay'>;
  /** Step 0's request: the roll of the mod alone, from a white base. */
  readonly roll: SolveRequest;
  /** Step 0's answer as saved: its expected cost is the whole step (fractureFirst.ts), the first base left out. */
  readonly step0: SolveResult;
  /** Step 0's price, first base included: what step 1 starts over at (its `baseCost`). */
  readonly cost: number;
  /** Step 0 as the page priced it, when the plan kept it (saved from 2026-11-24 on). */
  readonly zero: StepZero | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isMod = (v: unknown): v is ItemModInput => isObject(v) && typeof v.modId === 'string';

/**
 * The mods a step's item holds, both sides; none for a step from a white base. Read as untrusted: a saved plan
 * reaches the page from anyone (`readPlan` checks only each step's kind), so a step that holds no item the way the
 * page writes one holds none here, and nothing in it is dereferenced on trust.
 */
const modsOf = (req: SolveRequest): readonly ItemModInput[] => {
  const from: unknown = req.kind === 'lab' ? req.from : undefined;
  const item: unknown = req.kind === 'item' ? req.item : isObject(from) ? from.item : undefined;
  if (!isObject(item) || !Array.isArray(item.prefixes) || !Array.isArray(item.suffixes)) return [];
  const mods = ([] as unknown[]).concat(item.prefixes as unknown[], item.suffixes as unknown[]);
  return mods.every(isMod) ? mods : [];
};

/** A step from a held item, as the page writes one (`from: { item }`). */
const fromItem = (req: SolveRequest): boolean => req.kind === 'lab' && isObject(req.from) && 'item' in req.from;

/** A saved plan's fracture-first way, or null when it has none (or one this page could not have saved). */
export function savedFracture(stages: readonly SharedStage[]): SavedFracture | null {
  const k = stages.findIndex((st) => st.req.kind === 'lab' && st.req.rebuyable === true && fromItem(st.req)
    && modsOf(st.req).length === 1 && modsOf(st.req)[0]!.fractured === true);
  if (k < 1) return null;
  const s1 = stages[k]!.req;
  const s0 = stages[k - 1]!;
  const lock = modsOf(s1)[0]!;
  const roll = s0.req;
  if (roll.kind !== 'lab' || !isObject(roll.from) || fromItem(roll) || !Array.isArray(roll.targets) || roll.targets.length !== 1) return null;
  const want: unknown = roll.targets[0];
  if (!isObject(want) || want.modId !== lock.modId || want.tierDisplay !== lock.tierDisplay) return null;
  const cost = s1.kind === 'lab' ? s1.baseCost : undefined;
  if (!num(cost) || cost < 0) return null;
  const zero = readZero((s0 as { zero?: unknown }).zero);
  return { lock: { modId: lock.modId, tierDisplay: lock.tierDisplay }, roll, step0: s0.result, cost, zero: zero && zero.cost === cost ? zero : null };
}

/**
 * Step 0 at today's prices: the roll as answered today (`rolled`), its first base the roll's own (`baseCost` and its runes, the
 * same the server's card uses, tools/recipes/fillCore.mjs), and the orbs at the sheet's prices. Null when the
 * roll is no exact answer or an orb has no price: the plan is then not one today's prices can show.
 */
export function todayZero(roll: SolveRequest, rolled: SolveResult, sheet: Readonly<Record<string, number | undefined>>, onMagic?: SideCounts): StepZero | null {
  const p = stepZeroPrices(sheet);
  if (!p || roll.kind !== 'lab') return null;
  return stepZeroCost(rolled.markov, startOverCost(roll, sheet), p, onMagic);
}

/** Step 0's pricing alone, as a plan saves it: what the page draws it with besides its mod's text. */
export function stepZeroOnly(z: StepZero): StepZero {
  return { cost: z.cost, perAttempt: z.perAttempt, success: z.success, annuls: z.annuls, roll: z.roll, fill: { rarity: z.fill.rarity, mods: z.fill.mods, orbs: [...z.fill.orbs] }, ...(z.fills ? { fills: { ...z.fills } } : {}) };
}

/**
 * Fracture first's step 2 as a plan saved before 2026-12-24 asked it: from an item without the mods of a group ("any
 * 1 of these three") step 1 had made (`heldMods`). Such a plan opens as it was saved, so its step is asked its way.
 * Null for any other step, and for one that holds no group's mod: those were always asked as they are now.
 */
export function stepTwoBeforeGroups(req: SolveRequest): SolveRequest | null {
  if (req.kind !== 'item' || !modsOf(req).some((m) => m.fractured === true)) return null;
  const lone = (m: ItemModInput): boolean => req.targets.some((t) => t.modId === m.modId && t.slot === undefined);
  const prefixes = req.item.prefixes.filter(lone), suffixes = req.item.suffixes.filter(lone);
  if (prefixes.length === req.item.prefixes.length && suffixes.length === req.item.suffixes.length) return null;
  return { ...req, item: { ...req.item, prefixes, suffixes } };
}

/**
 * The step 2 able to start over (restartStep.ts) a saved plan holds for `fresh`: the same step, at the start-over
 * price the plan was saved with. Opened at today's prices, the steps before it cost what they do today and `fresh`
 * starts over at that, a step the plan never asked; the saved one is the step the server answers.
 */
export function savedRestart(stages: readonly SharedStage[], fresh: SolveRequest): SolveRequest | undefined {
  if (fresh.kind !== 'lab') return undefined;
  const { baseCost: _b, effort: _e, playOut: _p, perBase: _q, ...want } = fresh;
  const key = JSON.stringify(want);
  return stages.find((st) => {
    if (st.req.kind !== 'lab' || st.req.rebuyable !== true) return false;
    const { baseCost: _b2, effort: _e2, playOut: _p2, perBase: _q2, ...have } = st.req;
    return JSON.stringify(have) === key;
  })?.req;
}
