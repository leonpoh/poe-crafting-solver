import type { McAction } from '../../packages/optimizer/src/markovActions.ts';
import { foldedOutcomes, type RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { okaySide } from '../lib/okayMods.ts';
import { blend, junkFloors } from './junkFloors.ts';
import { isBloodforged } from './positions.ts';
import { overOf, startsOver, trueRestart, trueSpread, type TrueRestart } from './trueRestart.ts';
import {
  craftedTargetOf, decodeState, has, flaggedTarget, fracturedTarget, lockedTargets, popcount, FLAG_NONE, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX,
  FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, FRAC_FLAGGED_JUNK, isPend,
} from '../../packages/optimizer/src/markovState.ts';

// CARRYING STEP 1'S ITEM INTO STEP 2.
//
// A craft done one side at a time is two solves, and step 2 used to start from a clean Rare holding just
// the step-1 mods. But step 1 does not always end clean: it can end with junk on the side it ignored, and
// with its one Desecration spent — on a wanted mod or on junk. An item holds one desecrated modifier at a
// time, so a spent Desecration changes what step 2 can do, and junk changes what it costs.
//
// Both solves keep their whole solved table, so this needs no third solve. It reads, from step 1's table,
// how often the plan finishes in each finished state (`endingsOf`), finds each of those items in step 2's
// table (`indexEndings`), and prices step 2 as the average of their values.

/** A finished step-1 item, in words both tables share: mod ids, junk counts, where the bone landed. */
export interface Ending {
  readonly prob: number;
  /** The wanted positions on the item, each as its mod ids joined. */
  readonly present: readonly string[];
  readonly jp: number;
  readonly js: number;
  /** Where the one Desecration went: nowhere, junk on a side, or a wanted mod (its ids joined). */
  readonly flag: 'none' | 'junk-prefix' | 'junk-suffix' | `target:${string}`;
  /**
   * Which mod step 1 fractured, if it played the Fracturing Orb: none, junk on a side (the bone's junk is
   * `flagged-junk`), or a wanted mod (its ids joined). A fractured item takes no second orb and never loses
   * that mod, so step 2 is priced from the same lock, never from the unfractured item.
   */
  readonly frac: 'none' | 'junk-prefix' | 'junk-suffix' | 'flagged-junk' | `target:${string}` | `targets:${string}`;
  /** The wanted mod a liquid emotion crafted on a jewel (its ids joined): while it is on, no emotion can be used. */
  readonly crafted?: string;
  /**
   * A liquid emotion's other mark on a jewel, as the state keeps it (`McState.extra`): 1 and 2, "+1 Suffix / Prefix Modifier
   * allowed", a mod locked for good that opens a slot on the other side; -1 and -2, a crafted mod nobody asked for. Absent
   * without one, and on a note from before 2026-12-30: such an ending was not read at all, so part 2 was priced and drawn from
   * a clean item, though 7 of 10 of a Diamond's part 1 finishes held the +1.
   */
  readonly extra?: 1 | 2 | -1 | -2;
  /**
   * For a wanted position that shares its slot with others (a rolled mod and its essence twin, essenceTwins.ts):
   * those others, by their ids joined. Step 2 is solved holding only the rolled mod, so step 1's essence copy is
   * read there as the rolled one (`fit`). Absent where no slot is shared, and on a note kept before 2026-12-10.
   */
  readonly alts?: Readonly<Record<string, readonly string[]>>;
  /**
   * The side of each mod `alts` names: an ending could hold BOTH copies of one slot (until 2026-12-31 an Essence
   * was taken to land beside the rolled mod of its family, and a note kept from before may say so), and step 2,
   * holding the rolled one, reads the other as junk on this side (`fit`). Absent on a table or note from before
   * 2026-12-10, where such an ending is not found, as before.
   */
  readonly sides?: Readonly<Record<string, 'prefix' | 'suffix'>>;
  /**
   * On a side step 1 asked nothing of: the floors its orbs rolled the junk there at (markovRolls.ts), each with its share.
   * Which mod each junk is, step 1 never says; step 2 reads how often it is one it wants from its own weights (`landedOn`).
   * Absent where there is no such junk, and on a note from before 2026-12-29.
   */
  readonly rolled?: readonly (readonly [number, number])[];
  /** Step 2's wanted mods the item holds below their tier (their ids joined), counted in neither `jp` nor `js` (`landedOn`). */
  readonly under?: readonly string[];
}

const idsKey = (ids: readonly string[]): string => [...ids].sort().join('|');

/**
 * What a table's positions read as, whatever state is asked about: each one's ids joined, and the other wanted mods of its
 * slot (`Ending.alts`; none: empty). Kept, as a whole table is read state by state (`carryRoots`, once per solve of a
 * split's whole plan): worked out afresh for each of 300,000 states, they were most of 4 s of a white Sceptre's step 2.
 */
interface Names { readonly names: readonly string[]; readonly alternatives: readonly (readonly string[])[] }
const namesKept = new WeakMap<RouteTable, Names>();
function namesOf(t: RouteTable): Names {
  let n = namesKept.get(t);
  if (!n) {
    const names = t.positions.map(idsKey);
    const inWay = t.obstacles.prefix | t.obstacles.suffix;
    const alternatives = names.map((_, p) => {
      const others = new Set<string>();
      for (const m of t.slotMasks) if (has(m, p)) names.forEach((o, q) => { if (q !== p && has(m, q) && !has(inWay, q)) others.add(o); });
      return [...others].sort();
    });
    n = { names, alternatives };
    namesKept.set(t, n);
  }
  return n;
}

/**
 * State `i` of a table as an `Ending` (prob 0), or null for a state the other table cannot share.
 *
 * A FINISHED item (`finish`) may hold a low roll beside the mod that fills its slot (an essence's copy): one more mod
 * nobody asked for on its side, junk as `isAccepting` counts it. Only when an ending is read: a state of the table
 * carried into is never found by its low roll, or it would stand in for the one that holds plain junk. `under`: such a
 * state is told apart by it instead (`landedOn`). `bare`: without `alts` and `sides`, which no `signature` reads.
 */
function describe(t: RouteTable, i: number, finish = false, under = false, bare = false): Omit<Ending, 'prob'> | null {
  const s = decodeState(t.keys[i]!);
  if (s.rarity !== 'rare' || (s.blocked !== 0 && !under && (!finish || t.suffixes === undefined))) return null;
  const made = craftedTargetOf(s);
  const extra = s.extra === 1 || s.extra === 2 || s.extra === -1 || s.extra === -2 ? s.extra : undefined;
  if (s.extra && extra === undefined && (made < 0 || has(t.obstacles.prefix | t.obstacles.suffix, made))) return null;
  const { names, alternatives } = namesOf(t);
  const present: string[] = [];
  let { jp, js } = s;
  t.positions.forEach((_, p) => {
    if (!has(s.present, p)) return;
    // A same-family sibling nobody asked for counts as junk on its side, as `isAccepting` counts it.
    if (has(t.obstacles.prefix, p)) jp++;
    else if (has(t.obstacles.suffix, p)) js++;
    else present.push(names[p]!);
  });
  const held = under ? 0 : s.blocked;
  const low = { prefix: held & ~(t.suffixes ?? 0), suffix: held & (t.suffixes ?? 0) };
  jp += popcount(low.prefix);
  js += popcount(low.suffix);
  present.sort();
  const alts: Record<string, readonly string[]> = {};
  const sides: Record<string, 'prefix' | 'suffix'> = {};
  if (!bare && alternatives.some((o) => o.length > 0)) {
    alternatives.forEach((others, p) => {
      if (others.length && (has(s.present, p) || flaggedTarget(s.flagged) === p)) alts[names[p]!] = others;
    });
    if (t.suffixes !== undefined) {
      names.forEach((k, p) => {
        if (alts[k] || Object.values(alts).some((o) => o.includes(k))) sides[k] = has(t.suffixes!, p) ? 'suffix' : 'prefix';
      });
    }
  }
  const ft = flaggedTarget(s.flagged);
  let flag: Ending['flag'] = 'none';
  if (s.flagged === FLAG_JUNK_PREFIX || (ft >= 0 && has(t.obstacles.prefix | low.prefix, ft))) flag = 'junk-prefix';
  else if (s.flagged === FLAG_JUNK_SUFFIX || (ft >= 0 && has(t.obstacles.suffix | low.suffix, ft))) flag = 'junk-suffix';
  else if (ft >= 0) flag = `target:${names[ft]!}`;
  else if (s.flagged !== FLAG_NONE) return null;
  const at = fracturedTarget(s.frac);
  let frac: Ending['frac'] = 'none';
  if (s.frac === FRAC_FLAGGED_JUNK) frac = 'flagged-junk';
  else if (s.frac === FRAC_JUNK_PREFIX || (at >= 0 && has(t.obstacles.prefix | low.prefix, at))) frac = 'junk-prefix';
  else if (s.frac === FRAC_JUNK_SUFFIX || (at >= 0 && has(t.obstacles.suffix | low.suffix, at))) frac = 'junk-suffix';
  // A Bloodforged mod is locked on every item that holds it (only a Bloodvial makes one), so holding it says so already: the
  // next part starts from the item with it locked (`heldMods`), and its states carry no lock of their own.
  else if (at >= 0) frac = t.positions[at]!.every(isBloodforged) ? 'none' : `target:${names[at]!}`;
  // Several wanted mods fractured by one reforge (Forgemarks): each, in position order.
  else if (popcount(lockedTargets(s.frac)) > 1) frac = `targets:${names.filter((_, p) => has(lockedTargets(s.frac), p)).join('&')}`;
  else if (s.frac) return null;
  return { present, jp, js, flag, frac, ...(made >= 0 ? { crafted: names[made]! } : {}), ...(extra !== undefined ? { extra } : {}), ...(Object.keys(alts).length ? { alts } : {}), ...(Object.keys(sides).length ? { sides } : {}), ...(under && s.blocked ? { under: names.filter((_, p) => has(s.blocked, p)).sort() } : {}) };
}

/** A mod id without what sets an essence's copy apart: `Rings/Essence_FireResistance` and `Rings/FireResistance` are one mod. */
const stem = (id: string): string => id.slice(id.lastIndexOf('/') + 1).replace(/^Essence_/, '').replace(/^Local/, '').replace(/Increase$/, '');
/** Whether two positions (their ids joined) are the same mod, rolled and from an essence (essenceTwins.ts). */
const sameMod = (a: string, b: string): boolean => a.split('|').some((x) => b.split('|').some((y) => stem(x) === stem(y) && /\/Essence_/.test(x) !== /\/Essence_/.test(y)));

/** The first of these positions that stands for any okay rolled mod (okayMods.ts), or for a bone's (`carved`). The solver fills them in order. */
function nextOkay(keys: readonly string[], carved = false): string | undefined {
  const nth = (k: string): number => Number(/_(\d+)$/.exec(k)![1]);
  return keys.filter((k) => okaySide(k) !== undefined && /\/Okay_carved_/.test(k) === carved).sort((a, b) => nth(a) - nth(b))[0];
}

/** The wanted positions a table names, by their ids joined: what `fit` reads an ending against. */
const keysOf = new WeakMap<RouteTable, ReadonlySet<string>>();
function positionKeys(t: RouteTable): ReadonlySet<string> {
  let k = keysOf.get(t);
  if (!k) {
    k = new Set(t.positions.flatMap((ids, p) => (has(t.obstacles.prefix, p) || has(t.obstacles.suffix, p) ? [] : [idsKey(ids)])));
    keysOf.set(t, k);
  }
  return k;
}

/**
 * An ending read in another table's words: a wanted mod that table has no position for is read as the one other
 * mod of its slot it does have, or in a group its own rolled copy (`alts`: step 1 finished with an essence's copy, step 2
 * holds the rolled mod). Left as it is where none or more than one fits; then the ending is not found, as before 2026-12-10.
 *
 * A second copy of a mod the item already holds (step 1 finished with the rolled mod AND the essence's) is, in
 * the other table, a mod nobody asked for on its side: junk there, as `isAccepting` counts it. So is a Desecration
 * or a fracture on it. Only where the ending knows that mod's side (`sides`).
 */
export function fit<E extends Omit<Ending, 'prob'>>(e: E, keys: ReadonlySet<string>): E {
  if (!e.alts) return e;
  const taken = new Set(e.present);
  const spare = new Map<string, 'prefix' | 'suffix'>();
  // Each mod read once: a Desecration or fracture on a mod reads as wherever that mod went.
  const read = new Map<string, string>();
  const as = (k: string): string => {
    const was = read.get(k);
    if (was !== undefined) return was;
    const r = readAs(k);
    read.set(k, r);
    return r;
  };
  const readAs = (k: string): string => {
    if (keys.has(k)) return k;
    // In a group ("any 1 of Fire, Cold") the other table names several of the slot's mods: only the rolled copy of this very
    // mod is it. An essence's Fire beside a rolled Fire read as the Cold the item never had, and opened step 2 on it (2026-12-29).
    const known = (e.alts![k] ?? []).filter((a) => keys.has(a));
    const same = known.filter((a) => sameMod(a, k));
    // An okay Essence's mod ("Anything except mods I don't want") fills a slot as any okay mod does: read as the next stand-in.
    const okay = same.length === 0 ? nextOkay(known.filter((a) => !taken.has(a))) : undefined;
    const at = same.length === 1 ? same[0]! : known.length === 1 ? known[0]! : okay;
    if (at === undefined) return k;
    if (!taken.has(at)) { taken.add(at); return at; }
    // Its one counterpart there is already on the item: this copy is a spare.
    const side = e.sides?.[k];
    if (side) spare.set(k, side);
    return k;
  };
  const present = e.present.map(as).filter((k) => !spare.has(k)).sort();
  const junk = (k: string): 'junk-prefix' | 'junk-suffix' => (spare.get(k) === 'prefix' ? 'junk-prefix' : 'junk-suffix');
  let flag: Ending['flag'] = e.flag;
  if (e.flag.startsWith('target:')) { const k = as(e.flag.slice(7)); flag = spare.has(k) ? junk(k) : `target:${k}`; }
  let frac: Ending['frac'] = e.frac;
  if (e.frac.startsWith('target:')) { const k = as(e.frac.slice(7)); frac = spare.has(k) ? junk(k) : `target:${k}`; }
  let { jp, js } = e;
  for (const k of e.present) {
    if (!spare.has(k)) continue;
    if (spare.get(k) === 'prefix') jp++; else js++;
  }
  return { ...e, present, jp, js, flag, frac, ...(e.crafted !== undefined ? { crafted: as(e.crafted) } : {}) };
}

/** The mods an ending's `signature` says are on the item. */
const presentIn = (sig: string): string[] =>
  (/^(.*?)\/\d+\/\d+\/(?:none|junk-prefix|junk-suffix|target:.*)\/(?:none|junk-prefix|junk-suffix|flagged-junk|targets?:.*?)(?:\/crafted:.*?)?(?:\/extra:.*?)?(?:\/under:.*)?$/.exec(sig)?.[1] ?? '').split(',').filter(Boolean);
/** The wanted positions a note's values name (`carryValues` signatures), for `fit` on a step kept as a note. */
const keysOfValues = (values: readonly (readonly [string, number])[]): ReadonlySet<string> => new Set(values.flatMap(([k]) => presentIn(k)));

const signature = (e: Omit<Ending, 'prob'>): string => `${e.present.join(',')}/${e.jp}/${e.js}/${e.flag}/${e.frac}${e.crafted === undefined ? '' : `/crafted:${e.crafted}`}${e.extra === undefined ? '' : `/extra:${e.extra}`}${e.under?.length ? `/under:${e.under.join(',')}` : ''}`;

/**
 * How often the solved plan finishes in each finished state, starting from the table's start.
 *
 * A move that lands back on the start — a start over, or any return to it — begins the same craft again,
 * so that share is dropped and the rest renormalised: where the plan ends does not depend on how many times
 * it began. Endings that read the same are merged. Empty when the walk loses most of its mass (a dead end).
 */
export function endingsOf(t: RouteTable, maxRounds = ROUNDS, starts?: Starts): Ending[] {
  const kept = maxRounds === ROUNDS ? endingsKept.get(starts ?? t) : undefined;
  if (kept) return kept;
  const walk = endingRounds(t, maxRounds, starts);
  let r = walk.next();
  while (!r.done) r = walk.next();
  if (maxRounds === ROUNDS) endingsKept.set(starts ?? t, r.value);
  return r.value;
}

/**
 * Where a step that has one before AND one after it really starts: that first one's endings as states of its own table
 * (`at`). A plan that sockets its rune last (runeLast.ts) has three steps, and its middle one starts and ends where the
 * one before leaves the item, not on the clean Rare it was solved from (2026-12-30). One object per pair of tables
 * (`startsOf`), which what is worked out from there is kept by.
 */
export interface Starts { readonly ends: readonly { readonly prob: number }[]; readonly at: readonly number[] }
const startsKept = new WeakMap<RouteTable, { readonly t1: RouteTable; readonly starts: Starts | null }>();

/** `t2`'s `Starts` after `t1`, whose endings are walked here where they are not known yet. Null where one of them is no state of `t2`'s. */
export function startsOf(t1: RouteTable, t2: RouteTable): Starts | null {
  const was = startsKept.get(t2);
  if (was?.t1 === t1) return was.starts;
  const ends = landedEndings(endingsOf(t1), t2);
  const at = ends.length ? indexEndings(t2, ends) : null;
  const starts = at && at.every((i) => Number.isFinite(t2.value[i]!)) ? { ends, at } : null;
  startsKept.set(t2, { t1, starts });
  return starts;
}

/** How many rounds of the walk at most. */
const ROUNDS = 20_000;
/** Each table's endings (from its own start, or by the `Starts` given), once worked out: a solved table never changes. */
const endingsKept = new WeakMap<RouteTable | Starts, Ending[]>();
/** Rounds between pauses: a few milliseconds of work on the biggest tables. */
const ROUNDS_PER_PAUSE = 4;

/**
 * How many moves `knownEndings` walks before it gives up, a few milliseconds of work. Counted over every round, not
 * once: a table's size says little, as a small one can take thousands of rounds (a white Greatsword's step 1, under
 * the old limit of 200,000 moves in the table, froze the page for 5 s, 2026-12-27).
 */
export const AT_ONCE_MOVES = 2_000_000;
/** Tables found too long to walk at once: not tried again on every draw. */
const tooLong = new WeakSet<RouteTable | Starts>();

/** The endings if they are known already, or quick to work out; else undefined (`endingsOnce` works them out in turns). */
export function knownEndings(t: RouteTable, starts?: Starts): Ending[] | undefined {
  const by = starts ?? t;
  const kept = endingsKept.get(by);
  if (kept || tooLong.has(by)) return kept;
  const walk = endingRounds(t, ROUNDS, starts);
  let r = walk.next();
  while (!r.done) {
    if (r.value > AT_ONCE_MOVES) { tooLong.add(by); return undefined; }
    r = walk.next();
  }
  endingsKept.set(by, r.value);
  return r.value;
}

/**
 * Wait for the next task: the page gets to draw and answer clicks in between. Through a MessageChannel rather than
 * `setTimeout`, which Chrome slows to once a second, then once a minute, in a tab left in the background (2026-12-09:
 * the chime that says a craft is worked out is meant to reach a player in the game window, and it waits for this walk).
 */
export function nextTask(): Promise<void> {
  if (typeof MessageChannel === 'undefined') return new Promise((ok) => setTimeout(ok, 0));
  return new Promise((ok) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); ok(); };
    c.port2.postMessage(null);
  });
}

/**
 * `endingsOf`, worked out a few rounds at a time so the page keeps answering: on a white Quarterstaff with
 * seven T1 mods it took 49 s, all of it a frozen page (2026-11-19). The same rounds in the same order, so the
 * same endings. Undefined if `keepGoing` turns false first.
 */
export async function endingsInTurns(t: RouteTable, keepGoing: () => boolean, sliceMillis = 30, starts?: Starts): Promise<Ending[] | undefined> {
  const kept = endingsKept.get(starts ?? t);
  if (kept) return kept;
  const walk = endingRounds(t, ROUNDS, starts);
  let r = walk.next();
  let since = performance.now();
  while (!r.done) {
    if (performance.now() - since > sliceMillis) {
      await nextTask();
      if (!keepGoing()) return undefined;
      since = performance.now();
    }
    r = walk.next();
  }
  endingsKept.set(starts ?? t, r.value);
  return r.value;
}

/** Endings being worked out now, so a table is walked once however many ask for it. */
const inTurns = new WeakMap<RouteTable | Starts, Promise<Ending[] | undefined>>();

/** `endingsInTurns`, sharing the walk another caller has under way; if that caller stops, this one walks on its own. */
export async function endingsOnce(t: RouteTable, keepGoing: () => boolean, starts?: Starts): Promise<Ending[] | undefined> {
  const by = starts ?? t;
  const other = inTurns.get(by);
  if (other) return (await other) ?? (keepGoing() ? endingsOnce(t, keepGoing, starts) : undefined);
  const mine = endingsInTurns(t, keepGoing, undefined, starts).finally(() => inTurns.delete(by));
  inTurns.set(by, mine);
  return mine;
}

/** The walk itself. Yields, every few rounds, how many moves it has walked so far. */
function* endingRounds(t: RouteTable, maxRounds: number, starts?: Starts): Generator<number, Ending[], void> {
  const start = t.restartIdx;
  // Each round's live states as a list in the order they were first reached, with their mass in an array:
  // the same sums in the same order as a map, without a map's cost (a held Quarterstaff's plan froze the page).
  const n = t.goal.length;
  let mass = new Float64Array(n);
  let next = new Float64Array(n);
  let live: number[] = [start];
  const seen = new Uint8Array(n);
  const floors = junkFloors(t);
  const absorbed = new Map<number, number>();
  if (!starts) mass[start] = 1;
  else {
    starts.at.forEach((i, k) => { mass[i]! += starts.ends[k]!.prob; });
    live = [];
    // An item the step before leaves finished already is an ending as it stands.
    for (const i of new Set(starts.at)) if (t.goal[i] === 1) absorbed.set(i, mass[i]!); else live.push(i);
  }
  // From other items than its start, only a start over begins the craft again: one that comes to look like the start goes on.
  const begins = (i: number): boolean => !starts || t.actions[t.act[i]!]?.currency === 'restart';
  let restarted = 0;
  let walked = 0;
  for (let round = 0; round < maxRounds && live.length > 0; round++) {
    if (round % ROUNDS_PER_PAUSE === 0) yield walked;
    const reached: number[] = [];
    let moved = 0;
    for (const i of live) {
      const p = mass[i]!;
      floors?.from(i, p);
      walked += t.outStart[i + 1]! - t.outStart[i]!;
      for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++) {
        const to = t.outTo[j]!;
        const q = p * t.outProb[j]!;
        if (to === start && begins(i)) { restarted += q; continue; }
        floors?.to(to, q, t.goal[to] === 1 || seen[to] === 1);
        if (t.goal[to] === 1) absorbed.set(to, (absorbed.get(to) ?? 0) + q);
        else {
          if (seen[to] === 0) { seen[to] = 1; reached.push(to); next[to] = 0; }
          next[to] = next[to]! + q;
          moved += q;
        }
      }
    }
    for (const i of reached) seen[i] = 0;
    floors?.next();
    [mass, next] = [next, mass];
    live = reached;
    if (moved < 1e-12) break;
  }
  let total = 0;
  for (const p of absorbed.values()) total += p;
  // What never finished nor began again ran into a dead end (or the round limit): too much, and give up.
  if (total < 0.5 * (1 - restarted)) return [];
  const merged = new Map<string, Ending>();
  for (const [i, p] of absorbed) {
    const d = describe(t, i, true);
    if (!d) return [];
    const k = signature(d);
    const was = merged.get(k);
    const rolled = blend(was?.rolled, was?.prob ?? 0, floors?.at(i, p), p / total);
    merged.set(k, { ...d, prob: (was?.prob ?? 0) + p / total, ...(rolled ? { rolled } : {}) });
  }
  return [...merged.values()].sort((a, b) => b.prob - a.prob);
}

/**
 * Every state of a step-2 table one of step 1's endings could be found at (`indexEndings`): a Rare with exactly
 * the wanted mods the table's own start holds — the mods step 1 made — and any junk, flag or level. A table cut
 * down to its plan's route (markovRoutePrune.ts) keeps these as roots, so carrying step 1 into it finds the
 * same states, at the same values, as in the whole table. Empty for a start that holds no wanted mod (step 1
 * itself, or any craft from a white base), which nothing is carried into.
 *
 * Of a slot of several mods ("any 1 of these three") the start names some, where step 1 may land any of them, or
 * more than it needs: every such item is a root. Only the start's own were until 2026-12-24, so step 1 could not be
 * carried into a plan served by the solve server, and the craft read another cost than on the page that solved it.
 */
export function carryRoots(t: RouteTable): number[] {
  const roots = plainRoots(t);
  // …and the same items with the junk on the side step 1 ignored read as mods this step wants (`landedOn`).
  const read = readerOf(t);
  const out = new Set(roots);
  const { of } = spelledAlike(t);
  const kinds = new Set<number>();
  if (read.lands) for (const i of roots) {
    // Roots of one kind read as one item, which lands on the same states.
    if (kinds.has(of[i]!)) continue;
    kinds.add(of[i]!);
    for (const { item } of landedOn(read, describe(t, i)!, EVERY_ROLL)) out.add(stateOf(t, item)!);
  }
  return out.size > roots.length ? [...out].sort((x, y) => x - y) : roots;
}

function plainRoots(t: RouteTable): number[] {
  const mine = describe(t, t.restartIdx);
  if (!mine || mine.present.length === 0) return [];
  // Each wanted position's slot, by its ids joined, and whether others share it.
  const slot = new Map<string, { readonly id: number; readonly shared: boolean }>();
  t.positions.forEach((ids, p) => {
    const m = t.slotMasks.findIndex((mask) => has(mask, p) && popcount(mask) > 1);
    slot.set(idsKey(ids), m < 0 ? { id: -1 - p, shared: false } : { id: m, shared: true });
  });
  const count = (present: readonly string[]): Map<number, number> => {
    const n = new Map<number, number>();
    for (const k of present) { const { id } = slot.get(k)!; n.set(id, (n.get(id) ?? 0) + 1); }
    return n;
  };
  const shared = new Set([...slot.values()].filter((x) => x.shared).map((x) => x.id));
  const want = count(mine.present);
  const out: number[] = [];
  const { first, of } = spelledAlike(t);
  const fits = first.map((i) => {
    const d = describe(t, i, false, false, true);
    if (!d) return false;
    const n = count(d.present);
    return n.size === want.size && [...want].every(([id, k]) => (shared.has(id) ? (n.get(id) ?? 0) >= k : n.get(id) === k));
  });
  for (let i = 0; i < of.length; i++) if (fits[of[i]!]) out.push(i);
  return out;
}

/** Each ending's state in step 2's table (its index), or null when any of them is not a state there. */
export function indexEndings(t: RouteTable, endings: readonly Ending[]): number[] | null {
  const keys = positionKeys(t);
  // The mods of a group this table keeps as one are under one name in it: a Cold and a Lightning Resistance, where it only has
  // Cold and Fire. Unread, one such ending in a hundred left part 2 at the cost of a clean item (2026-12-29).
  const groups = foldedIn(t);
  const sigs = endings.map((e) => { const f = fit(e, keys); return [f, ...spellings(f, groups)].map(signature); });
  const states = statesOf(t);
  const out = sigs.map((ks) => ks.map((k) => states.get(k)).find((i) => i !== undefined) ?? -1);
  return out.some((i) => i < 0) ? null : out;
}

/** How many mods a finished item holds on each side that are not wanted ones (as `Ending` counts them). */
export interface Junk {
  readonly jp: number; readonly js: number;
  /** The finished state itself, where the move's finishes hold different wanted mods (realFinish.ts). */
  readonly end?: string;
  /** Which of those are wanted mods of the next part below their tier: known from the item itself (the overlay's copies). */
  readonly low?: readonly string[];
}

/** Between the ids of several of step 2's mods the finished item already holds (`carriedIndex`'s `yours`): no id has one. */
export const AND = '\n';

/**
 * A table's states told apart by all but the levels of their junk (`lo`), which `describe` never reads: the first state of
 * each kind, and each state's kind. With the Omen of Whittling most states differ in those levels alone, so a table is
 * described kind by kind.
 */
interface Alike { readonly first: readonly number[]; readonly of: Int32Array }
const alikeKept = new WeakMap<RouteTable, Alike>();
function spelledAlike(t: RouteTable): Alike {
  let a = alikeKept.get(t);
  if (!a) {
    const kinds = new Map<string, number>();
    const first: number[] = [];
    const of = new Int32Array(t.keys.length);
    t.keys.forEach((k, i) => {
      const tilde = k.indexOf('~');
      const bar = tilde < 0 ? -1 : k.indexOf('|', tilde);
      const kind = tilde < 0 ? k : k.slice(0, tilde) + (bar < 0 ? '' : k.slice(bar));
      let j = kinds.get(kind);
      if (j === undefined) { j = first.length; first.push(i); kinds.set(kind, j); }
      of[i] = j;
    });
    a = { first, of };
    alikeKept.set(t, a);
  }
  return a;
}

/** Each table's states by the ending they read as, the first state of each (as `indexEndings` finds it). */
const bySignature = new WeakMap<RouteTable, Map<string, number>>();
function statesOf(t: RouteTable): Map<string, number> {
  let index = bySignature.get(t);
  if (!index) {
    index = new Map();
    for (const i of spelledAlike(t).first) {
      const e = describe(t, i, false, true, true);
      if (!e) continue;
      const k = signature(e);
      if (!index.has(k)) index.set(k, i);
    }
    bySignature.set(t, index);
  }
  return index;
}
/** The state of `t` that holds the item `d`, in the table's own names. */
function stateOf(t: RouteTable, d: Omit<Ending, 'prob'>): number | undefined {
  const index = statesOf(t);
  return [d, ...spellings(d, foldedIn(t))].map((x) => index.get(signature(x))).find((i) => i !== undefined);
}
/** Each table's states by key. */
const byKey = new WeakMap<RouteTable, Map<string, number>>();

/**
 * Where step 2's table holds the item a step-1 card finishes as, so "Go on to goal N" can open step 2's plan on
 * the item the player really holds, not on step 1's most likely ending (a player's report, 2026-12-10: a 1.9%
 * finish with no suffixes linked to a step 2 that started with three junk suffixes).
 *
 * `shown`: the junk on each side of the finish the card's result draws, which of the move's finishes to read.
 * `yours`: a wanted mod of step 2 that is one of those junk mods (`taking`), or several, joined with `AND`.
 * `exact`: only a finish with that much junk will do, never the likeliest in its place.
 * `key` is the step-1 state whose move finishes the step: the drawn route folds every finished item onto one
 * goal (markovRoute.ts `canonical`), so the finish itself is read here, from that state's own move: its likeliest
 * outcome that finishes. A finished state's own key is read as it is.
 *
 * `undefined` when `key` is not a state of `t1` (another plan's step 1); `null` when it is, but its finish is
 * not a state of `t2` or the move does not finish.
 */
export function carriedIndex(t1: RouteTable, key: string, t2: RouteTable, yours?: string, shown?: Junk, exact = false): number | null | undefined {
  let keys = byKey.get(t1);
  if (!keys) { keys = new Map(t1.keys.map((k, i) => [k, i])); byKey.set(t1, keys); }
  const from = keys.get(key);
  if (from === undefined) return undefined;
  let end = t1.goal[from] === 1 ? from : -1;
  let best = 0;
  if (end < 0) {
    // The finish the card's result shows, where the move can finish more ways than one (a Perfect Essence taking a
    // prefix or a suffix off): the likeliest one with that much junk on each side, else the likeliest of all.
    const fits = (to: number) => { if (shown?.end !== undefined) return t1.keys[to] === shown.end; const e = shown && describe(t1, to, true); return !shown || (!!e && e.jp === shown.jp && e.js === shown.js); };
    for (const pass of shown ? (exact ? [true] : [true, false]) : [false]) {
      const lands = foldedOutcomes(t1, from);
      lands.to.forEach((to, j) => {
        if (t1.goal[to] === 1 && (!pass || fits(to)) && lands.prob[j]! > best) { best = lands.prob[j]!; end = to; }
      });
      if (end >= 0) break;
    }
  }
  if (end < 0) return null;
  const found = describe(t1, end, true);
  const d = found && yours !== undefined ? yours.split(AND).reduce<Omit<Ending, 'prob'> | null>((x, id) => x && taking(x, id, t2), found) : found;
  if (!d) return null;
  // A mod step 2 wants, below its tier: it blocks the one asked for, so step 2 may play another orb than on plain junk. Not a state
  // of step 2's, it is read as that junk, as every ending is.
  const low = (shown?.low ?? []).reduce<Omit<Ending, 'prob'> | null>((x, id) => x && takingLow(x, id, t2), d);
  const at = low && low !== d ? stateOf(t2, fit(low, positionKeys(t2))) : undefined;
  return at ?? stateOf(t2, fit(d, positionKeys(t2))) ?? null;
}

/** Per table, the mods of a group it keeps as one (`foldedIn`). */
const foldedKept = new WeakMap<RouteTable, readonly (readonly string[])[]>();
/**
 * The mods of one slot, by `idsKey`, no state of the table tells apart: one is never further on than another. The solver keeps
 * such mods under one name ("any 2 of Fire, Cold, Lightning", markovSymmetry.ts), so no state holds the Lightning alone.
 */
function foldedIn(t: RouteTable): readonly (readonly string[])[] {
  const was = foldedKept.get(t);
  if (was) return was;
  const inWay = t.obstacles.prefix | t.obstacles.suffix;
  const pairs = t.slotMasks.flatMap((mask) => {
    const ps = t.positions.flatMap((_, p) => (has(mask, p) && !has(inWay, p) ? [p] : []));
    return ps.flatMap((a, i) => ps.slice(i + 1).filter((b) => has(t.suffixes ?? 0, a) === has(t.suffixes ?? 0, b)).map((b) => ({ a, b, up: false, down: false })));
  });
  for (const k of pairs.length ? t.keys : []) {
    const s = decodeState(k);
    const on = (p: number): number => (has(s.present, p) ? 2 : has(s.blocked, p) ? 1 : 0);
    for (const x of pairs) { const d = on(x.a) - on(x.b); if (d > 0) x.up = true; else if (d < 0) x.down = true; }
  }
  const out = joined(pairs.flatMap(({ a, b, up, down }) => (up === down ? [] : [[idsKey(t.positions[a]!), idsKey(t.positions[b]!)] as const])));
  foldedKept.set(t, out);
  return out;
}

/** Pairs that share a mod, as the groups they make. */
function joined(pairs: readonly (readonly [string, string])[]): string[][] {
  const out: string[][] = [];
  for (const [x, y] of pairs) {
    const into = out.find((c) => c.includes(x) || c.includes(y));
    if (into) into.push(...[x, y].filter((z) => !into.includes(z))); else out.push([x, y]);
  }
  return out;
}

/** `foldedIn` for a step kept as a note: its values name the items, and the endings which mods share a slot (`alts`). */
function foldedInValues(values: readonly (readonly [string, number])[], ends: readonly Ending[]): string[][] {
  const names = keysOfValues(values);
  const sides: Record<string, 'prefix' | 'suffix'> = Object.fromEntries(ends.flatMap((e) => Object.entries(e.sides ?? {})));
  const seen = new Set<string>();
  const pairs = ends.flatMap((e) => Object.entries(e.alts ?? {}).flatMap(([x, others]) => others.flatMap((y): [string, string][] => {
    const [a, b] = x < y ? [x, y] : [y, x];
    if (!names.has(a) || !names.has(b) || sides[a] !== sides[b] || seen.has(`${a} ${b}`)) return [];
    seen.add(`${a} ${b}`);
    return [[a, b]];
  })));
  if (!pairs.length) return [];
  const held = values.map(([k]) => new Set(presentIn(k)));
  return joined(pairs.filter(([a, b]) => { let up = false, down = false; for (const h of held) { if (h.has(a) && !h.has(b)) up = true; else if (h.has(b) && !h.has(a)) down = true; } return up !== down; }));
}

/** The same item with each mod of such a group under the others' names. */
function spellings<E extends Omit<Ending, 'prob'>>(e: E, groups: readonly (readonly string[])[]): E[] {
  let out = [e];
  for (const g of groups) {
    // A low roll goes by the group's name too: a sceptre's low Attack Speed, where the table only has a low Cast Speed, was
    // counted as junk in nobody's way (2026-12-30).
    const low = g.filter((k) => e.under?.includes(k) && !e.present.includes(k));
    const on = [...g.filter((k) => e.present.includes(k)), ...low];
    if (on.length === 0 || (on.length === g.length && (low.length === 0 || low.length === g.length))) continue;
    // Every way to name the ones it holds: a few mods at most.
    const ways = on.reduce<string[][]>((acc) => acc.flatMap((w) => g.filter((k) => !w.includes(k)).map((k) => [...w, k])), [[]]);
    out = out.flatMap((x) => ways.map((w) => {
      const as = (k: string): string => { const i = on.indexOf(k); return i < 0 ? k : w[i]!; };
      const mark = (m: string): string => (m.startsWith('target:') ? `target:${as(m.slice(7))}` : m);
      return { ...x, present: x.present.map(as).sort(), ...(x.under ? { under: x.under.map(as).sort() } : {}), flag: mark(x.flag) as Ending['flag'], frac: mark(x.frac) as Ending['frac'], ...(x.crafted !== undefined ? { crafted: as(x.crafted) } : {}) };
    }));
  }
  return out;
}

/**
 * A finished step-1 item with one of its junk mods read as a wanted mod of step 2 (`modId`, one of its tiers): step 1
 * aims for one side and calls what lands on the other "for step 2", and the player may tell the page that mod is one
 * of theirs (LevelLadder.tsx `yoursToo`). A plain mod of that side is read as it, else its desecrated one (the mark
 * then on the wanted mod). Null where step 2 has no wanted position for the mod, it is already on the item, or the
 * side holds no such mod (only a fractured one, which no plan keeps).
 */
export function taking(d: Omit<Ending, 'prob'>, modId: string, t2: RouteTable): Omit<Ending, 'prob'> | null {
  if (t2.suffixes === undefined) return null;
  const okay = okaySide(modId);
  const junk = (side: 'prefix' | 'suffix'): { bone: boolean; plain: number } => {
    const bone = d.flag === `junk-${side}`;
    return { bone, plain: (side === 'suffix' ? d.js : d.jp) - (bone ? 1 : 0) - (d.frac === `junk-${side}` ? 1 : 0) };
  };
  // Any okay mod: the first stand-in the item does not hold, a bone's where the bone's mod is all there is.
  const id = okay ? nextOkay([...positionKeys(t2)].filter((x) => okaySide(x) === okay && !d.present.includes(x)), junk(okay).plain < 1) : modId;
  const p = t2.positions.findIndex((ids, q) => id !== undefined && ids.includes(id) && !has(t2.obstacles.prefix, q) && !has(t2.obstacles.suffix, q));
  if (p < 0) return null;
  const k = idsKey(t2.positions[p]!);
  if (d.present.includes(k)) return null;
  const side = has(t2.suffixes, p) ? 'suffix' : 'prefix';
  const { bone, plain } = junk(side);
  // The plain mod first; else the side's one desecrated mod is it (a bone can land a wanted mod), the mark moving with it.
  if (plain < 1 && !bone) return null;
  return {
    ...d, present: [...d.present, k].sort(),
    jp: side === 'prefix' ? d.jp - 1 : d.jp, js: side === 'suffix' ? d.js - 1 : d.js,
    ...(plain < 1 ? { flag: `target:${k}` as const } : {}),
  };
}

/** The same for one of them below the tier step 2 asks for (`Ending.under`). Null too where the bone made it. */
function takingLow(d: Omit<Ending, 'prob'>, modId: string, t2: RouteTable): Omit<Ending, 'prob'> | null {
  const x = taking(d, modId, t2);
  const k = x?.present.find((p) => !d.present.includes(p));
  return x && k !== undefined && x.flag === d.flag ? { ...x, present: d.present, under: [...(d.under ?? []), k].sort() } : null;
}

/**
 * A route that reaches the finished item, or null. A route drawn from one of step 1's endings can stop short:
 * past a Fracturing Orb a split solve keeps only the outcomes its own start reaches (markovSplit.ts, step 5),
 * so from another item the route ends at the fracture and the page has no steps to draw from it.
 */
export function drawable<R extends { readonly nodes: readonly { readonly isGoal: boolean }[] }>(r: R | null): R | null {
  return r && r.nodes.some((n) => n.isGoal) ? r : null;
}

/**
 * How many moves `playsShift` walks, at most (a tenth of a second or two): what is still on its way then leaves at the pace of
 * the last SHIFT_WINDOW rounds, and is counted from that. Until 2026-12-30 a longer walk was given up, and the bill stood as
 * played from the clean start: a Lapis Amulet's part 2 listed 8,660 ex of orbs for a cost of 10,402.
 */
const SHIFT_MOVES = 6_000_000;
const SHIFT_WINDOW = 12;
/** Rounds before that pace is one to count by, and the moves past which a table too big for as many is given up. */
const SETTLED = 4 * SHIFT_WINDOW;
const SHIFT_STOP = 25_000_000;

/**
 * How much more (or less) often each move is played, per finished craft, when step 2 starts from step 1's real endings
 * (`at`, each ending's state in the table, by its chance) instead of the table's own clean start: what the played-out
 * bill, played from the clean start, is off by. Exact: the difference of the two starts is
 * walked through the plan, a start over going to the clean start as the solve prices it. Where one leads back to step 1's
 * endings instead (`chance`: how often a try from them starts over, trueRestart.ts), each of those start overs is off by the
 * same once more, 1 / (1 - chance) of it in all. Undefined where a table is too big to walk (SHIFT_STOP), or a move is behind Hinekora's Lock (its bill is split in two).
 */
export function playsShift(t: RouteTable, endings: readonly { readonly prob: number }[], at: readonly number[], chance = 0, most = SHIFT_MOVES): { readonly action: McAction; readonly count: number }[] | undefined {
  return shiftFrom(t, endings, at, chance, most)?.moves;
}

/**
 * `playsShift`, and what the finished items themselves cost more (or less): the Flux a plan may finish with, which is no move.
 * `plain`: what a move costs without its Omen of Abyssal Echoes. With it, a bone's `echoes` is what the omens it uses cost more (or
 * less): how often an offer is thrown back differs from item to item, so it can't be read off how often the bone is played.
 */
export function shiftFrom(t: RouteTable, endings: readonly { readonly prob: number }[], at: readonly number[], chance = 0, most = SHIFT_MOVES, plain?: (a: McAction) => number): { readonly moves: { readonly action: McAction; readonly count: number; readonly echoes?: number }[]; readonly finish: number } | undefined {
  let finish = 0;
  // Flat arrays and the states that hold something, not maps: a big step 2 walks tens of millions of moves here.
  const size = t.keys.length;
  let mass = new Float64Array(size);
  let next = new Float64Array(size);
  const held = new Uint8Array(size);
  let live: number[] = [];
  const put = (into: Float64Array, list: number[], i: number, p: number): void => {
    if (!held[i]) { held[i] = 1; list.push(i); }
    into[i]! += p;
  };
  put(mass, live, t.restartIdx, -1);
  endings.forEach((e, k) => put(mass, live, at[k]!, e.prob));
  const plays = new Map<number, number>();
  // A bone on a full item uses its Omen of Abyssal Echoes in its second half: counted as the bill names it.
  const echoed = new Map<number, number>();
  /** Where a state's move is counted: 1 with the bill's moves, 2 with the echoed ones, 3 nowhere (the second half of a bone on a full item is the same bone). */
  const kind = new Uint8Array(size);
  /** What the omens used cost, by move, as `plays` and `echoed` count them; and the bone each second half belongs to. */
  const playsOmen = new Map<number, number>();
  const echoedOmen = new Map<number, number>();
  const bone = new Map<number, number>();
  const plainOf = t.actions.map((a) => (plain && a.currency === 'desecrate' && a.echoes ? plain(a) : undefined));
  const pairs = [[plays, 'plays'], [echoed, 'echoed'], [playsOmen, 'playsOmen'], [echoedOmen, 'echoedOmen']] as const;
  const done = () => {
    const tries = 1 / (1 - chance);
    const omen = (of: Map<number, number>, a: number) => (of.has(a) ? { echoes: of.get(a)! * tries } : {});
    return { finish: finish * tries, moves: [...[...plays].map(([a, count]) => ({ action: t.actions[a]!, count: count * tries, ...omen(playsOmen, a) })),
      ...[...echoed].map(([a, count]) => ({ action: { ...t.actions[a]!, echoes: true } as McAction, count: count * tries, ...omen(echoedOmen, a) }))] };
  };
  let was: { left: number; finish: number } & Record<(typeof pairs)[number][1], Map<number, number>> | undefined;
  for (let walked = 0, round = 0; ; round++) {
    let left = 0;
    const reached: number[] = [];
    for (const i of live) held[i] = 0;
    for (const i of live) {
      const p = mass[i]!;
      mass[i] = 0;
      const a = t.act[i]!;
      if (t.goal[i] === 1) finish += p * t.value[i]!;
      if (p === 0 || a < 0) continue;
      const move = t.actions[a]!;
      if (move.currency === 'lock') return undefined;
      if (kind[i] === 0) kind[i] = isPend(t.keys[i]!) ? 3 : move.currency === 'desecrate' && move.over !== undefined && foldedOutcomes(t, i).echoes ? 2 : 1;
      if (kind[i] !== 3) {
        const into = kind[i] === 2 ? echoed : plays;
        into.set(a, (into.get(a) ?? 0) + p);
        if (kind[i] === 1 && plainOf[a] !== undefined) playsOmen.set(a, (playsOmen.get(a) ?? 0) + p * (t.actCost[i]! - plainOf[a]));
      } else if (plain && bone.has(i)) {
        // The second half is paid for with the first: what it costs is its omens.
        echoedOmen.set(bone.get(i)!, (echoedOmen.get(bone.get(i)!) ?? 0) + p * t.actCost[i]!);
      }
      const end = t.outStart[i + 1]!;
      if (kind[i] === 2) for (let j = t.outStart[i]!; j < end; j++) bone.set(t.outTo[j]!, a);
      walked += end - t.outStart[i]!;
      for (let j = t.outStart[i]!; j < end; j++) put(next, reached, t.outTo[j]!, p * t.outProb[j]!);
    }
    for (const i of reached) if (t.goal[i] !== 1) left += Math.abs(next[i]!);
    if (left < 1e-6) {
      for (const i of reached) if (t.goal[i] === 1) finish += next[i]! * t.value[i]!;
      return done();
    }
    if (round % SHIFT_WINDOW === 0) {
      if (walked > most && was && round >= SETTLED) {
        const pace = left / was.left;
        if (!(pace < 1)) return undefined;
        const more = pace / (1 - pace);
        for (const [now, name] of pairs) for (const [a, n] of now) now.set(a, n + (n - (was[name].get(a) ?? 0)) * more);
        finish += (finish - was.finish) * more;
        return done();
      }
      if (walked > SHIFT_STOP) return undefined;
      was = { left, finish, plays: new Map(plays), echoed: new Map(echoed), playsOmen: new Map(playsOmen), echoedOmen: new Map(echoedOmen) };
    }
    [mass, next] = [next, mass];
    live = reached;
  }
}

// ── The carried cost, the same sum wherever it is worked out ─────────────────────────────────────────────────
//
// The page shows a split craft's step 2 carried (SimpleApp `carryOver`); the recipe library's cards, a shared
// link's preview and the recipes file add a plan up in tools/recipes/fillCore.mjs `cheapestWay`. Until 2026-12-05
// that one added step 2 from the clean Rare, so a library card could read well under the plan it opened (a Lapis
// Amulet, Tier 1 to 4: 1.85 div on the card, 2.2 div on the plan). Both now read the carried cost from here.
//
// The solve server keeps only an answer's note for a recipe's price, never its table (tens of megabytes on a big
// step), so a note carries what this needs: a step 1's `endings` and a step 2's `carryValues`. The same numbers
// as the tables give: `endingsOf` walks the same rounds, and `carryValues` holds the state `indexEndings` would
// find for any ending it can find in a table cut to its route (routeOnly.ts keeps `carryRoots`).

/** The Flux a step may finish with, as far as carrying it reads it (EngineMarkovResult `flux`). */
export interface StepFlux { readonly price: number; readonly wanted: string; readonly members: readonly string[]; readonly kept?: readonly string[] }

/**
 * What step 1 paid at this ending for a Flux the player does not use there. A step 1 that ends on Cold for a wanted Fire
 * pays the Flux as its finish; a step 2 whose table holds the Cold goes on with it, the Flux after its own mods, and pays
 * for it there. Counted once (the maintainer's rule, 2026-12-05): this comes off step 2's cost from that ending. 0 where
 * step 2 reads the Cold as the Fire (`fit`: its table has no Cold), so step 1's Flux is the only one.
 */
function fluxPaidTwice(e: Omit<Ending, 'prob'>, keys: ReadonlySet<string>, flux: StepFlux | undefined): number {
  // The held item's own Essence copy of it (`kept`) is the wanted resistance too: step 1 paid no Flux there.
  if (!flux || [flux.wanted, ...(flux.kept ?? [])].some((k) => e.present.includes(k))) return 0;
  const { present } = fit(e, keys);
  return !present.includes(flux.wanted) && present.some((k) => flux.members.includes(k)) ? flux.price : 0;
}

/** Step 2's cost from each of step 1's endings (`at`, its states in step 2's table), a Flux of both counted once. */
export function carriedValues(t2: RouteTable, ends: readonly Ending[], at: readonly number[], flux: StepFlux | undefined): number[] {
  const keys = positionKeys(t2);
  return at.map((i, k) => t2.value[i]! - fluxPaidTwice(ends[k]!, keys, flux));
}

/**
 * The mods a step wants on the side the step before it ignored, and how often a roll is each (markovRolls.ts): whatever that
 * step left there is junk in its plan, and may be one of these.
 */
export interface Lands {
  readonly side: 'prefix' | 'suffix';
  readonly floors: readonly number[];
  /** Each such mod (its ids joined): by floor, how often a roll is it, and how often its family below the wanted tier. */
  readonly mods: readonly { readonly key: string; readonly hit: readonly number[]; readonly low: readonly number[] }[];
  /** "Anything except mods I don't want" (okayMods.ts): the stand-ins for any okay mod, and by floor how often a roll is one. */
  readonly okay?: { readonly keys: readonly string[]; readonly hit: readonly number[] };
  /** By floor, how much of its side's rolls one mod it does not want takes out, and two (`SideRolls.takes`). Absent on a note from before 2026-12-30. */
  readonly takes?: readonly (readonly number[])[] | undefined;
  /** The mods the table keeps under one name (`foldedIn`). */
  readonly groups: readonly (readonly string[])[];
}
/** A step 2 as carrying reads it, from its table or its note: its cost from an item, undefined where it has none. */
interface Reader {
  readonly value: (d: Omit<Ending, 'prob'>) => number | undefined; readonly keys: ReadonlySet<string>; readonly lands: Lands | undefined;
  /** Where its plan starts over: how often it does from an item, and what the clean item it was priced to lead to costs (trueRestart.ts). */
  readonly over?: { readonly clean: number; readonly chance: (d: Omit<Ending, 'prob'>) => number | undefined } | undefined;
}

/** The slots this table's own start holds nothing of, where they are all on one side. */
function landsOf(t: RouteTable): Lands | undefined {
  if (!t.rolls || t.suffixes === undefined) return undefined;
  const held = decodeState(t.keys[t.restartIdx]!).present;
  const inWay = t.obstacles.prefix | t.obstacles.suffix;
  const open = t.positions.flatMap((ids, p) => (has(held | inWay, p) || t.slotMasks.some((m) => has(m, p) && (m & held) !== 0) || /\/Okay_carved_/.test(ids[0]!) ? [] : [p]));
  const suffixes = open.filter((p) => has(t.suffixes!, p)).length;
  if (open.length === 0 || (suffixes > 0 && suffixes < open.length)) return undefined;
  const of = (p: number, by: readonly (readonly number[])[]): number[] => by.map((x) => x[p]!);
  const okay = open.filter((p) => okaySide(t.positions[p]![0]!) !== undefined);
  return {
    side: suffixes ? 'suffix' : 'prefix', floors: t.rolls.floors, groups: foldedIn(t), ...(t.rolls.takes ? { takes: t.rolls.takes[suffixes ? 'suffix' : 'prefix'] } : {}),
    mods: open.filter((p) => !okay.includes(p)).map((p) => ({ key: idsKey(t.positions[p]!), hit: of(p, t.rolls!.hit), low: of(p, t.rolls!.low) })),
    ...(okay.length ? { okay: { keys: okay.map((p) => idsKey(t.positions[p]!)), hit: t.rolls.hit.map((x) => okay.reduce((a, p) => a + x[p]!, 0)) } } : {}),
  };
}

const readers = new WeakMap<RouteTable, Reader>();
function readerOf(t: RouteTable): Reader {
  let r = readers.get(t);
  if (!r) {
    const at = <T>(d: Omit<Ending, 'prob'>, of: (i: number) => T): T | undefined => { const i = stateOf(t, d); return i === undefined ? undefined : of(i); };
    r = { value: (d) => at(d, (i) => t.value[i]!), keys: positionKeys(t), lands: landsOf(t),
      ...(startsOver(t) ? { over: { clean: t.value[t.restartIdx]!, chance: (d) => at(d, (i) => overOf(t)[i]!) } } : {}) };
    readers.set(t, r);
  }
  return r;
}

/** Junk rolled at every floor at once: what a table must keep a state for, however step 1 rolled (`carryRoots`). */
const EVERY_ROLL = 'every';

/**
 * The items `d` (in the reader's names) really is, and how often each, the junk on the side step 1 ignored rolled as `rolled`
 * says: now and then one of those mods is one this step wants, or its family below the wanted tier. All of it read as junk,
 * gloves asking for Life after two suffixes were said to cost 4,072 ex for part 2 and took 3,734 played out (2026-12-29). A
 * mod that would make an item this step has no cost for stays junk. Empty where there is nothing to read.
 */
function landedOn(r: Reader, d: Omit<Ending, 'prob'>, rolled: Ending['rolled'] | typeof EVERY_ROLL): { readonly item: Omit<Ending, 'prob'>; readonly prob: number }[] {
  const { lands } = r;
  if (!lands || !rolled) return [];
  const { side, floors, mods, okay, takes } = lands;
  // Not the bone's mod, nor the one a Fracturing Orb locked: each has its own mark.
  const n = (side === 'suffix' ? d.js : d.jp) - (d.flag === `junk-${side}` ? 1 : 0) - (d.frac === `junk-${side}` ? 1 : 0);
  if (n < 1) return [];
  // The k-th of n junk mods takes the k-th n-th of the shares: an item half rolled at one floor and half at another is
  // mostly one mod of each, never two of the same as often as not.
  const chance = (k: number, by: readonly number[]): number => {
    if (rolled === EVERY_ROLL) return Math.max(...by) / (mods.length + 1) / 2;
    let from = 0;
    return rolled.reduce((a, [floor, share]) => {
      const part = Math.max(0, Math.min(from + share, (k + 1) / n) - Math.max(from, k / n));
      from += share;
      return a + part * n * (by[floors.indexOf(floor)] ?? 0);
    }, 0);
  };
  let now: { readonly item: Omit<Ending, 'prob'>; readonly prob: number; readonly used: number; readonly junk: number; readonly okays: number }[] = [{ item: d, prob: 1, used: 0, junk: 0, okays: 0 }];
  for (let k = 0; k < n; k++) {
    const hit = mods.map((m) => chance(k, m.hit));
    const low = mods.map((m) => chance(k, m.low));
    const any = okay ? chance(k, okay.hit) : 0;
    const gone = takes && rolled !== EVERY_ROLL ? [0, 1].map((held) => chance(k, takes.map((x) => x[held]!))) : [];
    now = now.flatMap((x) => {
      // A family already on the item is out of the next roll, a mod nobody asked for with it: of a quiver's seven prefixes, two on it
      // leave five, and a wanted one comes more often than on an empty side (2026-12-30).
      // An okay mod takes its family out as well: the stand-ins share the okay mods' weight evenly (okayMods.ts).
      const okayGone = okay ? any * Math.min(1, x.okays / okay.keys.length) : 0;
      const left = 1 - okayGone - (gone[Math.min(x.junk, 2) - 1] ?? 0) - mods.reduce((a, _, p) => a + (has(x.used, p) ? hit[p]! + low[p]! : 0), 0);
      const less = side === 'suffix' ? { js: x.item.js - 1 } : { jp: x.item.jp - 1 };
      const out: (typeof now)[number][] = [];
      let rest = x.prob;
      const add = (share: number, used: number, more: Partial<Ending>, okays = x.okays): void => {
        const item = { ...x.item, ...less, ...more };
        const v = share > 0 && left > 0 ? r.value(item) : undefined;
        if (v === undefined || !Number.isFinite(v)) return;
        const prob = (x.prob * share) / left;
        out.push({ item, prob, used, junk: x.junk, okays });
        rest -= prob;
      };
      mods.forEach(({ key }, p) => {
        if (has(x.used, p)) return;
        add(hit[p]!, x.used | (1 << p), { present: [...x.item.present, key].sort() });
        add(low[p]!, x.used | (1 << p), { under: [...(x.item.under ?? []), key].sort() });
      });
      // Any okay mod: the first stand-in the item does not hold yet.
      const next = okay && nextOkay(okay.keys.filter((o) => !x.item.present.includes(o)));
      if (next) add(any - okayGone, x.used, { present: [...x.item.present, next].sort() }, x.okays + 1);
      return rest > 1e-12 ? [...out, { ...x, prob: rest, junk: x.junk + 1 }] : out;
    });
  }
  return now;
}

/** Step 1's endings with each one split into the items it really is (`landedOn`). The same list where there is nothing to split. */
export function landedEndings(ends: readonly Ending[], t2: RouteTable | Reader): readonly Ending[] {
  const r = 'value' in t2 && typeof t2.value === 'function' ? t2 as Reader : readerOf(t2 as RouteTable);
  if (!r.lands || !ends.some((e) => e.rolled)) return ends;
  const out = new Map<string, Ending>();
  for (const e of ends) {
    const { rolled, ...as } = e;
    const read = landedOn(r, fit(as, r.keys), rolled);
    for (const { item, prob } of read.length ? read : [{ item: as, prob: 1 }]) {
      const k = signature(item);
      const was = out.get(k);
      out.set(k, { ...(was ?? { ...as, ...item }), prob: (was?.prob ?? 0) + e.prob * prob });
    }
  }
  return [...out.values()].sort((a, b) => b.prob - a.prob);
}

/** What a note keeps to carry a step: a step 1's endings, a step 2's value at each state an ending can land on. */
export interface CarryNote {
  /** Step 1's Flux, where its finish may pay one (`fluxPaidTwice`). Absent on a note from before 2026-12-29. */
  readonly flux?: StepFlux | undefined;
  readonly endings: readonly Ending[] | null;
  readonly values: readonly (readonly [string, number])[] | null;
  /** Step 2's: what the junk step 1 left on the other side may be. Absent on a note from before 2026-12-29. */
  readonly lands?: Lands | undefined;
  /**
   * Step 2's, where its plan starts over (trueRestart.ts): what the clean item a start over was priced to lead to costs, and for each
   * of `values`, in order, how often the plan starts over from it (null: not known). Absent on a note from before 2026-12-30: read as it was solved.
   */
  readonly over?: { readonly clean: number; readonly chance: readonly (number | null)[] } | undefined;
}

/** A step 2's value at each state step 1's item can be read as, by the ending it reads as: the first state, as `indexEndings`. */
export function carryValues(t: RouteTable, of: ArrayLike<number> = t.value): [string, number][] {
  const out = new Map<string, number>();
  for (const i of carryRoots(t)) {
    const d = describe(t, i, false, true);
    if (!d) continue;
    const k = signature(d);
    if (!out.has(k)) out.set(k, of[i]!);
  }
  return [...out];
}

/** The note a solved answer keeps to be carried, from or into: both halves, each null where it does not apply. */
export function carryNoteOf(t: RouteTable | undefined, opts: { readonly endings: boolean; readonly values: boolean }): CarryNote {
  return {
    endings: t && opts.endings ? endingsOf(t) : null,
    values: t && opts.values ? carryValues(t) : null,
    ...(t && opts.values && readerOf(t).lands ? { lands: readerOf(t).lands } : {}),
    ...(t && opts.values && startsOver(t) ? { over: { clean: t.value[t.restartIdx]!, chance: carryValues(t, overOf(t)).map(([, p]) => (Number.isNaN(p) ? null : p)) } } : {}),
  };
}

/**
 * Step 1's endings with each mod it left on the later side counted as okay as often as it is one (`share`, okayMods.ts `okayShare`):
 * "Anything except mods I don't want" asks step 2 for ANY okay mod there, and most of what lands is one. All of them read as junk,
 * a belt's step 2 was priced at taking off mods the player keeps. Which mod landed changes nothing in step 1's plan, so each is
 * okay by the weights alone. An ending with no more okay places in step 2 (`taking`) keeps the rest as junk.
 *
 * For a table from before 2026-12-29 (no `rolls`): any other is read by `landedEndings`, on the page, the library's cards and
 * the server's notes alike.
 */
export function okayEndings(ends: readonly Ending[], t2: RouteTable, side: 'prefix' | 'suffix', share: number): readonly Ending[] {
  if (!(share > 0)) return ends;
  const stand = [...positionKeys(t2)].find((k) => okaySide(k) === side && !/\/Okay_carved_/.test(k));
  if (!stand) return ends;
  const out = new Map<string, Ending>();
  const add = (e: Ending, prob: number): void => {
    const k = signature(e);
    out.set(k, { ...e, prob: (out.get(k)?.prob ?? 0) + prob });
  };
  for (const e of ends) {
    // The bone's mod keeps its own reading: a desecrated mod is okay only where it was ticked.
    const n = (side === 'suffix' ? e.js : e.jp) - (e.flag === `junk-${side}` ? 1 : 0) - (e.frac === `junk-${side}` ? 1 : 0);
    // The item with 0, 1, … of them okay, and how likely each is.
    let odds = [1];
    for (let i = 0; i < n; i++) odds = [...odds, 0].map((p, k) => p * (1 - share) + (odds[k - 1] ?? 0) * share);
    let at: Ending = e;
    let full = false;
    odds.forEach((p, k) => {
      if (k > 0 && !full) { const next = taking(at, stand, t2); if (next) at = { ...next, prob: 0 }; else full = true; }
      if (p > 0) add(at, e.prob * p);
    });
  }
  return [...out.values()].sort((a, b) => b.prob - a.prob);
}

/** A step 2 kept as a note, read for these endings of step 1. */
function noteReader(note: CarryNote | undefined, ends: readonly Ending[]): Reader | undefined {
  if (!note?.values) return undefined;
  const table = new Map(note.values);
  const groups = [...foldedInValues(note.values, ends), ...(note.lands?.groups ?? [])];
  const read = (from: ReadonlyMap<string, number>) => (d: Omit<Ending, 'prob'>) => [d, ...spellings(d, groups)].map((x) => from.get(signature(x))).find((v) => v !== undefined);
  const { over } = note;
  return { value: read(table), keys: keysOfValues(note.values), lands: note.lands,
    ...(over && over.chance.length === note.values.length ? { over: { clean: over.clean, chance: read(new Map(note.values.map(([k], i) => [k, over.chance[i] ?? NaN]))) } } : {}) };
}

/**
 * Are a step's costs the real costs of its plan, to carry from and into? An exact answer's are, and so are a kept plan's costed again
 * at today's prices (`recosted`): a cheaper plan may exist, but every item in its table costs what that plan pays from it. A bound's are not.
 */
export const costed = (m: { readonly bound?: string; readonly recosted?: boolean | undefined }): boolean => m.bound === 'exact' || m.recosted === true;

/** A step's answer as far as carrying it goes: its table, or the note the server kept in its place. */
export interface CarrySide {
  readonly bound?: string;
  readonly recosted?: boolean | undefined;
  readonly routes?: RouteTable | undefined;
  readonly carry?: CarryNote | undefined;
  readonly flux?: StepFlux | undefined;
  /** Where a middle step really starts (`startsOf`), so where it ends; absent: on the item it was solved from. */
  readonly starts?: Starts | undefined;
  /** What a middle step costs more than as solved, carried itself: a start over of the step after plays it again at that. */
  readonly more?: number | undefined;
}

/** Step 2 carried: its cost, and where its plan starts over, what that really costs (trueRestart.ts). */
export interface Carried { readonly cost: number; readonly restart?: TrueRestart }

/**
 * Step 2's cost carried from where step 1 really leaves the item: the average of step 2's value at each of step 1's
 * endings, weighted by how often the plan ends there (the sum `carryOver` draws). Each start over leads back to those
 * endings, not to the clean item step 2 was solved from. Null where the page draws step 2
 * as it is (from the clean Rare): a step not exact, no table nor note, no endings, or an ending step 2 has no state for.
 * `read`: step 1's endings as step 2 is to read them, where that is not as they are (`okayEndings`).
 */
export function carriedStep(s1: CarrySide, s2: CarrySide, read?: readonly Ending[]): Carried | null {
  if (!costed(s1) || !costed(s2)) return null;
  let ends: readonly Ending[] | null | undefined;
  let values: number[] | null = null;
  let over: { readonly clean: number; readonly chance: readonly (number | undefined)[] } | undefined;
  const flux = s1.flux ?? s1.carry?.flux;
  if (s1.routes && s2.routes) {
    ends = read ?? landedEndings(endingsOf(s1.routes, undefined, s1.starts), s2.routes);
    const at = ends.length ? indexEndings(s2.routes, ends) : null;
    values = at ? carriedValues(s2.routes, ends, at, flux) : null;
    if (at && startsOver(s2.routes)) { const chance = overOf(s2.routes); over = { clean: s2.routes.value[s2.routes.restartIdx]!, chance: at.map((i) => chance[i]) }; }
  } else {
    ends = s1.routes ? endingsOf(s1.routes, undefined, s1.starts) : s1.carry?.endings;
    const r = ends && (s2.routes ? readerOf(s2.routes) : noteReader(s2.carry, ends));
    if (ends && ends.length && r) {
      ends = landedEndings(ends, r);
      const got = ends.map((e) => r.value(fit(e, r.keys)));
      values = got.every((v): v is number => v !== undefined) ? got.map((v, k) => v - fluxPaidTwice(ends![k]!, r.keys, flux)) : null;
      if (r.over) over = { clean: r.over.clean, chance: ends.map((e) => r.over!.chance(fit(e, r.keys))) };
    }
  }
  if (!ends || !values || values.some((v) => !Number.isFinite(v))) return null;
  const chance = over?.chance.filter((p): p is number => p !== undefined);
  const restart = over && chance?.length === ends.length ? trueRestart(ends, values, chance, over.clean, s1.more) : undefined;
  return restart ? { cost: restart.cost, restart } : { cost: ends.reduce((a, e, k) => a + e.prob * values[k]!, 0) };
}

/** `carriedStep`'s cost alone. */
export const carriedCost = (s1: CarrySide, s2: CarrySide, read?: readonly Ending[]): number | null => carriedStep(s1, s2, read)?.cost ?? null;

/** What step 2's cost comes to, 0th to 100th percentile, each start over leading back to step 1's endings (`trueSpread`). Both tables at hand. */
export function spreadFrom(s1: CarrySide, s2: CarrySide): number[] | undefined {
  if (!s1.routes || !s2.routes) return undefined;
  const ends = landedEndings(endingsOf(s1.routes, undefined, s1.starts), s2.routes);
  const at = ends.length ? indexEndings(s2.routes, ends) : null;
  if (!at) return undefined;
  const values = carriedValues(s2.routes, ends, at, s1.flux ?? s1.carry?.flux);
  return trueSpread(s2.routes, ends, at, at.map((i, k) => s2.routes!.value[i]! - values[k]!), s1.more);
}
