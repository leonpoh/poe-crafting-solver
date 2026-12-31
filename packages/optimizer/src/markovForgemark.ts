// A Forgemark in the true cost (1.0's Reforging Bench).
//
// The player puts a Forgemark on in place of one modifier of their choice and reforges: the mark turns into a
// new FRACTURED modifier from the item's normal pool, at or above the mark's minimum modifier level (35 for a
// Greater mark, 50 for a Perfect one), as a prefix or a suffix wherever the item has room. The modifier it
// replaced can come back, and the bench is free (the game's text; the maintainer's ruling 2026-12-12).
//
// So the move is a removal the player picks, then an Exalt-like add at the mark's floor over both sides, the
// added modifier locked: the Fracturing Orb's `frac` code names it, exactly as the orb's lock would. An item
// holding a fractured modifier cannot be marked (the game's text), so an item is reforged once, and only a
// state with nothing locked offers it.
//
// Several marks reforge at once (`multiForgemarkOutcomes`), each into its own new fractured mod: one move, one
// Forgemark per marked mod, all of one strength (a plan mixing strengths is not weighed: it can only come out
// dearer for it, never cheaper than the game allows). Only an outcome where EVERY new mod is a wanted one at its
// tier is carried on (`FRAC_MULTI + mask`, markovState.ts); any other locks something the craft cannot use and is
// given up on (`FRAC_MULTI_DEAD`), as a single mark's junk lock is (`lockedDead`, markovFromItem.ts).
//
// What the player marks, and why only these: a junk modifier on either side, or the off-tier roll of a
// wanted family (`blocked`). Never a wanted modifier at its tier (that undoes the craft), never the mod a
// Desecration placed (whether the bench takes one is untraced: the move is not offered while one is on), and
// never on an item holding a crafted modifier (untraced too). Rare items only.

import { TABLET_CATEGORY, type ItemState } from '../../engine/src/types.ts';
import { bloodmarksFor, forgemarkFor, forgemarksFor, type ForgemarkStrength } from '../../engine/src/forgemarks.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { pricesForBase, stepAvailable, stepCost } from './cost.ts';
import type { GatedMove } from './markovGate.ts';
import type { MarkovResult } from './markovFromItem.ts';
import type { Dist, LowCode, McState, StateEncoder, StateKey } from './markovState.ts';
import {
  FLAG_NONE, FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, FRAC_MULTI_DEAD, addTo, bit, bumpLow, decodeState, fracTarget, fracTargets, has,
  holdsUntracked, lowAt, lowOn, popcount, withBlockedLow, withFrac,
} from './markovState.ts';
import type { FracCode } from './markovState.ts';

/** Which modifier a Forgemark goes on: a junk one on that side, or the off-tier roll at position `i`. */
export type ForgemarkOn = 'prefix' | 'suffix' | number;

/** What the move reads of the action space it is built in (markovActions.ts). */
export interface ForgemarkSpace {
  /** Positions in the craft's target list. */
  readonly n: number;
  /** The Whittling axis's level lines on junk (`lo`), and on blocked positions. 0: none. */
  readonly K: number;
  readonly blockedK: number;
  /** Whittling only after the fracture: the item's other mods turn of unknown level once one is locked. */
  readonly afterFracture: boolean;
  /** The add an Exalt at this floor makes from `s`, over every side with room (`addOutcomes`). */
  readonly addOutcomes: (s: McState, floor: number) => Dist;
  /** The state spelling with no fracture stamped (`encodeBase`). */
  readonly encodeBase: StateEncoder;
}

/**
 * Where a Forgemark on `on`, reforged, takes the item `s`: one modifier removed (the player's choice), and a new
 * one rolled at `floor` and locked. Empty where the move cannot be played.
 */
export function forgemarkOutcomes(space: ForgemarkSpace, s: McState, on: ForgemarkOn, floor: number, anyFractured: boolean): Dist {
  const out: Dist = new Map();
  const mid = markedMid(space, s, on, anyFractured);
  if (!mid) return out;
  const { K, blockedK } = space;
  for (const [k, p] of space.addOutcomes(mid, floor)) {
    const t = decodeState(k);
    const tlo = t.lo ?? 0;
    let code: FracCode;
    let land: LowCode = tlo;
    const newPresent = t.present & ~mid.present;
    const newBlocked = t.blocked & ~mid.blocked;
    if (newPresent !== 0) {
      code = fracTarget(Math.log2(newPresent & -newPresent));
    } else if (newBlocked !== 0) {
      const i = Math.log2(newBlocked & -newBlocked);
      code = fracTarget(i);
      // A locked off-tier mod can never be whittled: its bucket goes with the lock.
      land = withBlockedLow(tlo, blockedK, i, -1);
    } else if (t.jp > mid.jp || t.js > mid.js) {
      const sd = t.jp > mid.jp ? 'prefix' : 'suffix';
      code = sd === 'prefix' ? FRAC_JUNK_PREFIX : FRAC_JUNK_SUFFIX;
      // Locked junk is out of the level buckets: if the add put it in one, take it back out.
      for (let b = 0; b < K; b++) {
        if (lowAt(tlo, K, sd, b) > lowAt(mid.lo, K, sd, b)) { land = bumpLow(tlo, K, sd, b, -1); break; }
      }
    } else {
      continue; // nothing rolled (no room on either side): not a reforge the bench makes
    }
    const key: StateKey = space.encodeBase(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 0, land);
    const unknown = space.afterFracture && holdsUntracked({ ...t, frac: code });
    addTo(out, withFrac(key, code, unknown), p);
  }
  // The share where nothing could roll is left out: the bench needs a modifier to make, so a mark is never put
  // on an item it cannot reforge. Renormalised so the move's outcomes sum to one.
  let total = 0;
  for (const p of out.values()) total += p;
  if (total <= 0) return new Map();
  if (Math.abs(total - 1) > 1e-12) for (const [k, p] of out) out.set(k, p / total);
  return out;
}

/**
 * Where SEVERAL Forgemarks (`spots`, two or more, in `forgemarkSpots` order), reforged together, take `s`: every
 * marked mod comes off (the player's choice, as `markedMid` makes it for one), then one new mod per mark rolls at
 * `floor`, each as an Exalt at that floor would over every side with room, the earlier ones already on (no family
 * twice), and all of them are locked. An outcome where every new mod is a wanted one at its tier is kept with its
 * positions (`fracTargets`); any other is the dead lock `FRAC_MULTI_DEAD`, levels dropped (nothing more is played
 * on it). A branch where a mark could make nothing is left out and the rest renormalised, as for one mark.
 */
export function multiForgemarkOutcomes(
  space: ForgemarkSpace, s: McState, spots: readonly ForgemarkOn[], floor: number, anyFractured: boolean,
): Dist {
  const out: Dist = new Map();
  let mid: McState | undefined = s;
  for (const on of spots) {
    mid = markedMid(space, mid, on, anyFractured);
    if (!mid) return out;
  }
  const m = spots.length;
  let rolled: Dist = new Map([[space.encodeBase(mid.present, mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, 0, mid.lo ?? 0), 1]]);
  for (let j = 0; j < m; j++) {
    const next: Dist = new Map();
    for (const [k, p] of rolled) {
      const t = decodeState(k);
      const before = t.jp + t.js + popcount(t.present) + popcount(t.blocked);
      for (const [k2, p2] of space.addOutcomes(t, floor)) {
        const u = decodeState(k2);
        // Nothing rolled (no room on either side): not a reforge the bench makes.
        if (u.jp + u.js + popcount(u.present) + popcount(u.blocked) === before) continue;
        // A roll that made something not wanted at its tier has doomed the branch to the dead lock, whose key drops
        // the levels (below): its levels are dropped now, so its later rolls are made once, not once per level line.
        // The same outcomes and odds (a Greaves' start-over step: 3.6x faster here, odds within one unit in the last
        // place, 2026-12-16).
        if (popcount(u.present & ~mid.present) < j + 1) {
          addTo(next, space.encodeBase(u.present, u.blocked, u.jp, u.js, u.flagged, u.rarity, 0, 0), p * p2);
          continue;
        }
        addTo(next, k2, p * p2);
      }
    }
    rolled = next;
  }
  for (const [k, p] of rolled) {
    const t = decodeState(k);
    const made = t.present & ~mid.present;
    if (popcount(made) === m) {
      const key = space.encodeBase(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 0, t.lo ?? 0);
      const code = fracTargets(made);
      addTo(out, withFrac(key, code, space.afterFracture && holdsUntracked({ ...t, frac: code })), p);
    } else {
      addTo(out, withFrac(space.encodeBase(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 0, 0), FRAC_MULTI_DEAD), p);
    }
  }
  let total = 0;
  for (const p of out.values()) total += p;
  if (total <= 0) return new Map();
  if (Math.abs(total - 1) > 1e-12) for (const [k, p] of out) out.set(k, p / total);
  return out;
}

/**
 * Whether several Forgemarks (`spots`) reforged together on `s` can end on the dead lock (`FRAC_MULTI_DEAD`): some
 * way the rolls go, every mark making a mod, where a new mod is not a wanted one at its tier. Where the craft cannot
 * start over, such a reforge is passed over (`worthWeighing`, markovFromItem.ts: a dead lock is a dead end), so its
 * outcomes need not be built: this walks the rolls one way at a time and stops at the first dead end, where
 * `multiForgemarkOutcomes` builds every way (a held 6-mod Vaal Greaves spent 23 of its 26 minutes there,
 * 2026-12-16). False where no mark can go: no move either way.
 */
export function multiForgemarkEndsDead(
  space: ForgemarkSpace, s: McState, spots: readonly ForgemarkOn[], floor: number, anyFractured: boolean,
): boolean {
  let mid: McState | undefined = s;
  for (const on of spots) {
    mid = markedMid(space, mid, on, anyFractured);
    if (!mid) return false;
  }
  const base = mid;
  const m = spots.length;
  const dead = (t: McState, j: number): boolean => {
    const before = t.jp + t.js + popcount(t.present) + popcount(t.blocked);
    // Every outcome, a zero share's too: `worthWeighing` reads the outcomes' keys, not their odds.
    for (const k of space.addOutcomes(t, floor).keys()) {
      const u = decodeState(k);
      // Nothing rolled (no room on either side): not a reforge the bench makes, as in `multiForgemarkOutcomes`.
      if (u.jp + u.js + popcount(u.present) + popcount(u.blocked) === before) continue;
      if (j + 1 === m ? popcount(u.present & ~base.present) !== m : dead(u, j + 1)) return true;
    }
    return false;
  };
  return dead(decodeState(space.encodeBase(base.present, base.blocked, base.jp, base.js, base.flagged, base.rarity, 0, base.lo ?? 0)), 0);
}

/**
 * Every set of two or more spots a reforge can mark on `s` at once, each set once: `jp` junk prefixes at most, `js`
 * junk suffixes at most, any of the off-tier rolls (`blocked`), listed prefixes, then suffixes, then positions
 * ascending. Only sets no bigger than `open`, the wanted positions not on the item: a reforge with more marks than
 * that always locks something the craft cannot use, so it is never worth more than starting over.
 */
export function forgemarkSpots(s: McState, n: number, open: number): ForgemarkOn[][] {
  const blocked: number[] = [];
  for (let i = 0; i < n; i++) if (has(s.blocked, i)) blocked.push(i);
  const out: ForgemarkOn[][] = [];
  for (let kp = 0; kp <= s.jp; kp++) {
    for (let ks = 0; ks <= s.js; ks++) {
      for (let set = 0; set < 1 << blocked.length; set++) {
        const m = kp + ks + popcount(set);
        if (m < 2 || m > open) continue;
        const spots: ForgemarkOn[] = [];
        for (let x = 0; x < kp; x++) spots.push('prefix');
        for (let x = 0; x < ks; x++) spots.push('suffix');
        blocked.forEach((i, b) => { if (set & (1 << b)) spots.push(i); });
        out.push(spots);
      }
    }
  }
  return out;
}

/**
 * The item `s` with the mod a mark goes on taken off (the player's choice: a junk mod of the side, or the off-tier
 * roll at position `on`), or `undefined` where no mark can be put on: not Rare, something locked, a crafted or
 * desecrated mod on, or no such mod. Shared by the Forgemark and the Bloodvial.
 */
function markedMid(space: ForgemarkSpace, s: McState, on: ForgemarkOn, anyFractured: boolean): McState | undefined {
  if (s.rarity !== 'rare' || s.frac || s.extra || s.flagged !== FLAG_NONE || s.mark || anyFractured) return undefined;
  const { K, blockedK, n } = space;
  const lo = s.lo ?? 0;
  if (typeof on === 'number') {
    if (on < 0 || on >= n || !has(s.blocked, on)) return undefined;
    return { ...s, blocked: s.blocked & ~bit(on), lo: withBlockedLow(lo, blockedK, on, -1) };
  }
  const count = on === 'prefix' ? s.jp : s.js;
  if (count <= 0) return undefined;
  const low = lowOn(lo, K, on);
  // The player marks a junk mod above every level line when there is one: the lower ones are what a
  // Whittled Chaos would take next, so they are the better ones to keep.
  let nextLo: LowCode = lo;
  if (count - low <= 0) {
    let b = K - 1;
    while (b >= 0 && lowAt(lo, K, on, b) === 0) b--;
    if (b < 0) return undefined;
    nextLo = bumpLow(lo, K, on, b, -1);
  }
  return { ...s, jp: s.jp - (on === 'prefix' ? 1 : 0), js: s.js - (on === 'suffix' ? 1 : 0), lo: nextLo };
}

/**
 * A Bloodvial's draw from the item it reforges (`mid`, the marked suffix gone): each wanted position it can land,
 * with its share, and the rest — a Bloodforged mod nobody asked for. Shares sum to one; `undefined`: nothing to draw.
 */
export interface BloodDraw {
  readonly hits: readonly (readonly [position: number, share: number])[];
  readonly junk: number;
}

/**
 * Where a Bloodvial on `on` (a junk suffix, or the off-tier roll at a suffix position), reforged, takes `s`: the mod
 * goes, and one Bloodforged suffix of the vial's faction comes, locked (fractured), each as likely as the next
 * (`drawOf`). Its side is always the suffix the mark took, so there is always room. Empty where it cannot be played.
 */
export function bloodmarkOutcomes(
  space: ForgemarkSpace, s: McState, on: 'suffix' | number, drawOf: (mid: McState) => BloodDraw | undefined, anyFractured: boolean,
): Dist {
  const out: Dist = new Map();
  const mid = markedMid(space, s, on, anyFractured);
  if (!mid) return out;
  const draw = drawOf(mid);
  if (!draw) return out;
  const lo = mid.lo ?? 0;
  const land = (present: number, js: number, code: FracCode, p: number): void => {
    if (p <= 0) return;
    const key = space.encodeBase(present, mid.blocked, mid.jp, js, mid.flagged, mid.rarity, 0, lo);
    const t = decodeState(key);
    addTo(out, withFrac(key, code, space.afterFracture && holdsUntracked({ ...t, frac: code })), p);
  };
  for (const [i, p] of draw.hits) land(mid.present | bit(i), mid.js, fracTarget(i), p);
  // A Bloodforged mod nobody asked for: a locked junk suffix, out of the level buckets as every lock is.
  land(mid.present, mid.js + 1, FRAC_JUNK_SUFFIX, draw.junk);
  return out;
}

/** A Bloodvial the item can take, with the Bloodforged suffixes it can draw on it (mod ids). */
export interface OfferedBloodmark {
  readonly faction: string;
  readonly name: string;
  readonly pool: readonly string[];
}

/** A Forgemark strength the item can take, with the name of the mark the player buys for it. */
export interface OfferedForgemark {
  readonly strength: ForgemarkStrength;
  readonly name: string;
}

/**
 * The Forgemarks a craft from `start` can play: the strengths its base takes at its item level that the sheet
 * prices and the player has, and the cheapest of them. `undefined` where none: an item already holding a
 * fractured modifier (it cannot be marked), a Precursor Tablet, or nothing priced (unpriced is UNAVAILABLE).
 */
export function forgemarksOffered(
  rawPrices: Prices, start: ItemState, policy?: CurrencyPolicy,
): { readonly marks: readonly OfferedForgemark[]; readonly cheapest: number } | undefined {
  if (start.base.category === TABLET_CATEGORY) return undefined;
  if ([...start.prefixes, ...start.suffixes].some((p) => p.fractured)) return undefined;
  if (forgemarksFor(start.base, start.level).length === 0) return undefined;
  const prices = pricesForBase(rawPrices, start.base, start.level);
  const marks: OfferedForgemark[] = [];
  let cheapest = Infinity;
  for (const strength of ['base', 'greater', 'perfect'] as const) {
    const step = { currency: 'forgemark', tier: strength } as const;
    if (!stepAvailable(prices, policy, step)) continue;
    const mark = forgemarkFor(start.base, start.level, strength, rawPrices.currency);
    if (!mark) continue;
    marks.push({ strength, name: mark.name });
    cheapest = Math.min(cheapest, stepCost(prices, step));
  }
  return marks.length ? { marks, cheapest } : undefined;
}

/**
 * The Bloodvials a craft from `start` plays: those its base takes at its item level whose Bloodforged pool holds a
 * wanted mod (a vial played for nothing it wants only makes junk), priced on the sheet and not excluded. Empty on
 * an item already holding a fractured modifier. With one, the craft needs the `frac` axis: no other move makes the
 * mod (`fractureAxisMove`'s `blood`).
 */
export function bloodmarksOffered(
  rawPrices: Prices, start: ItemState, wanted: ReadonlySet<string>, policy?: CurrencyPolicy,
): { readonly marks: readonly OfferedBloodmark[]; readonly cheapest: number } | undefined {
  if (start.base.category === TABLET_CATEGORY) return undefined;
  if ([...start.prefixes, ...start.suffixes].some((p) => p.fractured)) return undefined;
  const prices = pricesForBase(rawPrices, start.base, start.level);
  const marks: OfferedBloodmark[] = [];
  let cheapest = Infinity;
  for (const m of bloodmarksFor(start.base, start.level)) {
    const pool = start.base.pools.bloodforged?.[m.faction]?.suffixes ?? [];
    if (!pool.some((id) => wanted.has(id))) continue;
    const step = { currency: 'bloodmark', faction: m.faction } as const;
    if (!stepAvailable(prices, policy, step)) continue;
    marks.push({ faction: m.faction, name: m.name, pool });
    cheapest = Math.min(cheapest, stepCost(prices, step));
  }
  return marks.length ? { marks, cheapest } : undefined;
}

/**
 * The gate's move for the `frac` axis (markovGate.ts): the Fracturing Orb and the Forgemarks both lock a mod,
 * so both ride the one lattice, and it is carried when EITHER could pay — some item it could be played on worth
 * more, without it, than its price. Offered when either is (`price`: the cheaper of the two).
 */
export function fractureAxisMove(
  orb: number | undefined, forge: { readonly cheapest: number } | undefined, blood?: { readonly cheapest: number },
): GatedMove {
  const prices = [orb, forge?.cheapest, blood?.cheapest].filter((p): p is number => p !== undefined);
  const price = prices.length ? Math.min(...prices) : undefined;
  return {
    price,
    // Read as a yes/no against `price`: above it when either move pays on its own terms, below it otherwise.
    ceiling: (r: MarkovResult) => {
      const orbPays = orb !== undefined && r.fractureCeiling !== undefined && r.fractureCeiling > orb;
      const forgePays = forge !== undefined && r.forgemarkCeiling !== undefined && r.forgemarkCeiling > forge.cheapest;
      return orbPays || forgePays ? Infinity : -Infinity;
    },
    name: blood !== undefined ? 'the Bloodvials' : orb !== undefined && forge !== undefined ? 'the Fracturing Orb and the Forgemarks' : forge !== undefined ? 'the Forgemarks' : 'the Fracturing Orb',
    coldFirst: true,
    // A wanted Bloodforged mod is made by a Bloodvial alone: without the axis the craft cannot be finished.
    ...(blood !== undefined ? { required: true } : {}),
  };
}
