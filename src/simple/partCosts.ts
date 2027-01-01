// What each part of a craft costs, item by item (the maintainer's design, 2027-01-01): every list adds up to the cost its part
// says, and the parts to the whole craft. Until then one list on the first part named what every part buys, with no prices.
import { catalystPriceKey, CATALYSTS } from '../../packages/engine/src/quality.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';
import { LOCK_KEY } from '../../packages/optimizer/src/markovLock.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { HINEKORA_LOCK } from '../lib/stateWords.ts';
import { ZERO_ORB_NAMES, type StepZero } from './fractureFirst.ts';
import { billOf } from './wholeBuys.ts';
import { edgesFrom, movesOf, usesOf, visitsOf, type Spend } from './words.ts';

/** The shopping lists' name for a start over. */
export const NEW_BASE = 'New white base';

/** One line of a part's list. `cost` is absent where the item was given no price (a base counted as free). */
export interface CostLine {
  readonly name: string; readonly count: number; readonly cost?: number;
  /** A Flux the part before paid for and this one makes needless: taken off. */
  readonly back?: boolean;
}

interface Paid extends Spend { readonly spent: number; readonly paidBefore?: number }
interface Sum { count: number; cost: number }

/** The sheet's keys of the orbs a move can play beside something else. */
const ORB_KEYS: Readonly<Record<string, string>> = {
  'Orb of Transmutation': 'transmute', 'Orb of Augmentation': 'augment', 'Regal Orb': 'regal', 'Exalted Orb': 'exalt',
  'Chaos Orb': 'chaos', 'Orb of Annulment': 'annul', 'Fracturing Orb': 'fracturing',
};

/** What one of an orb, an omen, a bone or a catalyst costs; undefined for anything else, and where the sheet has no price. */
export function unitPrice(name: string, prices: Prices): number | undefined {
  if (name.startsWith('Omen of ')) return prices.omens[name.replace(/ /g, '')];
  const catalyst = CATALYSTS.find((k) => k.name === name);
  if (catalyst) return prices.currency[catalystPriceKey(catalyst.id)];
  const bone = /^(Preserved|Ancient|Gnawed|Altered) (\w+)$/.exec(name);
  if (bone) return prices.bones?.[`${bone[2]!.toLowerCase()}${bone[1] === 'Preserved' ? '' : `_${bone[1]!.toLowerCase()}`}`];
  const strength = /^(Greater|Perfect) (.+)$/.exec(name);
  const key = ORB_KEYS[strength ? strength[2]! : name];
  return key === undefined ? undefined : prices.currency[strength ? `${key}_${strength[1]!.toLowerCase()}` : key];
}

/**
 * What each move of the drawn plan costs, by its label. Two Perfect Essences share one and not their price: theirs is the average
 * over how often the plan plays each, or whichever item was read last priced them both (2027-01-01).
 */
function moveCosts(m: EngineMarkovResult, asked: ReadonlySet<string>): Map<string, number> {
  const each = new Map<string, number>();
  const mixed = new Set<string>();
  for (const { action, actionCost } of m.nodes) {
    if (!action || actionCost === undefined || !asked.has(action)) continue;
    if (each.has(action) && each.get(action) !== actionCost) mixed.add(action);
    each.set(action, actionCost);
  }
  const start = mixed.size > 0 ? m.nodes.find((n) => n.isStart) : undefined;
  if (!start) return each;
  const visits = visitsOf(m, start, new Map(m.nodes.map((n) => [n.key, n])), edgesFrom(m));
  const sums = new Map<string, Sum>();
  for (const n of m.nodes) {
    if (n.action && n.actionCost !== undefined && mixed.has(n.action)) { const v = visits.get(n.key) ?? 0; add(sums, n.action, v, v * n.actionCost); }
  }
  for (const [label, x] of sums) if (x.count > 0) each.set(label, x.cost / x.count);
  return each;
}

/**
 * Each move at the price the drawn plan gives it, today's: a plan costed again was played out at another day's (`recosted`). In
 * any other (`missing`) only the moves with no money on them: part 2's crafts are played from a clean item, and what it plays
 * only from part 1's real endings is added with how often alone (`replayFrom`).
 */
function atPlanPrices(m: EngineMarkovResult, bill: readonly Spend[], prices: Prices, missing = false): Paid[] {
  const settled = (x: Spend): boolean => missing && (((x as Partial<Paid>).spent ?? 0) > 0 || !(x.count > 0));
  // A bone's price is its own (below), so how often each item plays it is never walked for it.
  const each = moveCosts(m, new Set(bill.filter((x) => !settled(x) && x.rerolls === undefined).map((x) => x.label)));
  if (m.flux) each.set(m.flux.name, m.flux.price);
  return bill.map((x): Paid => {
    const was = (x as Partial<Paid>).spent ?? 0;
    if (settled(x)) return { ...x, spent: was };
    const uses = usesOf(x);
    const own = uses.map((u) => { const p = u.name === HINEKORA_LOCK ? prices.currency[LOCK_KEY] : unitPrice(u.name, prices); return p === undefined ? undefined : p * u.count; });
    const sheet = own.reduce((a: number | undefined, c) => (a === undefined || c === undefined ? undefined : a + c), 0);
    // A bone's Omen of Abyssal Echoes goes only on a reroll, and how often that is differs from item to item, in each one's own
    // move cost: what the bill used up is what it costs, never one item's share for all.
    const one = x.rerolls !== undefined && sheet !== undefined ? undefined : each.get(x.label);
    // A Lock and what is played after a bad preview are on no card under these names: at the sheet's price too, not the older day's.
    return { ...x, spent: one !== undefined ? x.count * one : sheet ?? (was > 0 ? was : own.reduce((a: number, c) => a + (c ?? 0), 0)) };
  });
}

/**
 * A move's money, shared between the things it uses: each at the sheet's price, and what is left to the one whose price isn't
 * known by itself (an Essence, a bone). Where all are known that is the catalysts, whose number in a label is rounded.
 */
function share(x: Paid, prices: Prices, tally: Map<string, Sum>): void {
  const uses = usesOf(x);
  const known = uses.map((u) => { const p = uses.length > 1 ? unitPrice(u.name, prices) : undefined; return p === undefined ? undefined : p * u.count; });
  const gap = known.indexOf(undefined);
  const rest = gap >= 0 ? gap : Math.max(0, uses.findIndex((u) => CATALYSTS.some((k) => k.name === u.name)));
  const others = known.reduce<number>((a, c, i) => a + (i === rest ? 0 : c ?? 0), 0);
  const scale = others > x.spent ? x.spent / others : 1;
  uses.forEach((u, i) => add(tally, u.name, u.count, i === rest ? Math.max(0, x.spent - others) : (known[i] ?? 0) * scale));
}

function add(tally: Map<string, Sum>, name: string, count: number, cost: number): void {
  const was = tally.get(name) ?? { count: 0, cost: 0 };
  tally.set(name, { count: was.count + count, cost: was.cost + cost });
}

/** What each new white base takes with it (newBase.ts): its runes, its quality, the orbs that clear a bought one. */
export interface WithBase { readonly name: string; readonly n: number; readonly each: number }

export interface PartAsk {
  readonly m: EngineMarkovResult;
  /** What the part costs, as its heading says it: the list adds up to this. */
  readonly cost: number;
  readonly prices: Prices;
  /** Fracture first's step 0: `m` is its roll, and the list the whole step's, the first base among its bases. */
  readonly zero?: StepZero | undefined;
  /** What one new base costs (newBase.ts `startOverCost`), for a roll not played out. */
  readonly base?: number;
  readonly withBase?: readonly WithBase[];
}

/** Under this share of a part, something used less than once in twenty crafts is left out. */
const TOO_SMALL = 0.005;

/**
 * What a part costs, dearest first. The crafts played out come within a few percent of the cost worked out exactly, so amounts
 * and costs are both scaled to it; how often it starts over is known exactly, and stays as it is. Empty for a plan not played out.
 */
export function partCosts({ m, cost, prices, zero, base = 0, withBase = [] }: PartAsk): CostLine[] {
  const played = billOf(m);
  const bill: Paid[] | undefined = played ? atPlanPrices(m, played, prices, !m.recosted) : zero ? atPlanPrices(m, movesOf(m), prices) : undefined;
  if (!bill) return [];
  const tally = new Map<string, Sum>();
  const back: CostLine[] = [];
  const tries = zero ? 1 / zero.success : 1;
  for (const x of bill) {
    const by = { ...x, count: x.count * tries, spent: x.spent * tries, ...(x.rerolls !== undefined ? { rerolls: x.rerolls * tries } : {}) };
    if (zero && usesOf(x)[0]!.name === NEW_BASE) add(tally, NEW_BASE, by.count, by.count * base);
    else share(by, prices, tally);
    if (x.paidBefore && m.flux) back.push({ name: x.label, count: -x.paidBefore, cost: -x.paidBefore * m.flux.price, back: true });
  }
  if (zero) {
    const orb = (name: string, n: number): void => add(tally, name, n, n * (unitPrice(name, prices) ?? 0));
    const fills: readonly (readonly [string, number])[] = zero.fills ? Object.entries(zero.fills) : zero.fill.orbs.map((o) => [o, 1] as const);
    for (const [o, n] of fills) orb(ZERO_ORB_NAMES[o] ?? o, n * tries);
    orb('Fracturing Orb', tries);
    orb('Orb of Annulment', zero.annuls);
    add(tally, NEW_BASE, tries, tries * base);
  }
  const over = tally.get(NEW_BASE);
  const taken = withBase.reduce((a, x) => a + x.n * x.each, 0) * (over?.count ?? 0);
  if (over && taken > 0 && taken <= over.cost * (1 + 1e-9)) {
    for (const x of withBase) add(tally, x.name, over.count * x.n, over.count * x.n * x.each);
    over.cost = Math.max(0, over.cost - taken);
  } else if (withBase.length > 0) withBase = [];
  const fixed = (name: string): number => (name !== NEW_BASE ? (over?.count ?? 0) * withBase.filter((x) => x.name === name).reduce((a, x) => a + x.n * x.each, 0) : over?.cost ?? 0);
  const sum = [...tally.values()].reduce((a, x) => a + x.cost, 0);
  const still = [...tally.keys()].reduce((a, name) => a + fixed(name), 0);
  const want = cost - back.reduce((a, x) => a + x.cost!, 0);
  // So far off that the start overs can't be right either: everything by the same.
  const moves = sum > still ? (want - still) / (sum - still) : NaN;
  const all = !(moves > 0.5 && moves < 2);
  const k = all ? (sum > 0 ? want / sum : 1) : moves;
  const lines = [...tally].map(([name, x]) => {
    const kept = all ? 0 : fixed(name);
    const scaled = kept + (x.cost - kept) * k;
    return { name, count: name === NEW_BASE && !all ? x.count : x.cost > 0 ? (x.count * scaled) / x.cost : x.count, cost: scaled };
  });
  return [...lines.filter((x) => x.count >= 0.05 || x.cost > TOO_SMALL * cost).map((x): CostLine => (x.cost > 0 ? x : { name: x.name, count: x.count })), ...back]
    .sort((a, b) => (b.cost ?? -Infinity) - (a.cost ?? -Infinity) || b.count - a.count);
}
