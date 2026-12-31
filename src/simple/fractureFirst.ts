// "FRACTURE FIRST": a third way to split a craft, beside one side then the other.
//
// Step 0 makes a clean Rare holding one wanted mod, fractured, and nothing else:
//   1. roll the mod (the cheapest way the solver knows, from a white base),
//   2. add mods until the item holds four (Augment, Regal, Exalts: a Fracturing Orb needs a Rare with at
//      least four modifiers — poe2db, read 2026-11-18, see markovFracture.ts),
//   3. fracture: the orb locks one of the item's mods at random. Each mod equally likely is an ASSUMPTION
//      (poe2db says only "random"), the same one the true cost makes. A lock on junk leaves an item that
//      can never be finished (the maintainer's call 2026-11-19), so the attempt starts over on a new base,
//   4. annul the rest: an Annulment Orb never removes a fractured mod, so each one takes off junk.
// Step 1 then crafts the side without the fracture, and step 2 finishes the fractured side, with the mod
// locked throughout. Steps 1 and 2 are ordinary solves from a held item.
//
// Step 0 is priced here from one small solve (the mod alone, from white) and the orbs' prices; the plan
// is compared with the other splits and shown only where it is cheaper.

import { magicLimits } from '../../packages/engine/src/item.ts';
import type { SideCounts } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { endingsOf, type CarryNote } from './carry.ts';

/** The orbs step 0 spends besides rolling the mod, at the sheet's prices (exalt-equivalents). */
export interface StepZeroPrices {
  readonly fracturing: number;
  readonly annul: number;
  readonly augment: number;
  readonly regal: number;
  readonly exalt: number;
}

/** The prices step 0 needs, or null when one is missing: an unpriced orb is unavailable, never free. */
export function stepZeroPrices(sheet: Readonly<Record<string, number | undefined>>): StepZeroPrices | null {
  const get = (k: string): number | undefined => {
    const v = sheet[k];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
  };
  const fracturing = get('fracturing'), annul = get('annul'), augment = get('augment'), regal = get('regal'), exalt = get('exalt');
  if (fracturing === undefined || annul === undefined || augment === undefined || regal === undefined || exalt === undefined) return null;
  return { fracturing, annul, augment, regal, exalt };
}

/** How many mods a policy state's item holds. */
export function modsOn(n: EnginePolicyNode): number {
  return n.present.length + n.blocked.length + (n.obstacles?.length ?? 0) + n.junkPrefixes + n.junkSuffixes;
}

/** The orbs that take an item holding `mods` mods to a four-mod Rare, in the order they are used. */
export function fillOrbs(rarity: EnginePolicyNode['rarity'], mods: number, onMagic: SideCounts = magicLimits(undefined)): string[] {
  const orbs: string[] = [];
  let k = mods;
  if (rarity === 'magic') {
    while (k < Math.min(3, onMagic.prefixes + onMagic.suffixes)) { orbs.push('augment'); k++; }
    orbs.push('regal'); k++;
  }
  while (k < 4) { orbs.push('exalt'); k++; }
  return orbs;
}

/** The orbs that take an item holding the mod to a four-mod Rare, cheapest first, and what they cost. */
export function fillToFour(rarity: EnginePolicyNode['rarity'], mods: number, p: StepZeroPrices, onMagic?: SideCounts): { cost: number; orbs: string[] } {
  const orbs = fillOrbs(rarity, mods, onMagic);
  const price = (o: string): number => (o === 'augment' ? p.augment : o === 'regal' ? p.regal : p.exalt);
  return { cost: orbs.reduce((a, o) => a + price(o), 0), orbs };
}

/** An item the roll can end on: what fills it to four mods depends on nothing else. */
interface RollEnd { readonly rarity: EnginePolicyNode['rarity']; readonly mods: number; readonly w: number }

/**
 * Every item the roll ends on, and how often. Read off the solve's own table (or the server's note of it, `carry`: planNote.ts
 * keeps the endings of every step from a white base), where each finished item is a state of its own. The drawn plan
 * folds them all into one, the mod alone on a Rare, so until 2026-12-29 every try was charged three Exalted Orbs, also where the
 * roll left two or three other mods. Its finished states are read only where there is no table: a base bought with the
 * mod on it ends where it starts.
 */
function rollEnds(m: EngineMarkovResult & { readonly carry?: Pick<CarryNote, 'endings'> | undefined }): RollEnd[] {
  const read = (m.routes ? endingsOf(m.routes) : m.carry?.endings) ?? [];
  if (read.length > 0) return read.map((e) => ({ rarity: 'rare' as const, mods: e.present.length + e.jp + e.js, w: e.prob }));
  const goals = m.nodes.filter((n) => n.isGoal && (n.visitRate ?? 0) > 0);
  const total = goals.reduce((a, n) => a + (n.visitRate ?? 0), 0);
  // A start that already holds the mod, or a plan that never says where it ends: priced at its start.
  return (total > 0 ? goals.map((n) => ({ n, w: (n.visitRate ?? 0) / total })) : m.nodes.filter((n) => n.isStart && n.isGoal).map((n) => ({ n, w: 1 })))
    .map(({ n, w }) => ({ rarity: n.rarity, mods: modsOn(n), w }));
}

/** Step 0, priced. */
export interface StepZero {
  /** Everything step 0 costs on average, the first white base included. */
  readonly cost: number;
  /** One attempt: a white base, rolling the mod, filling to four, the orb. */
  readonly perAttempt: number;
  /** How often an attempt's lock lands on the mod. */
  readonly success: number;
  /** Annulment Orbs spent after a good lock, on average. */
  readonly annuls: number;
  /** The likeliest item the roll ends on, and the orbs that fill it to four. */
  readonly fill: { readonly rarity: EnginePolicyNode['rarity']; readonly mods: number; readonly orbs: readonly string[] };
  /** The orbs a try takes to fill the item to four, on average over every item the roll ends on. Absent on a plan saved before 2026-12-29. */
  readonly fills?: Readonly<Record<string, number>>;
  /** What rolling the mod costs, from a white base (the solve's own expected cost, base not included). */
  readonly roll: number;
}

/**
 * Step 0's cost, from the solve for the one mod from a white base (`m`, exact) and the base's price.
 *
 * Each attempt is independent: it buys a base, rolls the mod (`m.expectedCost`, its own start-overs
 * included), fills to four and fractures, and succeeds when the lock lands on the mod — 1 in the item's
 * mod count. `onMagic`: what the base holds while Magic (`magicLimits`), which says how many Augmentations fit. So step 0 costs (average attempt) / (average success), plus the annuls after the good one.
 * Where the roll ends is every item it finishes as, weighted by how often (`rollEnds`).
 */
export function stepZeroCost(m: EngineMarkovResult, baseCost: number, p: StepZeroPrices, onMagic?: SideCounts): StepZero | null {
  if (!m.feasible || m.bound !== 'exact' || !Number.isFinite(m.expectedCost)) return null;
  const ends = rollEnds(m);
  if (ends.length === 0) return null;
  const fills: Record<string, number> = {};
  let fill = 0, success = 0, annulsOnSuccess = 0;
  for (const { rarity, mods, w } of ends) {
    const k = Math.max(4, mods);
    const need = fillToFour(rarity, mods, p, onMagic);
    fill += w * need.cost;
    for (const o of need.orbs) fills[o] = (fills[o] ?? 0) + w;
    success += w / k;
    annulsOnSuccess += (w / k) * (k - 1);
  }
  const likeliest = ends.reduce((a, b) => (b.w > a.w ? b : a));
  const perAttempt = baseCost + m.expectedCost + fill + p.fracturing;
  const annuls = annulsOnSuccess / success;
  return {
    cost: perAttempt / success + annuls * p.annul,
    perAttempt, success, annuls, roll: m.expectedCost,
    fill: { rarity: likeliest.rarity, mods: likeliest.mods, orbs: fillToFour(likeliest.rarity, likeliest.mods, p, onMagic).orbs },
    fills,
  };
}

/** The game's names of step 0's orbs. */
export const ZERO_ORB_NAMES: Readonly<Record<string, string>> = { augment: 'Orb of Augmentation', regal: 'Regal Orb', exalt: 'Exalted Orb' };

/**
 * What the whole of step 0 buys on average, the way step 1's "What to buy" lists it: the roll's own buys once per
 * attempt (`rollSpend`, the roll's played-out spend), the orbs that fill each ending to four (`fills`), a Fracturing Orb per attempt, the Annulments after the good lock, and a new white base
 * for each attempt after the first. There are 1 / `success` attempts on average.
 */
export function stepZeroBuys(zero: StepZero, rollSpend: readonly { readonly name: string; readonly count: number }[]): { name: string; count: number }[] {
  const tries = 1 / zero.success;
  const tally = new Map<string, number>();
  const add = (name: string, n: number) => tally.set(name, (tally.get(name) ?? 0) + n);
  for (const x of rollSpend) add(x.name, x.count * tries);
  // As the step was priced: a saved plan's own count, so its list and its cost say the same.
  if (zero.fills) for (const [o, n] of Object.entries(zero.fills)) add(ZERO_ORB_NAMES[o] ?? o, n * tries);
  else for (const o of zero.fill.orbs) add(ZERO_ORB_NAMES[o] ?? o, tries);
  add('Fracturing Orb', tries);
  add('Orb of Annulment', zero.annuls);
  // A lock on another mod sets the item aside: each try after the first starts on a new white base.
  add('New white base', tries - 1);
  return [...tally].map(([name, count]) => ({ name, count })).filter((x) => x.count >= 0.05).sort((a, b) => b.count - a.count);
}

/**
 * How step 0's cost spreads (percentiles 0..100), from the roll's own played-out spread (`roll`, percentiles of one
 * roll) and the attempts: each attempt pays a roll drawn from that spread plus the rest of a try (base, fill, orb),
 * and succeeds one time in 1 / `success`; the good one then pays its Annulments. Played out with a fixed seed, so the
 * page draws the same numbers each time. Rough, like every spread the page shows.
 */
export function stepZeroSpread(zero: StepZero, roll: readonly number[], runs = 4000): number[] {
  if (roll.length < 2 || !(zero.success > 0)) return [];
  const rest = zero.perAttempt - zero.roll;
  const annulCost = zero.cost - zero.perAttempt / zero.success;
  let seed = 0x2545f491;
  const rand = (): number => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const draw = (): number => roll[Math.min(roll.length - 1, Math.floor(rand() * roll.length))]!;
  const costs: number[] = [];
  for (let i = 0; i < runs; i++) {
    let c = annulCost;
    for (let t = 0; t < 10_000; t++) {
      c += rest + draw();
      if (rand() < zero.success) break;
    }
    costs.push(c);
  }
  costs.sort((a, b) => a - b);
  return Array.from({ length: 101 }, (_, q) => costs[Math.min(runs - 1, Math.floor((q / 100) * runs))]!);
}

/**
 * The least step 0 can cost with any mod: an attempt pays at least the orb, and succeeds at most one time
 * in four. A craft whose cheapest other plan costs less than this can never be beaten by fracturing first,
 * so it is not tried (exact: nothing cheaper is skipped).
 */
export function stepZeroFloor(p: StepZeroPrices): number {
  return 4 * p.fracturing + 3 * p.annul;
}

/** The mods an item for the orb holds besides the one to lock: a Fracturing Orb needs four, and a fifth would lower its odds. */
export const OTHERS_TO_FRACTURE = 3;

/**
 * `roll` (the mod alone, from a white base) allowed to end on any mods the orb needs anyway: up to three others, however they
 * sit on the two sides. Until 2026-12-30 each split of three was a solve of its own and the cheapest one was kept, so a plan
 * annulled mods from an item with four that the orb could take. This one accepts what every split did, so its roll costs no
 * more than theirs. Null where the item can't hold four mods.
 */
export function fractureRoll(roll: SolveRequest, lockSide: 'prefixes' | 'suffixes', limits: { readonly prefixes: number; readonly suffixes: number }): SolveRequest | null {
  const room = { prefixes: limits.prefixes - (lockSide === 'prefixes' ? 1 : 0), suffixes: limits.suffixes - (lockSide === 'suffixes' ? 1 : 0) };
  return room.prefixes + room.suffixes < OTHERS_TO_FRACTURE ? null : { ...roll, spare: { ...room, total: OTHERS_TO_FRACTURE } };
}

/** What a fracture-first plan does after the lock, side by side. */
export interface FractureShape {
  /** Step 2 finishes the locked side; none when the lock is the only mod wanted there (step 1 then finishes the item). */
  readonly stepTwo: boolean;
  /** Step 1 saves the Desecration for step 2: only when there is a step 2, and step 1 wants no desecrated mod. */
  readonly keepBone: boolean;
  /** Step 1's free slots. */
  readonly step1Spare: { readonly prefixes: number; readonly suffixes: number };
}

/**
 * The steps after the lock. Step 1 crafts the other side (`firstPositions` wanted there) with the lock kept on;
 * while a step 2 follows, the locked side does not matter yet, so every slot there but the lock is free. When the
 * lock is the only mod wanted on its side (`lockSideOthers` 0), step 2 would have nothing to do: there is none, and
 * step 1 is the last step, its free slots those of the finished item (`spare`: anything is fine in the slots left).
 */
export function fractureShape(o: {
  readonly lockSide: 'prefixes' | 'suffixes'; readonly firstPositions: number; readonly lockSideOthers: number;
  readonly limits: { readonly prefixes: number; readonly suffixes: number }; readonly spare: boolean; readonly firstHasDesecrated: boolean;
}): FractureShape {
  const firstSide = o.lockSide === 'prefixes' ? 'suffixes' : 'prefixes';
  const stepTwo = o.lockSideOthers > 0;
  const first = o.spare ? Math.max(0, o.limits[firstSide] - o.firstPositions) : 0;
  const locked = stepTwo || o.spare ? Math.max(0, o.limits[o.lockSide] - 1) : 0;
  const step1Spare = firstSide === 'prefixes' ? { prefixes: first, suffixes: locked } : { prefixes: locked, suffixes: first };
  return { stepTwo, keepBone: stepTwo && !o.firstHasDesecrated, step1Spare };
}
