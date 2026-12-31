// WHERE A PART 2 THAT STARTS OVER REALLY BEGINS AGAIN.
//
// A part 2 able to start over (restartStep.ts) is solved from the clean item part 1 is asked for, and prices a start over
// as part 1 again plus part 2 from that clean item. Part 1 made again ends as it did the first time, with junk beside its
// mods, so what follows a start over costs what part 2 costs from those endings. On an Acrid Wand (2026-12-30) part 1's
// one Regal Orb always leaves a junk mod: part 2 costs 436 ex from the clean item and 772 from the one it leaves, it is
// started over 1.2 times a craft, and the page said 2.2 div for a craft that took 2.8 played out.
//
// The plan's moves are kept as solved and their cost worked out again. With V the solved values, `clean` the start a start
// over was priced to, E the average of V over part 1's endings and R how often the plan starts over from them before it
// finishes, each of those start overs begins at the endings once more:
//
//     W = clean + (E - clean) / (1 - R)      and every item then costs      V(i) + R(i) * (W - clean)
//
// Exact for those moves. Another plan may be cheaper once a start over costs this (the wand's by 4%): W is never under
// what the best one costs.
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';

/** Does this table's plan ever start over? One that doesn't costs what it was solved at. */
export function startsOver(t: RouteTable): boolean {
  if (!t.canRestart) return false;
  const over = t.actions.map((a) => a.currency === 'restart');
  return over.includes(true) && t.act.some((a, i) => a >= 0 && over[a]! && t.goal[i] !== 1);
}

/**
 * Settled once a pass moves no chance more than this, times how fast the last passes were closing in: the plan of a Warmonger Bow
 * plays 1,700 moves a craft, so its passes shrink by one part in a thousand and the last one says little of what is left.
 */
const SETTLED = 1e-9;
const MOST_PASSES = 20_000;
/** Passes before each jump, and the ones a jump is drawn from. */
const PLAIN = 6;
const DRAWN_FROM = 8;
/** How many moves `knownOver` walks before it leaves the table to `overOnce`: a few milliseconds of work. */
export const OVER_AT_ONCE = 4_000_000;
/** States between pauses. */
const PER_PAUSE = 4_096;

const kept = new WeakMap<RouteTable, Float64Array>();
const tooLong = new WeakSet<RouteTable>();
const inTurns = new WeakMap<RouteTable, Promise<Float64Array | undefined>>();

/**
 * The point a run of passes `xs` is closing in on: the blend of them whose last steps cancel best (reduced rank extrapolation).
 * Undefined where they say nothing.
 */
function jumpFrom(xs: readonly Float64Array[]): Float64Array | undefined {
  const k = xs.length - 1;
  const n = xs[0]!.length;
  const m = Array.from({ length: k }, () => new Float64Array(k + 1).fill(1));
  for (let a = 0; a < k; a++) for (let b = a; b < k; b++) {
    const [a0, a1, b0, b1] = [xs[a]!, xs[a + 1]!, xs[b]!, xs[b + 1]!];
    let dot = 0;
    for (let i = 0; i < n; i++) dot += (a1[i]! - a0[i]!) * (b1[i]! - b0[i]!);
    m[a]![b] = dot;
    m[b]![a] = dot;
  }
  const scale = m[0]![0]!;
  if (!(scale > 0)) return undefined;
  for (let a = 0; a < k; a++) { for (let b = 0; b < k; b++) m[a]![b]! /= scale; m[a]![a]! *= 1 + 1e-13; }
  for (let c = 0; c < k; c++) {
    let best = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[best]![c]!)) best = r;
    [m[c], m[best]] = [m[best]!, m[c]!];
    if (!(Math.abs(m[c]![c]!) > 1e-300)) return undefined;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const by = m[r]![c]! / m[c]![c]!;
      if (by !== 0) for (let j = c; j <= k; j++) m[r]![j]! -= by * m[c]![j]!;
    }
  }
  const part = m.map((row, c) => row[k]! / row[c]!);
  const all = part.reduce((x, y) => x + y, 0);
  if (!Number.isFinite(all) || all === 0) return undefined;
  const out = new Float64Array(n);
  for (let j = 0; j < k; j++) { const by = part[j]! / all; const x = xs[j + 1]!; for (let i = 0; i < n; i++) out[i]! += by * x[i]!; }
  for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.max(0, out[i]!));
  return out;
}

/** A move with no outcomes listed: a split plan keeps those of a locked item only where its own start leads there (markovSplit.ts, step 5). */
const unlisted = (t: RouteTable, i: number): boolean => t.outStart[i + 1] === t.outStart[i] && t.act[i]! >= 0 && t.goal[i] !== 1 && t.actions[t.act[i]!]!.currency !== 'restart';
/** How much of what a plan does may lie past an unlisted move, and what is known of it still say how often it starts over. */
const UNKNOWN_WITHIN = 0.01;

/**
 * From each state, how often the plan starts over before it finishes; NaN where the table can't say: too much of the plan from
 * there lies past an `unlisted` move. Yields how many moves it has walked.
 */
function* overWalk(t: RouteTable): Generator<number, Float64Array, void> {
  const over = yield* chanceWalk(t, 0);
  if (!startsOver(t) || !t.keys.some((_, i) => unlisted(t, i))) return over;
  const most = yield* chanceWalk(t, 1);
  for (let i = 0; i < over.length; i++) if (!(most[i]! - over[i]! <= UNKNOWN_WITHIN)) over[i] = NaN;
  return over;
}

/** `overWalk` with every unlisted move's chance taken to be `unknown`. All NaN where it never settles. */
function* chanceWalk(t: RouteTable, unknown: 0 | 1): Generator<number, Float64Array, void> {
  const n = t.keys.length;
  let over = new Float64Array(n);
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = t.act[i]!;
    if (t.goal[i] === 1 || a < 0) continue;
    if (t.actions[a]!.currency === 'restart') over[i] = 1; else if (unlisted(t, i)) over[i] = unknown; else order.push(i);
  }
  if (order.length === n || !startsOver(t)) return over;
  // Nearest the finish first: most moves land nearer it, so one pass carries a chance most of the way.
  order.sort((a, b) => t.value[a]! - t.value[b]!);
  let walked = 0;
  let last = Infinity;
  /** The passes since the last jump, and what to go back to where a jump made it worse. */
  let run: Float64Array[] = [];
  let before: { readonly at: Float64Array<ArrayBuffer>; readonly moved: number } | undefined;
  for (let pass = 0; pass < MOST_PASSES; pass++) {
    let moved = 0;
    for (let k = 0; k < order.length; k++) {
      if (k % PER_PAUSE === 0) yield walked;
      const i = order[k]!;
      let sum = 0;
      let stay = 0;
      const end = t.outStart[i + 1]!;
      for (let j = t.outStart[i]!; j < end; j++) {
        const to = t.outTo[j]!;
        if (to === i) stay += t.outProb[j]!; else sum += t.outProb[j]! * over[to]!;
      }
      walked += end - t.outStart[i]!;
      const next = stay < 1 ? sum / (1 - stay) : 0;
      moved = Math.max(moved, Math.abs(next - over[i]!));
      over[i] = next;
    }
    if (moved === 0) return over;
    if (before) {
      const { at, moved: was } = before;
      before = undefined;
      last = Infinity;
      if (moved > was) { over = at; run = []; continue; }
    }
    const shrinks = moved / last;
    last = moved;
    if (shrinks < 1 && moved / (1 - shrinks) < SETTLED) return over;
    run.push(over.slice());
    if (run.length < PLAIN + DRAWN_FROM + 1) continue;
    const to = jumpFrom(run.slice(PLAIN));
    run = [];
    if (to) { before = { at: over, moved }; over = to as Float64Array<ArrayBuffer>; }
  }
  return over.fill(NaN);
}

function finish(t: RouteTable, walk: Generator<number, Float64Array, void>, stop: (walked: number) => boolean): Float64Array | undefined {
  let r = walk.next();
  while (!r.done) {
    if (stop(r.value)) return undefined;
    r = walk.next();
  }
  kept.set(t, r.value);
  return r.value;
}

/** `overWalk`, whole: off the page (the library, the server's notes), or where the page has it already. */
export const overOf = (t: RouteTable): Float64Array => kept.get(t) ?? finish(t, overWalk(t), () => false)!;

/** The same if it is known or quick to work out, else undefined (`overOnce` works it out in turns). */
export function knownOver(t: RouteTable): Float64Array | undefined {
  const was = kept.get(t);
  if (was || tooLong.has(t)) return was;
  const got = finish(t, overWalk(t), (walked) => walked > OVER_AT_ONCE);
  if (!got) tooLong.add(t);
  return got;
}

/** `overOf` a slice at a time, `pause` between them, so the page keeps answering. Undefined if `keepGoing` turns false first. */
export async function overOnce(t: RouteTable, keepGoing: () => boolean, pause: () => Promise<void>, sliceMillis = 30): Promise<Float64Array | undefined> {
  const was = kept.get(t);
  if (was) return was;
  const other = inTurns.get(t);
  if (other) return (await other) ?? (keepGoing() ? overOnce(t, keepGoing, pause, sliceMillis) : undefined);
  const mine = (async (): Promise<Float64Array | undefined> => {
    const walk = overWalk(t);
    let since = performance.now();
    let r = walk.next();
    while (!r.done) {
      if (performance.now() - since > sliceMillis) {
        await pause();
        if (!keepGoing()) return undefined;
        since = performance.now();
      }
      r = walk.next();
    }
    kept.set(t, r.value);
    return r.value;
  })().finally(() => inTurns.delete(t));
  inTurns.set(t, mine);
  return mine;
}

/** What starting over really costs a part 2, against what it was solved at. */
export interface TrueRestart {
  /** How often one try from part 1's endings starts over (`R`). */
  readonly chance: number;
  /** The average over part 1's endings, a start over leading back to them (`W`). */
  readonly cost: number;
  /** What each start over costs more (or less) than solved: `W - clean`, and `redo`. */
  readonly more: number;
  /** Start overs in a finished craft. */
  readonly again: number;
  /** What the steps before cost more, made again, than the start over was solved to pay (`CarrySide.more`). Absent: nothing. */
  readonly redo?: number;
}

/**
 * From part 1's endings: each one's chance, part 2's solved cost and chance of starting over from it, and the cost a start
 * over was solved to lead to. Undefined where nothing starts over, a plan that hardly ever finishes, or where how often it starts
 * over from them is not known (`overWalk`'s NaN): the cost is then left as solved.
 */
export function trueRestart(ends: readonly { readonly prob: number }[], values: readonly number[], over: readonly number[], clean: number, redo = 0): TrueRestart | undefined {
  let p = 0, value = 0, chance = 0, unknown = 0;
  ends.forEach((e, k) => { p += e.prob; value += e.prob * values[k]!; if (Number.isNaN(over[k]!)) unknown += e.prob; else chance += e.prob * over[k]!; });
  if (!(p > 0) || unknown > UNKNOWN_WITHIN * p || !(chance > 0) || !Number.isFinite(clean)) return undefined;
  const r = chance / p;
  if (!(r < 1 - 1e-9)) return undefined;
  // W = E + r (redo + W - clean), each start over leading back to W where it was solved to lead to `clean`.
  const more = (value / p - clean + redo) / (1 - r);
  return { chance: r, cost: clean + more - redo, more, again: r / (1 - r), ...(redo === 0 ? {} : { redo }) };
}

/** How far off a next best move's cost may be and still be shown (`nextValue`). */
const NEXT_WITHIN = 0.01;

/**
 * The table with every value as a start over really costs it (`by`: `TrueRestart.more`). The moves and their odds are the
 * same ones. What a start over itself pays is left as it is (part 1 again; `redo` more: `TrueRestart.redo`): the item it
 * leads to is no longer the clean one the table lands it on, so there alone a state is not its move's cost plus what follows.
 */
export function withTrueRestart(t: RouteTable, known: Float64Array, by: number, redo = 0): RouteTable {
  if (by === 0) return t;
  const over = known.map((p) => (Number.isNaN(p) ? 0 : p));
  const value = t.value.map((v, i) => v + over[i]! * by);
  // A bone's reroll line stays between the mods the plan keeps and the ones it throws back, so it still says the same ones.
  const moved = (bar: number, i: number): number => {
    if (!Number.isFinite(bar)) return bar;
    let keep = -Infinity, back = Infinity;
    for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++) {
      const to = t.outTo[j]!;
      if (t.value[to]! <= bar) keep = Math.max(keep, value[to]!); else back = Math.min(back, value[to]!);
    }
    const line = bar + over[i]! * by;
    return keep < back ? Math.max(keep, Math.min(line, keep + (back - keep) / 2)) : line;
  };
  const rerollAbove = t.rerollAbove.map(moved);
  const rerollSuffix = t.rerollSuffix?.map(moved);
  // The next best move, played once: a start over's cost is known. Any other's own chance of one is not in the table, only that
  // its cost is off by between nothing and all of `by`: shown as if it had this state's chance, where that can't be far out.
  const nextValue = t.nextValue?.map((v, i) => {
    const a = t.nextAct?.[i] ?? -1;
    if (a < 0 || !Number.isFinite(v)) return v;
    // The moves were picked at the old start over cost: where the true one makes starting over the cheaper of the two, the card can't
    // call its move "a little cheaper". It said so over 131 ex against 130 (2026-12-30), so nothing is compared there.
    if (t.actions[a]!.currency === 'restart') return v + by < value[i]! ? NaN : v + by;
    const as = v + over[i]! * by;
    return Math.abs(by) * Math.max(over[i]!, 1 - over[i]!) <= NEXT_WITHIN * as ? Math.max(as, value[i]!) : NaN;
  });
  const actCost = redo === 0 ? t.actCost : t.actCost.map((c, i) => (t.act[i]! >= 0 && t.actions[t.act[i]!]!.currency === 'restart' ? c + redo : c));
  return { ...t, value, rerollAbove, ...(rerollSuffix ? { rerollSuffix } : {}), actCost, ...(nextValue ? { nextValue } : {}) };
}

/** Crafts played at most, how many moves between them, and the fewest that say how costs spread. */
const PLAYS = 4_000;
const PLAY_MOVES = 1_500_000;
const FEWEST = 300;

/**
 * What one part 2 costs, 0th to 100th percentile, played from part 1's endings (`at`, in the table), each start over back to
 * one of them. The solver's own played-out crafts start over to the clean item: the wand's said nine in ten finish for 1,300 ex
 * where they take 3,070. Undefined where too few finish in the moves allowed.
 */
export function trueSpread(t: RouteTable, ends: readonly { readonly prob: number }[], at: readonly number[], paidTwice: readonly number[] = [], redo = 0): number[] | undefined {
  const rnd = mulberry32(1);
  const total = ends.reduce((a, e) => a + e.prob, 0);
  const begin = (): number => {
    let r = rnd() * total;
    for (let k = 0; k < at.length - 1; k++) { r -= ends[k]!.prob; if (r < 0) return k; }
    return at.length - 1;
  };
  const costs: number[] = [];
  let moves = 0;
  while (costs.length < PLAYS) {
    let k = begin();
    let i = at[k]!;
    let cost = -(paidTwice[k] ?? 0);
    // Past an unlisted move only what is left on average is known, which is added below.
    while (t.goal[i] !== 1 && !unlisted(t, i)) {
      const a = t.act[i]!;
      // A craft cut off by the limit is a long one: leaving it out would make the rest look cheap, so it ends the count only.
      if (a < 0 || ++moves > PLAY_MOVES) return costs.length >= FEWEST ? percentiles(costs) : undefined;
      cost += t.actCost[i]!;
      if (t.actions[a]!.currency === 'restart') { k = begin(); i = at[k]!; cost += redo - (paidTwice[k] ?? 0); continue; }
      let r = rnd();
      let j = t.outStart[i]!;
      const last = t.outStart[i + 1]! - 1;
      while (j < last && r >= t.outProb[j]!) r -= t.outProb[j++]!;
      i = t.outTo[j]!;
    }
    costs.push(cost + t.value[i]!);
  }
  return percentiles(costs);
}
function percentiles(costs: number[]): number[] {
  costs.sort((a, b) => a - b);
  return Array.from({ length: 101 }, (_, p) => costs[Math.min(costs.length - 1, Math.round((p / 100) * (costs.length - 1)))]!);
}

