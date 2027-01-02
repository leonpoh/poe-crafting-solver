// The three ways to get a fracture-first plan's step 0 item (the maintainer's design, 2026-12-27, asked for on a Greatsword
// whose step 0 said only how to roll +5 melee skills): roll it, buy a base with the mod and fracture it, or buy one
// already fractured. Pure: what each costs, the most a base is worth, its trade search, and the plan it makes. Drawn on
// step 0 itself by StepZeroWays.tsx.
//
// A bought way swaps step 0 and keeps the later steps as they were solved, so it is on the page at once. Those steps
// start over at the price of ROLLING step 0 (`baseCost`). A bought item is cheaper, so following them costs that or
// less: the plan's total is said as "at most" (`StageSpec.atMost`). FindBases.tsx solves a plan afresh instead.
import type { PatchData, SideCounts } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult, EnginePolicyNode, ExistingItem } from '../lib/engineTypes.ts';
import { addedLines, gearSearch, readsLikeOthers, type GearTrade } from '../lib/gearTrade.ts';
import { withGraph } from '../lib/leanPlan.ts';
import type { SolveResult } from '../lib/solve.ts';
import { DESECRATED_COUNTS, emptySlots, FRACTURED_COUNT, type TradeSearch } from '../lib/tradeLink.ts';
import { craftedForms, OTHERS_ON_FRACTURED, type WantedBase } from './boughtBases.ts';
import type { StepZero, StepZeroPrices } from './fractureFirst.ts';
import type { StageSpec } from './stageSpec.ts';

/** `roll`: the plan as solved. `buy`: a Rare with the mod, then the orb. `locked`: a Rare with the mod fractured. */
export type ZeroWay = 'roll' | 'buy' | 'locked';
export type BoughtWay = Exclude<ZeroWay, 'roll'>;

/** The mods on a base bought to be fractured: a Fracturing Orb needs four, and more would lower its odds. */
export const MODS_TO_FRACTURE = 4;

/** Step 0 from bases bought at `price` each, holding the mod and three others: a new base, its runes (`rune`) and an orb per try, 1 in 4. */
export function boughtZero(price: number, p: StepZeroPrices, rune = 0): StepZero {
  const perAttempt = price + rune + p.fracturing;
  const annuls = MODS_TO_FRACTURE - 1;
  return { cost: perAttempt * MODS_TO_FRACTURE + annuls * p.annul, perAttempt, success: 1 / MODS_TO_FRACTURE, annuls, roll: 0, fill: { rarity: 'rare', mods: MODS_TO_FRACTURE, orbs: [] }, fills: {} };
}

/** What a way costs in all with a base at `price`, its runes (`rune`) with it, as rolling step 0 counts them. */
export const wayCost = (way: BoughtWay, price: number, p: StepZeroPrices, rune = 0): number =>
  (way === 'buy' ? boughtZero(price, p, rune).cost : price + rune + OTHERS_ON_FRACTURED * p.annul);

/** The most a base is worth paying for: at this price the way costs what rolling step 0 does. Zero or less: never worth it. */
export const worthUnder = (way: BoughtWay, rolled: number, p: StepZeroPrices, rune = 0): number =>
  (way === 'buy' ? (rolled - (MODS_TO_FRACTURE - 1) * p.annul) / MODS_TO_FRACTURE - p.fracturing : rolled - OTHERS_ON_FRACTURED * p.annul) - rune;

/** The cheapest way at these prices, rolling it on a tie. */
export function cheapestZeroWay(costs: Readonly<Record<ZeroWay, number | undefined>>): ZeroWay {
  return (['buy', 'locked'] as const).reduce<ZeroWay>((a, w) => ((costs[w] ?? Infinity) < costs[a]! ? w : a), 'roll');
}

/** The slots a side a base bought to be fractured may use, as its search asks: four in all, shared as evenly as the item allows. */
function fourOn(limits: { readonly prefixes: number; readonly suffixes: number }): { prefix: number; suffix: number } {
  const most = { prefix: limits.prefixes, suffix: limits.suffixes };
  while (most.prefix + most.suffix > MODS_TO_FRACTURE) most[most.prefix > most.suffix ? 'prefix' : 'suffix']--;
  return most;
}

/**
 * The trade search for a Rare to fracture: the mod at its tier or better, rolled (no orb locks a desecrated mod, and one an
 * Essence made keeps the item's one crafted slot), nothing else desecrated (the orb counts only the mods it can lock), and
 * enough empty slots that it holds four mods at most. The trade site counts empty slots a side at a time, so they are
 * asked for evenly: 2 + 2 at most on a 3 + 3 item. Nothing on it may be fractured already:
 * a locked mod nobody asked for never comes off. Nor may its mod's number be another mod's too (`addedLines`).
 */
export function fractureSearch(
  trade: GearTrade, data: PatchData, baseId: string, want: WantedBase, level: number, limits: { readonly prefixes: number; readonly suffixes: number }, shown?: string,
): { readonly search: Omit<TradeSearch, 'league'>; readonly loose: boolean } | undefined {
  const { search, loose, classless } = gearSearch(trade, data, baseId, [[{ modId: want.modId, tierDisplay: want.tierDisplay }]], [], shown, undefined, true);
  if (classless || search.stats.length === 0) return undefined;
  const most = fourOn(limits);
  const require = [...emptySlots('prefix', limits.prefixes - most.prefix).require, ...emptySlots('suffix', limits.suffixes - most.suffix).require];
  const without = [FRACTURED_COUNT, ...DESECRATED_COUNTS, ...craftedForms(trade, search.stats), ...addedLines(trade, data, baseId, [want.modId])];
  return { search: { ...search, rarity: 'rare', minItemLevel: level, craftable: true, ...(require.length ? { require } : {}), without }, loose: loose || readsLikeOthers(trade, data, baseId, [want.modId]) };
}

/** The mods beside the wanted one on a Rare bought to be fractured, a side: as the search asks for them. */
export function othersOnRare(side: 'prefix' | 'suffix', limits: SideCounts): SideCounts {
  // An amulet of five prefixes and one suffix was drawn with two suffixes (2026-12-31).
  const most = fourOn(limits);
  return { prefixes: most.prefix - (side === 'prefix' ? 1 : 0), suffixes: most.suffix - (side === 'suffix' ? 1 : 0) };
}

/**
 * The bought base as the one state of a roll (`rolled`) with nothing left to do: the lock-in's cards are drawn from it (LockIn.tsx).
 * `cost`: what the orbs and the bases after the first come to.
 */
export function boughtRare(rolled: EngineMarkovResult, cost: number, side: 'prefix' | 'suffix', limits: SideCounts): EngineMarkovResult | null {
  const end = rolled.nodes.find((n) => n.isGoal && n.present.length > 0);
  if (!end) return null;
  const others = othersOnRare(side, limits);
  const node: EnginePolicyNode = { key: 'bought', present: end.present, blocked: [], junkPrefixes: others.prefixes, junkSuffixes: others.suffixes, rarity: 'rare', isStart: true, isGoal: true, expectedCost: 0, depth: 0, visitRate: 1 };
  return withGraph(rolled, { nodes: [node], edges: [] }, { expectedCost: cost }, ['replay']);
}

interface Stage { readonly spec: StageSpec; readonly result: SolveResult }

/**
 * The fracture-first plan `stages` (its own, as solved) with step 0 bought at `price`: the steps, and what is paid
 * before them. `buy` keeps a step 0, its cards starting at the orb; `locked` has none, only the base and the
 * Annulments that clear it. Null when the plan has no step 0.
 */
export function boughtWayPlan(stages: readonly Stage[], way: BoughtWay, price: number, p: StepZeroPrices, limits: { readonly prefixes: number; readonly suffixes: number }, rune = 0): { readonly stages: Stage[]; readonly first: number } | null {
  const [s0, ...rest] = stages;
  const zero = s0?.spec.zero;
  const want = s0?.spec.req.targets[0];
  if (!s0 || !zero || !want || s0.spec.req.kind !== 'lab' || rest.length === 0) return null;
  const mod = { mod: zero.text };
  const later = rest.map((st, i): Stage => {
    const { redo, note, ...spec } = st.spec;
    const again = st.spec.req.kind === 'lab' && st.spec.req.rebuyable === true;
    const words = redo && way === 'locked' ? (redo === 'step0' ? 'bought' : 'boughtStep1') : redo;
    const notes = [...(way === 'locked' && i === 0 ? [{ k: 'stage.boughtFractured', p: mod }, ...(note ?? []).slice(1)] : note ?? []), ...(again ? [{ k: 'zw.again' }] : [])];
    return { result: st.result, spec: { ...spec, bought: true, ...(notes.length ? { note: notes } : {}), ...(words ? { redo: words } : {}), ...(again ? { atMost: true as const } : {}) } };
  });
  if (way === 'locked') return { stages: later, first: price + OTHERS_ON_FRACTURED * p.annul };

  const bought = boughtZero(price, p, rune);
  const from = s0.spec.req.from;
  const place = 'item' in from ? from.item : from;
  const wanted = [{ modId: want.modId, tierDisplay: want.tierDisplay }];
  const item: ExistingItem = { baseId: place.baseId, level: place.level, rarity: 'rare', prefixes: zero.side === 'prefix' ? wanted : [], suffixes: zero.side === 'suffix' ? wanted : [] };
  const markov = boughtRare(s0.result.markov, bought.cost - price - rune, zero.side, limits);
  if (!markov) return null;
  return {
    first: price,
    stages: [{ spec: { ...s0.spec, bought: true, redo: 'bought', zero: { ...bought, text: zero.text, side: zero.side }, req: { ...s0.spec.req, from: { item }, rebuyable: true, baseCost: price + rune } }, result: { ...s0.result, markov } }, ...later],
  };
}
