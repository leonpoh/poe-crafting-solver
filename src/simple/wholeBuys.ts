// What a craft really buys on average (the page's "What to buy"), from its steps' played-out crafts.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { ECHOES_OMEN, pricesForBase, type Prices } from '../../packages/optimizer/src/cost.ts';
import { actionCostOf, type McAction } from '../../packages/optimizer/src/markovActions.ts';
import { actionLabel } from '../lib/engineMap.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { basesOf } from '../lib/qualityPlan.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { carriedValues, shiftFrom, type Ending, type StepFlux } from './carry.ts';
import { trueSpread, type TrueRestart } from './trueRestart.ts';
import { stepZeroBuys, type StepZero } from './fractureFirst.ts';
import { movesOf, shoppingList, type ShopItem } from './words.ts';

/** What an Omen of Abyssal Echoes costs, and a move without it: how many a plan uses is counted from what its bones cost (`shiftFrom`). */
export interface EchoesPrice { readonly omen: number; readonly plain: (a: McAction) => number }

/** `EchoesPrice` for the item a step works on; undefined where the omen has no price, as no plan uses it then. */
export function echoesPriceOf(raw: Prices, data: PatchData, item: { readonly baseId: string; readonly level: number }): EchoesPrice | undefined {
  const base = data.bases.get(item.baseId);
  const omen = raw.omens[ECHOES_OMEN];
  if (!base || !omen) return undefined;
  const prices = pricesForBase(raw, base, item.level);
  return { omen, plain: (a) => actionCostOf(prices, a) };
}

/**
 * One line of what a plan buys: a move, or the Flux it finishes with, and how often a craft pays for it. `paidBefore`: Fluxes the
 * step before lists that this one makes needless, past the ones it uses itself (`fluxPaidTwice`, carry.ts): off the whole craft's list.
 */
interface Bought { readonly label: string; readonly count: number; readonly spent: number; readonly rerolls?: number; readonly paidBefore?: number }

/**
 * What a played-out plan buys: its moves, and the Flux that turns the resistance it landed on into the one asked for. The
 * Flux is no move, only what a finish costs, so the crafts played out never listed it: until 2026-12-29 an amulet's "What to
 * buy" added up to 41 ex of an 89 ex craft, the two in three Fluxes it takes left out. Undefined for a plan not played out.
 */
export function billOf(m: Pick<EngineMarkovResult, 'replay' | 'flux'>): readonly Bought[] | undefined {
  const { replay, flux } = m;
  if (!replay) return undefined;
  const bill = replay.spendByMove;
  if (!flux || !(flux.price > 0) || bill.some((x) => x.label === flux.name)) return bill;
  // The crafts' cost past their moves is the Flux (`fillCostOf`, markovFromItem.ts).
  const spent = Math.max(0, replay.meanCost - bill.reduce((a, x) => a + x.spent, 0));
  return spent > 0 ? [...bill, { label: flux.name, count: spent / flux.price, spent }] : bill;
}

/**
 * A bill with one line a label. Two different moves can share one: every Perfect Essence is "Perfect Essence", so a staff wanting
 * two had a line for each, and keeping the last alone listed 1.2 of them where the craft uses 2.5 (2027-01-01).
 */
function byLabel(bill: readonly Bought[]): Map<string, Bought> {
  const out = new Map<string, Bought>();
  for (const x of bill) {
    const was = out.get(x.label);
    const sum = (k: 'rerolls' | 'paidBefore') => (was?.[k] === undefined && x[k] === undefined ? {} : { [k]: (was?.[k] ?? 0) + (x[k] ?? 0) });
    out.set(x.label, was ? { label: x.label, count: was.count + x.count, spent: was.spent + x.spent, ...sum('rerolls'), ...sum('paidBefore') } : x);
  }
  return out;
}

/**
 * Step 2's played-out crafts with what they buy counted from step 1's real endings, as its cost is: they were played from
 * the clean Rare, so junk step 1 leaves was in the cost and not in "What to buy" (`shiftFrom`). The spread of costs
 * moves by as much as the average does (`cost`: what the step costs from those endings; played from them, two jewels' nine in
 * ten came within 3% of that): left as the clean Rare's, a jewel said "about 168 div" on
 * average and "to be 9 in 10 sure, bring about 142 div" (2026-12-30). `flux`: step 1's own, which it already buys where it ends on a sibling step 2 goes on with
 * (`carriedValues`). `again`: the step starts over, back to those endings each time (trueRestart.ts): the spread is then played
 * from them, as a start over that costs more makes the dear crafts much dearer, not each by as much. Undefined where there is nothing to change.
 */
export function replayFrom(data: PatchData, m: EngineMarkovResult, t: NonNullable<EngineMarkovResult['routes']>, ends: readonly Ending[], at: readonly number[], flux?: StepFlux, cost?: number, again?: TrueRestart, echoes?: EchoesPrice): EngineMarkovResult['replay'] {
  if (!m.replay) return undefined;
  const by = cost === undefined ? 0 : cost - m.expectedCost;
  const once = carriedValues(t, ends, at, flux);
  const twiceAt = at.map((i, k) => t.value[i]! - once[k]!);
  const played = again && trueSpread(t, ends, at, twiceAt, again.redo);
  const moved = by === 0 ? m.replay : { ...m.replay, costPercentiles: played ?? m.replay.costPercentiles.map((x) => Math.max(0, x + by)) };
  // How often it starts over is known to the last digit: the library's cards count its bases by the same number (fillCore.mjs).
  const replay = again ? { ...moved, movesPerCraft: { ...moved.movesPerCraft, restart: again.again } } : moved;
  const shift = shiftFrom(t, ends, at, again?.chance, undefined, echoes?.plain);
  // Its new bases are listed as often as it starts over (`again`), not as the crafts played from the clean item did: boots whose
  // runes and quality were bought for 5.5 bases listed 2.9 new ones (2026-12-30).
  const rebased = (bill: readonly Bought[]): readonly Bought[] => (again
    ? bill.map((x) => (x.label === START_OVER && x.count > 0 ? { ...x, count: again.again, spent: (x.spent * again.again) / x.count } : x)) : bill);
  if (!shift) return by === 0 && !again ? undefined : { ...replay, spendByMove: rebased(replay.spendByMove) };
  const spend = byLabel(billOf(m)!);
  let restart = replay.movesPerCraft.restart ?? 0;
  /** `omens`: what the Omens of Abyssal Echoes the bone uses cost more, or less; `bone`: what it costs without. */
  const add = (label: string, n: number, omens?: number, bone = 0): void => {
    const was: Bought = spend.get(label) ?? { label, count: 0, spent: 0 };
    const count = Math.max(0, was.count + n);
    // A bill priced from another sheet than today's can't be split into its bones and omens: scaled, as every other line is.
    const same = echoes && Math.abs(was.count * bone + (was.rerolls ?? 0) * echoes.omen - was.spent) <= 1e-6 * (1 + was.spent);
    if (omens !== undefined && echoes && same) {
      const rerolls = Math.min(count, Math.max(0, (was.rerolls ?? 0) + omens / echoes.omen));
      spend.set(label, { label, count, spent: count * bone + rerolls * echoes.omen, rerolls });
      return;
    }
    const by = was.count > 0 ? count / was.count : 1;
    spend.set(label, { label, count, spent: was.spent * by, ...(was.rerolls !== undefined ? { rerolls: was.rerolls * by } : {}) });
  };
  for (const { action, count: n, echoes: omens } of shift.moves) {
    if (action.currency === 'restart' && !again) restart = Math.max(0, restart + n);
    add(actionLabel(data, action), n, omens, omens === undefined ? 0 : echoes?.plain(action));
  }
  if (m.flux && m.flux.price > 0) {
    const twice = ends.reduce((a, e, k) => a + e.prob * twiceAt[k]!, 0) / (1 - (again?.chance ?? 0));
    const n = (shift.finish - twice) / m.flux.price;
    const less = -n - (spend.get(m.flux.name)?.count ?? 0);
    add(m.flux.name, n);
    // A body armour that starts part 1 over six times listed 5 Fluxes, where only the finished item takes one (2026-12-30).
    if (less > 0) spend.set(m.flux.name, { ...spend.get(m.flux.name)!, paidBefore: less });
  }
  return { ...replay, spendByMove: rebased([...spend.values()]), movesPerCraft: { ...m.replay.movesPerCraft, restart } };
}

/** A list with more on it: one it holds already is added to its line. */
export function withMore(list: readonly ShopItem[], more: readonly ShopItem[]): ShopItem[] {
  const tally = new Map(list.map((x) => [x.name, x.count]));
  for (const x of more) tally.set(x.name, (tally.get(x.name) ?? 0) + x.count);
  return [...tally].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

/** What a craft's steps buy together, and how many times the first is made. */
export interface WholeBuys { readonly list: readonly ShopItem[]; readonly first: number }

/**
 * What the steps of a craft buy together on average, one list. A step's own list counts it once (with every start over
 * inside it), but a later step that starts over makes every step before it again, so each step counts once more per
 * start over of the ones after it (`newBases`, qualityPlan.ts, counts the bases the same way): a ring's Regal Orb was
 * bought about 8 times and listed as 1. A step that starts over on a white base makes nothing before it again.
 * `first`: how many times the first step is made. Undefined for a one-step craft, or where a step was not played out: only
 * fracture first's step 0 (`zero`) never is, so its roll is counted from the plan's own odds.
 */
export function wholeBuys(steps: readonly { readonly markov: EngineMarkovResult; readonly zero?: StepZero | undefined }[]): WholeBuys | undefined {
  if (steps.length < 2) return undefined;
  const tally = new Map<string, number>();
  let times = 1;
  let first = 1;
  const less = new Map<string, number>();
  for (const { markov: m, zero } of [...steps].reverse()) {
    const played = billOf(m) ?? (zero && movesOf(m));
    if (!played) return undefined;
    first = times;
    // Counted before it is listed: an orb listed as nothing in one step (`shoppingList` leaves out under 0.05) can be one in ten.
    const spend = (by: number) => shoppingList(played.map((x: { readonly label: string; readonly count: number; readonly rerolls?: number }) => ({ label: x.label, count: x.count * by, ...(x.rerolls !== undefined ? { rerolls: x.rerolls * by } : {}) })));
    const list = zero ? stepZeroBuys(zero, spend(1)).map((x) => ({ ...x, count: x.count * times })) : spend(times);
    for (const x of list) tally.set(x.name, (tally.get(x.name) ?? 0) + x.count);
    for (const x of played as readonly Bought[]) if (x.paidBefore) less.set(x.label, (less.get(x.label) ?? 0) + x.paidBefore * times);
    const { again, white } = basesOf(m);
    if (!white) times *= 1 + again;
  }
  for (const [name, n] of less) if (tally.has(name)) tally.set(name, tally.get(name)! - n);
  return { list: [...tally].map(([name, count]) => ({ name, count })).filter((x) => x.count >= 0.05).sort((a, b) => b.count - a.count), first };
}
