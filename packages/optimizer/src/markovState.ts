// The from-item MDP's STATE ABSTRACTION — what a crafting state is, how it's keyed, and how a real
// item maps onto one. Split out of markovFromItem.ts so the solver there reads as orchestration.
//
// We track, per target mod, one of {absent, present, blocked}, plus how much foreign junk sits on each
// side: (which targets are PRESENT at ≥ their tier, which are BLOCKED, #junk prefixes, #junk suffixes).
// A target is BLOCKED when its family is occupied by a roll that ISN'T the target at its wanted tier —
// the mod rolled below its required tier, so the family is taken but the goal isn't met and you must
// annul the off-tier roll before re-adding. Junk (jp/js) is only ever weight in NON-target families, so
// it can never block a target — the blocked bits carry all the family collisions that matter. That
// collapses the space to 3^|target| × slots: a few thousand states, small enough to enumerate whole.

import type { ItemState, Mod, PatchData, SideCounts } from '../../engine/src/types.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD } from '../../engine/src/comesFractured.ts';
import { familiesOf, modTierWeight } from '../../engine/src/pool.ts';
import type { Spare } from './slots.ts';
import { NO_SPARE } from './slots.ts';

/** Max prefixes (and suffixes) a Rare item can hold. */
export const MAX_PER_SIDE = 3;

/**
 * The item's rarity, which the state has to carry once a craft can START below Rare.
 *
 * It was absent while the MDP only ever modelled an item you already hold (always Rare). A from-white
 * craft begins Normal and climbs — transmute to Magic, augment within Magic, regal to Rare — and those
 * transitions are one-way, so without this axis a 2-mod Magic item and a 2-mod Rare item are the same
 * state despite one of them being unable to take an Exalt at all.
 */
export type McRarity = 'normal' | 'magic' | 'rare';

const RARITY_CODE: Record<McRarity, number> = { normal: 0, magic: 1, rare: 2 };
const RARITY_BY_CODE: readonly McRarity[] = ['normal', 'magic', 'rare'];

/**
 * How many mods a side can hold at each rarity: Normal none, Magic one, Rare its own cap.
 *
 * `rareCap` is THAT side's limit from the base (`limitsOf`), which a socketed Serle's Triumph raises
 * to four suffixes. It defaults to the game's three, so a caller with no base in hand keeps the
 * behaviour this had before runes existed. `magicCap` is that side's limit while Magic (`magicLimits`, item.ts).
 */
export const perSideCap = (r: McRarity, rareCap: number = MAX_PER_SIDE, magicCap = 1): number =>
  (r === 'rare' ? rareCap : r === 'magic' ? magicCap : 0);

/** One mod that can fill a target position, and the worst tier acceptable for THAT mod. */
export interface McCandidate {
  readonly mod: Mod;
  /** Worst acceptable tier index (engine indexing: higher index = better/higher-ilvl). */
  readonly minIndex: number;
}

/**
 * One POSITION on the finished item, and the interchangeable mods that fill it.
 *
 * `mods` holds exactly one entry for every craft without alternatives, and for every slot whose
 * alternatives cannot be merged — so a caller that has never heard of merging gets back precisely the
 * target it always had, at the same index, keying the same states.
 *
 * Several entries mean SAME-FAMILY alternatives. Only one of them can ever be on the item, and once any
 * of them is the whole family is excluded — so every later draw sees the identical pool and nothing
 * downstream can tell which one landed. The position therefore takes ONE bit and their weights sum on
 * arrival, which is what makes a three-way sibling slot cost what a single mod costs. See
 * markovSymmetry.ts for the merge condition and why cross-family alternatives need the opposite
 * treatment.
 *
 * Every member shares side, family set, source and lock state — that IS the merge condition — so
 * `representative` speaks for all of them.
 */
export interface McTarget {
  readonly mods: readonly McCandidate[];
  readonly type: 'prefix' | 'suffix';
  readonly fractured: boolean;
  /**
   * A position nobody asked for: a mod that shares a family with a target but cannot be modelled as
   * that target's `blocked` bit — it sits on the other side, or blocks two targets at once
   * (markovSiblings.ts). It is in no slot, so it is never needed, and `isAccepting` counts one on the
   * item as junk. Absent on every position the player named.
   */
  readonly obstacle?: true;
}

/** Any member: they share side, families, source and lock state, so member 0 answers for the target. */
export const representative = (t: McTarget): Mod => t.mods[0]!.mod;

/**
 * Weight of a roll that FILLS this position at `floor` — summed over its members, each judged against
 * its own tier floor.
 *
 * The summation is the whole arithmetic of a same-family group: "Fire or Cold or Lightning" is one roll
 * whose chance is their weights added, not three separate chances. With one member — every craft
 * without alternatives — it is the single term it always was.
 *
 * Defined here rather than inside the action space because the interchangeability test in
 * markovSymmetry.ts must ask the identical question: two positions are only swappable if they arrive
 * with the same weight, and a second spelling of "the same weight" is a second thing to get wrong.
 */
export const succWeightOf = (t: McTarget, floor: number, level: number): number =>
  t.mods.reduce((w, m) => w + modTierWeight(m.mod, floor, level, m.minIndex), 0);

/** Weight of a roll that OCCUPIES this position's family at `floor`, at any tier — filling or blocking. */
export const anyWeightOf = (t: McTarget, floor: number, level: number): number =>
  t.mods.reduce((w, m) => w + modTierWeight(m.mod, floor, level, 0), 0);

// ── Bit helpers (the present/blocked masks index into the resolved target list) ─────────────────

export const bit = (i: number): number => 1 << i;
export const has = (mask: number, i: number): boolean => (mask & bit(i)) !== 0;
export const popcount = (m: number): number => { let c = 0; for (let x = m; x; x >>= 1) c += x & 1; return c; };

// ── State keys ──────────────────────────────────────────────────────────────────────────────────

/**
 * WHICH mod on the item a Desecration placed, if any.
 *
 * The flag belongs to the MOD, not to the pool it came from: a bone marks whatever it applied, and an
 * ordinary mod it placed is flagged exactly as a desecrated-pool one is. That single fact is the whole
 * mechanic — an item may carry one flagged mod, a bone needs an item with none, and removing or
 * rerolling the flagged mod frees the item to be desecrated again.
 *
 * This axis replaced a narrower `desJunk: 'none' | 'prefix' | 'suffix'`, which could only describe an
 * unwanted DESECRATED-POOL mod and read a flagged target out of the present/blocked masks by checking
 * `mod.source`. That could not represent the common case at all — a bone that placed an ordinary mod —
 * and the source check was wrong besides, since the pool a mod came from stops mattering the moment it
 * is on the item.
 *
 * Junk needs only its side, because junk mods are interchangeable; a target needs its index, because
 * removing target *i* leads somewhere different from removing target *j*. Codes 0/1/2 are unchanged
 * from the old axis so the key format keeps its shape.
 */
export type FlagCode = number;

export const FLAG_NONE: FlagCode = 0;
export const FLAG_JUNK_PREFIX: FlagCode = 1;
export const FLAG_JUNK_SUFFIX: FlagCode = 2;
/** A flagged TARGET is `FLAG_TARGET + its index`, so the axis is 3 + n wide at its very widest. */
export const FLAG_TARGET: FlagCode = 3;

export const flagTarget = (i: number): FlagCode => FLAG_TARGET + i;
/** The flagged target's index, or -1 when the flag is absent or sits on junk. */
export const flaggedTarget = (f: FlagCode): number => (f >= FLAG_TARGET ? f - FLAG_TARGET : -1);
export const flagJunkSide = (side: 'prefix' | 'suffix'): FlagCode =>
  (side === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX);

/** Nominal type for state keys: a string encoding (present:blocked:jp:js:flagged:rarity). */
export type StateKey = string & { readonly __brand: 'StateKey' };

export interface McState {
  readonly present: number;
  readonly blocked: number;
  /** Junk prefixes, INCLUDING a flagged one — the flag marks a junk mod, it does not add a slot. */
  readonly jp: number;
  readonly js: number;
  readonly flagged: FlagCode;
  readonly rarity: McRarity;
  /**
   * A jewel's crafted "+1 allowed" modifier, from a Potent Liquid Contempt: 0 none; 1 = the PREFIX "+1 Suffix
   * Modifier allowed" (it takes a prefix slot, and the jewel may hold one more suffix); 2 = the SUFFIX "+1
   * Prefix Modifier allowed". Removable like any mod; what it allowed stays on (the maintainer, 2026-11-15).
   * Absent on every other craft, whose keys stay exactly as they were.
   */
  readonly extra?: Extra;
  /**
   * Which mod a Fracturing Orb locked (`FracCode`), on a craft that can play one. Absent everywhere
   * else, and every key without it is spelt exactly as before.
   */
  readonly frac?: FracCode;
  /**
   * How many junk mods per side sit BELOW EVERY TARGET'S LEVEL (`LowCode`), on a craft that plays the
   * Omen of Whittling (markovWhittle.ts). Absent everywhere else, and every key without it is spelt
   * exactly as before.
   */
  readonly lo?: LowCode;
  /**
   * On a craft that whittles only after the fracture (`ActionSpaceParams.whittleAfterFracture`): the item
   * still holds a mod whose level nothing tracks, from before the fracture, so no Whittled Chaos is played
   * and no level is read. Spelt as a `?` after the fracture code; absent everywhere else.
   */
  readonly unknown?: true;
  /**
   * The item holds a Mark of the Abyssal Lord (Essence of the Abyss), waiting for a bone to replace it. The
   * counts are those of the item WITHOUT the Mark: the bone takes the Mark off and draws as it would on that
   * item, so the Mark's own side never matters and is not kept. Spelt as a leading `!`; absent everywhere else.
   */
  readonly mark?: true;
  /**
   * Halfway through a bone on a full item: "If modifiers are full then a random modifier is also removed" (the game's
   * Desecration text). The bone is paid for and the random mod is off; what it adds comes next, bone number `pend`
   * (`fullBones`, markovActions.ts), since which offer to keep depends on what came off. Never an item a player holds:
   * whatever is shown folds it into its bone (`foldedOutcomes`, markovRoute.ts). Always with `mark`, so nothing else is
   * offered on it; spelt as a letter after the `!`.
   */
  readonly pend?: number;
}

/**
 * Where the junk sits against the LEVEL LINES of an Omen of Whittling craft: the distinct levels the
 * targets accept, ascending, l[0] < l[1] < … < l[K−1] (`whittleFloorOf`). Bucket b holds the junk rolled
 * at an item level in [l[b−1], l[b]) (bucket 0: below every line), per side. Junk at or above the top line
 * is in no bucket: it is the rest of the side's plain junk. A target on the item sits at or above its own
 * accepted level, so junk in bucket b is lower than every target accepting l[b] or more: the omen takes it
 * before any of those. Where nothing on the item is provably lowest, the model assumes a target goes.
 *
 * The counts are of plain junk: never the mod a bone placed, nor one the craft's Fracturing Orb locked.
 * Packed one base-8 digit per (side, bucket): digit `side · K + b`, prefix side 0. 0 means no junk in any
 * bucket (or no Whittling axis). With one line this is `prefixes + 8 · suffixes`.
 *
 * The bone's junk mod has a level too (every desecrated mod has its own: 65 for the carved ones, 1 for the
 * abyss ones on jewellery; an ordinary mod a bone placed keeps its tier's), so it carries its own bucket,
 * one digit above the counts (`flagLowOf`): b + 1, or 0 when it sits above every line or nothing is flagged.
 * And so does each `blocked` position — an off-tier roll of a wanted family, or a sibling of it — one digit
 * per position above that (`blockedLowOf`), while the number stays exact (`tracksBlocked`).
 */
export type LowCode = number;
const LOW_SIDE = { prefix: 0, suffix: 1 } as const;
/**
 * 8^n for every digit a `LowCode` can have (`tracksBlocked`: 17 at most), read from a table: worked out on every
 * state's spelling, `8 ** n` was ~4% of a held Boots' solve (2026-12-03). The table holds the very numbers
 * `8 ** n` gives (exact powers of two), so nothing it spells moves; past it, `8 ** n` as before.
 */
const POW8 = Float64Array.from({ length: 20 }, (_, n) => 8 ** n);
const pow8 = (n: number): number => (n < 20 ? POW8[n]! : 8 ** n);
const lowDigit = (k: number, side: 'prefix' | 'suffix', b: number): number => pow8(LOW_SIDE[side] * k + b);
/** Junk on `side` in bucket `b`, of `k` lines. */
export const lowAt = (lo: LowCode | undefined, k: number, side: 'prefix' | 'suffix', b: number): number =>
  Math.floor((lo ?? 0) / lowDigit(k, side, b)) % 8;
/** Junk on `side` in any bucket (below the top line). */
export const lowOn = (lo: LowCode | undefined, k: number, side: 'prefix' | 'suffix'): number => {
  let t = 0;
  for (let b = 0; b < k; b++) t += lowAt(lo, k, side, b);
  return t;
};
/** One more (`d` = 1) or one fewer (`d` = −1) junk on `side` in bucket `b`. */
export const bumpLow = (lo: LowCode | undefined, k: number, side: 'prefix' | 'suffix', b: number, d: 1 | -1): LowCode =>
  (lo ?? 0) + d * lowDigit(k, side, b);
/** Where the counts end: the bone's junk mod's bucket sits in the digit above them. */
const digitAt = (lo: LowCode | undefined, d: number): number => Math.floor((lo ?? 0) / d) % 8;
const setDigit = (lo: LowCode | undefined, d: number, b: number, k: number): LowCode =>
  (lo ?? 0) - digitAt(lo, d) * d + (b >= 0 && b < k ? (b + 1) * d : 0);
const flagDigit = (k: number): number => pow8(2 * k);
/** The bucket the bone's junk mod sits in (`b` < k), or −1: above every line, or no flagged junk. */
export const flagLowOf = (lo: LowCode | undefined, k: number): number => (k > 0 ? digitAt(lo, flagDigit(k)) - 1 : -1);
/** `lo` with the bone's junk mod in bucket `b` (−1: above every line, or none). */
export const withFlagLow = (lo: LowCode | undefined, k: number, b: number): LowCode =>
  (k > 0 ? setDigit(lo, flagDigit(k), b, k) : lo ?? 0);
const blockedDigit = (k: number, i: number): number => pow8(2 * k + 1 + i);
/**
 * Whether `lo` can carry a bucket for every blocked position as well, exactly: 2k counts, the flag and n
 * positions are 2k + 1 + n base-8 digits, and 8^17 is the last power under 2^53.
 */
export const tracksBlocked = (k: number, n: number): boolean => k > 0 && k < 8 && 2 * k + 1 + n <= 17;
/** The bucket blocked position `i`'s mod sits in (`b` < k), or −1: above every line, or not tracked. */
export const blockedLowOf = (lo: LowCode | undefined, k: number, i: number): number =>
  (k > 0 ? digitAt(lo, blockedDigit(k, i)) - 1 : -1);
/** `lo` with blocked position `i`'s mod in bucket `b` (−1: above every line, or not blocked). */
export const withBlockedLow = (lo: LowCode | undefined, k: number, i: number, b: number): LowCode =>
  (k > 0 ? setDigit(lo, blockedDigit(k, i), b, k) : lo ?? 0);
/** One line's packing, kept for its readers: `lp` prefixes and `ls` suffixes below it. */
export const packLow = (lp: number, ls: number): LowCode => lp + 8 * ls;
export const lowPrefixes = (s: { readonly lo?: LowCode }, k = 1): number => lowOn(s.lo, k, 'prefix');
export const lowSuffixes = (s: { readonly lo?: LowCode }, k = 1): number => lowOn(s.lo, k, 'suffix');

/**
 * Junk on `side` that is neither the bone's flagged mod nor the fractured one — what `lo` can count.
 * (The flagged and the locked mod may be the same mod, `FRAC_FLAGGED_JUNK`.)
 */
export function plainJunk(s: McState, side: 'prefix' | 'suffix'): number {
  const count = side === 'prefix' ? s.jp : s.js;
  const flaggedHere = s.flagged === flagJunkSide(side);
  const lockedHere = fracJunkSide(s) === side;
  const sameMod = s.frac === FRAC_FLAGGED_JUNK;
  return Math.max(0, count - (flaggedHere ? 1 : 0) - (lockedHere && !sameMod ? 1 : 0));
}

/**
 * Every spelling of a state with some of its plain junk in the buckets (`lo`), for a craft that plays
 * Whittling — Magic ones too, since junk a Transmute rolls is still on the item once a Regal makes it Rare.
 * The state itself (no junk in any bucket) is not repeated. `lines` is the number of lines; `live[side][b]`
 * false marks a bucket no junk on that side can ever land in, which is left out (default: all live).
 */
export function lowVariants(k: StateKey, lines = 1, live?: LiveBuckets): StateKey[] {
  const s = decodeState(k);
  if (s.rarity === 'normal' || s.lo) return [];
  const mp = plainJunk(s, 'prefix');
  const ms = plainJunk(s, 'suffix');
  // The bone's junk mod, unless the craft's Fracturing Orb locked it: then nothing removes it.
  const flagSide = s.frac === FRAC_FLAGGED_JUNK ? undefined
    : s.flagged === FLAG_JUNK_PREFIX ? 'prefix' as const : s.flagged === FLAG_JUNK_SUFFIX ? 'suffix' as const : undefined;
  const flagAt = [-1];
  if (flagSide) for (let b = 0; b < lines; b++) if (!live || live.flagged[flagSide][b] === true) flagAt.push(b);
  // Each blocked position's bucket, where `lo` carries them — never a locked one's, which nothing removes.
  let blockedCodes: LowCode[] = [0];
  if (live?.blocked && tracksBlocked(lines, live.blocked.length)) {
    const locked = lockedTargets(s.frac);
    for (let i = 0; i < live.blocked.length; i++) {
      if (!has(s.blocked, i) || has(locked, i)) continue;
      const at = live.blocked[i]!;
      const next: LowCode[] = [];
      for (const c of blockedCodes) for (let b = 0; b < lines; b++) if (at[b] === true) next.push(withBlockedLow(c, lines, i, b));
      blockedCodes = [...blockedCodes, ...next];
    }
  }
  if (mp + ms === 0 && flagAt.length === 1 && blockedCodes.length === 1) return [];
  const bar = k.indexOf('|');
  const head = bar < 0 ? k : k.slice(0, bar);
  const tail = bar < 0 ? '' : k.slice(bar);
  // Every way to put at most `m` junk into the side's live buckets, as that side's part of the code.
  const splits = (side: 'prefix' | 'suffix', m: number): LowCode[] => {
    let codes: { code: LowCode; used: number }[] = [{ code: 0, used: 0 }];
    for (let b = 0; b < lines; b++) {
      if (live && live[side][b] !== true) continue;
      const next: { code: LowCode; used: number }[] = [];
      for (const c of codes) {
        for (let x = 0; c.used + x <= m; x++) next.push({ code: c.code + x * lowDigit(lines, side, b), used: c.used + x });
      }
      codes = next;
    }
    return codes.map((c) => c.code);
  };
  const out: StateKey[] = [];
  for (const p of splits('prefix', mp)) {
    for (const q of splits('suffix', ms)) {
      for (const f of flagAt) {
        for (const bl of blockedCodes) {
          const code = withFlagLow(p + q + bl, lines, f);
          if (code > 0) out.push(`${head}~${code}${tail}` as StateKey);
        }
      }
    }
  }
  return out;
}

/**
 * Whether `k` is one of `lowVariants` of its own level-free spelling — the same test, without listing them.
 * A craft that tracks levels can have millions of spellings, nearly all of which nothing reaches, so the
 * solve builds only what it reaches and asks this of each new key (markovFromItem.ts). `n` is the number of
 * positions, for the blocked digits. Agreement with `lowVariants` is tested (markovWhittle.test.ts).
 */
export function isLowVariant(k: StateKey, lines: number, n: number, live?: LiveBuckets): boolean {
  const s = decodeState(k);
  const lo = s.lo ?? 0;
  if (!lo || s.rarity === 'normal' || lines <= 0) return false;
  const tracked = live?.blocked !== undefined && tracksBlocked(lines, live.blocked.length);
  // Nothing above the last digit this craft spells.
  if (lo >= 8 ** (2 * lines + 1 + (tracked ? n : 0))) return false;
  for (const side of ['prefix', 'suffix'] as const) {
    let used = 0;
    for (let b = 0; b < lines; b++) {
      const c = lowAt(lo, lines, side, b);
      if (c > 0 && live && live[side][b] !== true) return false;
      used += c;
    }
    if (used > plainJunk(s, side)) return false;
  }
  const f = flagLowOf(lo, lines);
  if (f >= lines) return false;
  if (f >= 0) {
    const flagSide = s.frac === FRAC_FLAGGED_JUNK ? undefined
      : s.flagged === FLAG_JUNK_PREFIX ? 'prefix' as const : s.flagged === FLAG_JUNK_SUFFIX ? 'suffix' as const : undefined;
    if (!flagSide || (live && live.flagged[flagSide][f] !== true)) return false;
  }
  if (tracked) {
    const locked = lockedTargets(s.frac);
    for (let i = 0; i < n; i++) {
      const d = blockedLowOf(lo, lines, i);
      if (d < 0) continue;
      if (d >= lines || !has(s.blocked, i) || has(locked, i) || live.blocked[i]![d] !== true) return false;
    }
  }
  return true;
}

/** Which level buckets junk can sit in (`liveBuckets`): plain junk per side, and the bone's junk mod's. */
export interface LiveBuckets {
  readonly prefix: readonly boolean[];
  readonly suffix: readonly boolean[];
  readonly flagged: Readonly<Record<'prefix' | 'suffix', readonly boolean[]>>;
  /** Per position, the buckets an off-tier roll of it (or a sibling of it) can sit in. Absent: not tracked. */
  readonly blocked?: readonly (readonly boolean[])[];
}

/**
 * WHICH mod a Fracturing Orb locked, mirroring the desecration flag: junk needs only its side, a
 * position needs its index. The locked mod stays counted where it was (`jp`/`js`, or its present or
 * blocked bit), so slot accounting and the goal test read it as they always did; only removals skip it.
 *
 * Only a craft that starts with nothing fractured carries this axis: an item holding a fractured mod
 * cannot take the orb ("Cannot be used on Fractured items", poe2db), and a start that already holds one
 * is folded into the craft instead (TODO 28).
 */
export type FracCode = number;
export const FRAC_NONE: FracCode = 0;
/** A junk prefix (suffix) that is NOT the one a bone flagged. */
export const FRAC_JUNK_PREFIX: FracCode = 1;
export const FRAC_JUNK_SUFFIX: FracCode = 2;
/** The junk mod a bone flagged (its side is the flag's): it, and so the flag, can never come off. */
export const FRAC_FLAGGED_JUNK: FracCode = 3;
/** Position i (present or blocked) is `FRAC_TARGET + i`. */
export const FRAC_TARGET: FracCode = 4;
export const fracTarget = (i: number): FracCode => FRAC_TARGET + i;
/**
 * SEVERAL Forgemarks reforged at once (markovForgemark.ts `multiForgemarkOutcomes`): every mod they made is a wanted
 * one, locked at its tier, and `FRAC_MULTI + mask` names them all (two or more bits). The single codes above stay as
 * they were, so every key a one-lock plan names is spelt exactly as before.
 */
export const FRAC_MULTI: FracCode = 1 << 20;
/**
 * Several marks reforged and at least one made a mod the craft cannot use (junk, or a wanted family below its tier):
 * locked forever, so the item is given up on (`lockedDead`), as a single junk lock is. Which mod it was never matters.
 */
export const FRAC_MULTI_DEAD: FracCode = FRAC_MULTI;
/** The code for wanted positions `mask` (two or more) all locked. */
export const fracTargets = (mask: number): FracCode => FRAC_MULTI + mask;
/** The locked position's index, or -1 (also -1 for several: read `lockedTargets`). */
export const fracturedTarget = (f: FracCode | undefined): number =>
  (f !== undefined && f >= FRAC_TARGET && f < FRAC_MULTI ? f - FRAC_TARGET : -1);
/** Every locked wanted position, as a mask: one bit for a single lock, several for marks reforged together. */
export const lockedTargets = (f: FracCode | undefined): number => {
  if (f === undefined || f < FRAC_TARGET) return 0;
  return f >= FRAC_MULTI ? f - FRAC_MULTI : 1 << (f - FRAC_TARGET);
};
/** The key of a state with its fracture code: unchanged when nothing is fractured. */
export const withFrac = (key: StateKey, frac: FracCode | undefined, unknown = false): StateKey =>
  (frac ? `${key}|${frac}${unknown ? '?' : ''}` as StateKey : key);
/**
 * Whether a locked item still holds a mod a level could matter for that is not the lock: junk, or an off-tier
 * roll. On a craft that whittles only after the fracture, the ones on the item at the fracture are of unknown
 * level, so the item stays `unknown` until none of these is left (`McState.unknown`).
 */
export const holdsUntracked = (s: Pick<McState, 'jp' | 'js' | 'blocked' | 'flagged' | 'frac'>): boolean => {
  const lockedJunk = s.frac === FRAC_JUNK_PREFIX || s.frac === FRAC_JUNK_SUFFIX
    || (s.frac === FRAC_FLAGGED_JUNK && (s.flagged === FLAG_JUNK_PREFIX || s.flagged === FLAG_JUNK_SUFFIX)) ? 1 : 0;
  return s.jp + s.js - lockedJunk > 0 || (s.blocked & ~lockedTargets(s.frac)) !== 0;
};
/** The side whose junk holds a locked mod, if any. */
export const fracJunkSide = (s: McState): 'prefix' | 'suffix' | undefined => {
  if (s.frac === FRAC_JUNK_PREFIX) return 'prefix';
  if (s.frac === FRAC_JUNK_SUFFIX) return 'suffix';
  if (s.frac === FRAC_FLAGGED_JUNK) return s.flagged === FLAG_JUNK_PREFIX ? 'prefix' : s.flagged === FLAG_JUNK_SUFFIX ? 'suffix' : undefined;
  return undefined;
};

/**
 * Every fractured spelling of a Rare state of the lattice: each mod on it locked in turn, one at a time.
 * Junk with a flagged mod on its side splits in two (the flagged one, or another), as removal does.
 */
export function fracturedVariants(k: StateKey, n: number): StateKey[] {
  const s = decodeState(k);
  if (s.rarity !== 'rare' || s.frac) return [];
  const out: StateKey[] = [];
  const junk = (count: number, side: 'prefix' | 'suffix'): void => {
    if (count <= 0) return;
    const flaggedHere = s.flagged === flagJunkSide(side);
    if (flaggedHere) out.push(withFrac(k, FRAC_FLAGGED_JUNK));
    if (!flaggedHere || count > 1) out.push(withFrac(k, side === 'prefix' ? FRAC_JUNK_PREFIX : FRAC_JUNK_SUFFIX));
  };
  junk(s.jp, 'prefix');
  junk(s.js, 'suffix');
  for (let i = 0; i < n; i++) if (has(s.present | s.blocked, i)) out.push(withFrac(k, fracTarget(i)));
  return out;
}

/**
 * See `McState.extra`. 3 + i = target position i is on the item as the CRAFTED mod a liquid emotion added.
 * -1 / -2 = a crafted mod nobody asked for sits on the prefix / suffix side: what Potent Liquid Ferocity
 * leaves when it lands the mod you did not want. It takes a slot and is removable; Contempt's takes one for good
 * (it comes fractured, comesFractured.ts).
 * Either way an item holds one crafted modifier at a time (0.5.0), so the axis has one value at a time.
 */
export type Extra = number;
/** The target position an emotion placed as the jewel's crafted mod, or -1. */
/** Potent Liquid Contempt's two crafted mods on a real jewel: the PREFIX one is `extra` 1, the SUFFIX one `extra` 2. */
export { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD };
export const craftedTargetOf = (s: McState): number => (s.extra !== undefined && s.extra >= 3 ? s.extra - 3 : -1);
/** The extra slots a state's "+1 allowed" mod grants: a suffix for the prefix one, a prefix for the suffix one. */
export const capBonus = (s: McState): { readonly prefix: number; readonly suffix: number } =>
  ({ prefix: s.extra === 2 ? 1 : 0, suffix: s.extra === 1 ? 1 : 0 });

// Rarity is the LAST field and defaults to 'rare', so every existing call site keeps its meaning —
// the from-item craft this model was built for is Rare throughout.
export const encodeState = (
  present: number, blocked: number, jp: number, js: number, flagged: FlagCode = FLAG_NONE,
  rarity: McRarity = 'rare',
  extra: Extra = 0,
  /** Junk below every target's level (`LowCode`); 0, the default, is spelt as nothing at all. */
  lo: LowCode = 0,
): StateKey => {
  // The crafted-target mark lives only while that target is on the item and was not placed by a bone: a
  // removal that took it, by any route, frees the item's one crafted slot (and a bone's mod is never it).
  const x = extra >= 3 && ((present & (1 << (extra - 3))) === 0 || flagged === FLAG_TARGET + extra - 3) ? 0 : extra;
  return `${present}:${blocked}:${jp}:${js}:${flagged}:${RARITY_CODE[rarity]}${x ? `:${x}` : ''}${lo ? `~${lo}` : ''}` as StateKey;
};

/**
 * `encodeState`, or a stand-in that rewrites the state as it encodes.
 *
 * The action space builds every successor through one of these, which is what lets state
 * canonicalisation (markovSymmetry.ts) happen in a single place instead of at each of the two dozen
 * sites that name a successor.
 */
export type StateEncoder = typeof encodeState;

/** The key of `key`'s state with a Mark of the Abyssal Lord on it (`McState.mark`). */
export const withMark = (key: StateKey): StateKey => (key.startsWith('!') ? key : `!${key}` as StateKey);
/** The key of `key`'s state halfway through bone number `v` on a full item (`McState.pend`). */
export const withPend = (key: StateKey, v: number): StateKey => `!${String.fromCharCode(97 + v)}${key}` as StateKey;
/** Whether a key is such a half-done bone's. */
export const isPend = (key: string): boolean => key.startsWith('!') && key.charCodeAt(1) >= 97;
/** The key without its Mark. */
export const withoutMark = (key: StateKey): StateKey => (key.startsWith('!') ? key.slice(isPend(key) ? 2 : 1) as StateKey : key);

/** The fields of a key's head (`decodeState`), reused: read before the next call. */
const decodeFields: number[] = [0, 0, 0, 0, 0, 0, 0];

/**
 * A key read back into its state. The head's fields are read one by one rather than split into an array and mapped
 * (the same `Number` of the same text, a field the key lacks left undefined, as the split left it), and the optional
 * fields added in the same order without a spread each: the same state, without the arrays, iterators and objects
 * that were thrown away on every read (4.6 GB on a 4-mod Boots' step 2 able to start over, 2026-12-12).
 */
export const decodeState = (marked: StateKey): McState => {
  const mark = marked.startsWith('!');
  const pend = mark && marked.charCodeAt(1) >= 97 ? marked.charCodeAt(1) - 97 : -1;
  const k = mark ? marked.slice(pend >= 0 ? 2 : 1) : marked;
  const bar = k.indexOf('|');
  const unknown = bar >= 0 && k.endsWith('?');
  const frac = bar < 0 ? 0 : Number(k.slice(bar + 1, unknown ? -1 : undefined));
  const head = bar < 0 ? k : k.slice(0, bar);
  const tilde = head.indexOf('~');
  const lo = tilde < 0 ? 0 : Number(head.slice(tilde + 1));
  const body = tilde < 0 ? head : head.slice(0, tilde);
  const f = decodeFields;
  let n = 0;
  for (let pos = 0; n < 7;) {
    const c = body.indexOf(':', pos);
    f[n++] = Number(body.slice(pos, c < 0 ? body.length : c));
    if (c < 0) break;
    pos = c + 1;
  }
  const extra = n > 6 ? f[6] : undefined;
  const s: { -readonly [P in keyof McState]: McState[P] } = {
    present: (n > 0 ? f[0] : undefined)!, blocked: (n > 1 ? f[1] : undefined)!, jp: (n > 2 ? f[2] : undefined)!,
    js: (n > 3 ? f[3] : undefined)!, flagged: (n > 4 ? f[4] : undefined)!, rarity: RARITY_BY_CODE[(n > 5 ? f[5] : undefined)!]!,
  };
  if (extra) s.extra = extra;
  if (frac) s.frac = frac;
  if (lo) s.lo = lo;
  if (unknown) s.unknown = true;
  if (mark) s.mark = true;
  if (pend >= 0) s.pend = pend;
  return s;
};

/** Distribution over next states, keyed by state key. Probabilities sum to 1 (or the map is empty). */
export type Dist = Map<StateKey, number>;

export function addTo(d: Dist, k: StateKey, p: number): void { d.set(k, (d.get(k) ?? 0) + p); }

// ── Slot accounting ─────────────────────────────────────────────────────────────────────────────

/** How many of `sideIdx`'s targets are set in `mask`. */
export const countSide = (mask: number, sideIdx: readonly number[]): number =>
  sideIdx.filter((i) => has(mask, i)).length;

/** Which side each target sits on, as index lists into the target array (built once per solve). */
export interface SideIndex {
  readonly prefix: readonly number[];
  readonly suffix: readonly number[];
}

export function sideIndexOf(list: readonly McTarget[]): SideIndex {
  return {
    prefix: list.map((t, i) => (t.type === 'prefix' ? i : -1)).filter((i) => i >= 0),
    suffix: list.map((t, i) => (t.type === 'suffix' ? i : -1)).filter((i) => i >= 0),
  };
}

/**
 * Prefix slots in use: targets present or blocked on that side, plus its junk.
 *
 * No separate term for the flagged mod any more. It used to need one, because `desJunk` described a
 * desecrated-pool mod held OUTSIDE the jp/js counters; now the flag simply marks one of the mods
 * already counted here, so counting it again would have the item hold a phantom extra affix.
 */
export const prefUsed = (s: McState, side: SideIndex): number =>
  countSide(s.present, side.prefix) + countSide(s.blocked, side.prefix) + s.jp + (extraOn(s) === 'prefix' ? 1 : 0);

export const sufUsed = (s: McState, side: SideIndex): number =>
  countSide(s.present, side.suffix) + countSide(s.blocked, side.suffix) + s.js + (extraOn(s) === 'suffix' ? 1 : 0);

/** The side a state's own unwanted crafted mod sits on: Contempt's (1, 2) or Ferocity's (-1, -2). */
export const extraOn = (s: McState): 'prefix' | 'suffix' | undefined =>
  (s.extra === 1 || s.extra === -1 ? 'prefix' : s.extra === 2 || s.extra === -2 ? 'suffix' : undefined);

/** Target families occupied (present OR blocked) — excluded from the add denominator (family exclusion). */
export function occupiedFamilies(present: number, blocked: number, list: readonly McTarget[]): Set<string> {
  const s = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    if (has(present, i) || has(blocked, i)) for (const f of familiesOf(representative(list[i]!))) s.add(f);
  }
  return s;
}

/**
 * Every way to have each of `n` positions absent, present or blocked with at most `capP` and `capS` of them on the
 * item, packed `present · 2^26 + blocked` and in ascending order: present first, then blocked, as two nested loops over
 * the masks would list them. Those loops are 4^n long, a million million at the 20 positions the format allows; an item
 * holds three a side, so the ones that fit are few thousand.
 */
function arrangements(n: number, side: SideIndex, capP: number, capS: number, neverBlocked: number): number[] {
  const out: number[] = [];
  const isPrefix = new Set(side.prefix);
  const walk = (i: number, present: number, blocked: number, p: number, s: number): void => {
    if (p > capP || s > capS) return;
    if (i === n) { out.push(present * 2 ** 26 + blocked); return; }
    walk(i + 1, present, blocked, p, s);
    const [p1, s1] = isPrefix.has(i) ? [p + 1, s] : [p, s + 1];
    walk(i + 1, present | bit(i), blocked, p1, s1);
    if (!has(neverBlocked, i)) walk(i + 1, present, blocked | bit(i), p1, s1);
  };
  walk(0, 0, 0, 0, 0);
  return out.sort((a, b) => a - b);
}

/**
 * Every legal state of the lattice. A target is present XOR blocked (never both), and neither side can
 * hold more than MAX_PER_SIDE mods counting targets and junk together.
 *
 * `desecratable` gates the flag axis: when no desecration is in play it collapses to FLAG_NONE alone,
 * so a craft that never touches desecration keeps exactly the state space (and the solve time) it had
 * before desecration was modelled at all.
 *
 * The flag is only ever emitted where it could actually sit — junk sides that hold junk, targets that
 * are on the item. That pruning is what keeps the axis near 3x rather than the 3 + n its width
 * suggests: most states have only a handful of mods for a bone to have marked.
 */
export function enumerateStates(
  n: number, side: SideIndex, desecratable = false,
  /**
   * Which rarities the craft can occupy. Defaults to Rare alone, which is every from-item craft and
   * keeps that state space (and its solve time) exactly as it was. A from-white craft passes all
   * three: it starts Normal with nothing on it and climbs.
   */
  rarities: readonly McRarity[] = ['rare'],
  /**
   * Sets of targets that share a family, as bitmasks — at most one of each set can ever be on the item.
   *
   * Empty for every craft that predates slot alternatives, because two targets sharing a family were
   * rejected outright. A slot whose alternatives are siblings (`#% increased Fire / Cold / Lightning
   * Damage` are one family, `WeaponDamageTypePrefix`) makes them the ordinary case, and without this
   * the lattice carries a state for every combination the item could never hold: 3^3 = 27 arrangements
   * of a three-way sibling slot where only 7 are real. Those states are unreachable and would be
   * pruned later by `canFinish` — but not before `actionsOf`, the dominant cost of the whole solve, had
   * been paid on every one of them.
   *
   * Sound only because family exclusion is enforced in the ACTION space too (`excluded` in pool.ts),
   * so nothing can transition into what is removed here. `markovFromItem` asserts that closure when it
   * compiles outcomes to indices.
   */
  conflicts: readonly number[] = [],
  /**
   * Which `(present, blocked)` arrangements are the CANONICAL spelling of their situation.
   *
   * A different job from `conflicts`, which deletes states the item could never hold. These states are
   * all perfectly reachable — they are the same situation written two ways. When a slot's alternatives
   * are interchangeable (`Gain % as Extra Cold` and `… Lightning` are sole members of their families
   * with identical tier tables), `(Cold present, Lightning blocked)` and `(Cold blocked, Lightning
   * present)` behave identically forever after, so only one of them is built. Supplied by
   * markovSymmetry.ts, which also builds the encoder that maps every outcome onto the survivor — one
   * definition, so the lattice and the transitions cannot disagree about which spelling won.
   *
   * Absent for every craft with nothing interchangeable, which leaves the lattice exactly as it was.
   */
  canonical?: (present: number, blocked: number) => boolean,
  /**
   * The base's per-side limits (`limitsOf`), which a socketed rune may have raised. Defaults to the
   * game's three a side, which leaves every craft that carries no rune with exactly the state space
   * it had before.
   */
  limits: SideCounts & { readonly magic?: SideCounts } = { prefixes: MAX_PER_SIDE, suffixes: MAX_PER_SIDE },
  /**
   * A jewel a Potent Liquid Contempt can reach: Rare states also come with its "+1 allowed" mod on either
   * side (that side holding it, the other one more), and without it one side may sit one over its cap: what was
   * left when that mod was knocked off, before 1.0 made it fractured (comesFractured.ts), now never reached. Absent everywhere else: the lattice is exactly as it was.
   */
  extraSlots = false,
  /** Positions a liquid emotion can place as the jewel's crafted mod (`extra` = 3 + i while it is on). */
  craftedTargets: readonly number[] = [],
  /** Sides Potent Liquid Ferocity can leave an unwanted crafted mod on (`extra` -1 prefix, -2 suffix). */
  craftedJunk: readonly (-1 | -2)[] = [],
  /** Positions nothing can block (`Mod.standIn`), as a mask. */
  neverBlocked = 0,
): StateKey[] {
  const out: StateKey[] = [];
  for (const rarity of rarities) {
    const capP = perSideCap(rarity, limits.prefixes, limits.magic?.prefixes);
    const capS = perSideCap(rarity, limits.suffixes, limits.magic?.suffixes);
    for (const at of arrangements(n, side, capP + (extraSlots ? 1 : 0), capS + (extraSlots ? 1 : 0), neverBlocked)) {
      {
        const present = Math.floor(at / 2 ** 26);
        const blocked = at % 2 ** 26;
        // Two mods of one family cannot sit on an item together, whether either is at its tier
        // (`present`) or below it (`blocked`) — a below-tier roll occupies the family just as firmly.
        if (conflicts.length > 0) {
          const held = present | blocked;
          let clash = false;
          for (const m of conflicts) if (popcount(held & m) > 1) { clash = true; break; }
          if (clash) continue;
        }
        if (canonical && !canonical(present, blocked)) continue;
        const tp = countSide(present, side.prefix) + countSide(blocked, side.prefix);
        const ts = countSide(present, side.suffix) + countSide(blocked, side.suffix);
        if (tp > capP + (extraSlots ? 1 : 0) || ts > capS + (extraSlots ? 1 : 0)) continue;
        // Every target on the item is somewhere a bone could have left its mark.
        const onItem = present | blocked;
        const extras: Extra[] = rarity !== 'rare' ? [0]
          : [0, ...(extraSlots ? [1, 2] : []), ...craftedTargets.filter((i) => has(present, i)).map((i) => 3 + i), ...craftedJunk];
        for (const extra of extras) {
        // With the mod: its side holds it, the other side one more. Without it on a Contempt jewel: either
        // side may be one over (never both), which only the mod's removal can leave behind.
        // Ferocity's unwanted mod takes a slot of its side and grants nothing.
        const over = extraSlots && rarity === 'rare' ? 1 : 0;
        const maxP = extra === 1 ? capP - 1 : extra === 2 ? capP + 1 : capP + over - (extra === -1 ? 1 : 0);
        const maxS = extra === 2 ? capS - 1 : extra === 1 ? capS + 1 : capS + over - (extra === -2 ? 1 : 0);
        const plain = extra !== 1 && extra !== 2;
        const heldP = extra === -1 ? 1 : 0;
        const heldS = extra === -2 ? 1 : 0;
        if (tp > maxP || ts > maxS) continue;
        for (let jp = 0; jp + tp <= maxP; jp++) {
          for (let js = 0; js + ts <= maxS; js++) {
            if (plain && jp + tp + heldP > capP && js + ts + heldS > capS) continue;
            const flags: FlagCode[] = [FLAG_NONE];
            if (desecratable) {
              if (jp > 0) flags.push(FLAG_JUNK_PREFIX);
              if (js > 0) flags.push(FLAG_JUNK_SUFFIX);
              for (let i = 0; i < n; i++) if (has(onItem, i)) flags.push(flagTarget(i));
            }
            for (const flagged of flags) out.push(encodeState(present, blocked, jp, js, flagged, rarity, extra));
          }
        }
        }
      }
    }
  }
  return out;
}

/**
 * The MDP's ACCEPTING CONDITION: every slot filled, and nothing on the item but what you allowed.
 *
 * This replaced a precomputed set of literal goal keys built from `present === (1<<n)-1`. That form
 * could only express a CONJUNCTION — every named mod, all at once — which is exactly the assumption
 * slot alternatives break: with `slot 3 = {Cold, Lightning, Chaos}` the finished item never holds all
 * three, and under the old goal it held none of them either, because the state demanding all three at
 * once has four prefixes and `enumerateStates` (rightly) never emits it. The solve then reported the
 * goal unreachable.
 *
 * A `blocked` position is a NAMED target rolled below the tier you asked for (or a mod of its family on its side).
 * Usually its slot is then unmet, and the slot test below refuses the item however relaxed `spare` is. But another
 * member of the slot can fill it with the low roll still there: an essence's copy excludes no rolled mod of its family
 * (`familiesOf`), and a resistance a Flux will turn is another family. The low roll is then a mod nobody asked for, so
 * it counts against the free slots of its side, as junk does. The state keeps it as `blocked`, not junk: its family
 * stays out of the pool and a removal still frees it. Until 2026-12-29 any blocked position refused the item, and a
 * plan went on crafting one that held everything asked for.
 *
 * `jp`/`js` within `spare` are accepted. At the default `NO_SPARE` that is `=== 0` — the finished item
 * is exactly what was asked for, with no off-tier roll to annul and no junk riding along — so every
 * craft without free slots keeps precisely the goal set it had. Two members of one slot both being
 * present is fine and accepted — you wanted either, you got both — though on a target that fills all
 * six slots the side cap makes it unreachable anyway.
 *
 * With every slot a singleton and no free slots this is precisely the old goal set, which
 * `markovFromItem` asserts.
 */
export function isAccepting(
  s: McState, slotMasks: readonly number[], spare: Spare = NO_SPARE, obstacles: ObstacleMasks = NO_OBSTACLES,
  /** Positions each slot needs present, parallel to `slotMasks`; absent ⇒ one each. */
  needs?: readonly number[],
  /** Which side each position sits on, to count a blocked one there. Without it a blocked position refuses the item. */
  side?: SideIndex,
  /** Positions that are one mod made two ways, a mask each (`copyMasksOf`): counted once, the rest as junk. */
  copies: readonly number[] = [],
): boolean {
  if (s.rarity !== 'rare' || (s.blocked !== 0 && !side)) return false;
  const low = (positions: readonly number[] | undefined): number => (s.blocked !== 0 && positions ? countSide(s.blocked, positions) : 0);
  // An obstacle on the item is a mod the player did not ask for, which is what junk is — it merely
  // also happens to block a target. So it counts against the free slots exactly as junk does.
  // The crafted "+1 allowed" mod is a mod you did not ask for, so it counts against the free slots too, and so does a
  // low roll beside the mod that fills its slot (a low roll whose slot is NOT filled fails the slot test below).
  // And a second copy of a mod a slot of several already has (an Essence's Fire Resistance beside a rolled one).
  const twice = copies.length > 0 ? secondCopies(s.present, copies) : 0;
  const again = (positions: readonly number[] | undefined): number => (twice !== 0 && positions ? countSide(twice, positions) : 0);
  if (twice !== 0 && !side) return false;
  const jp = s.jp + popcount(s.present & obstacles.prefix) + (extraOn(s) === 'prefix' ? 1 : 0) + low(side?.prefix) + again(side?.prefix);
  const js = s.js + popcount(s.present & obstacles.suffix) + (extraOn(s) === 'suffix' ? 1 : 0) + low(side?.suffix) + again(side?.suffix);
  if (jp > spare.prefixes || js > spare.suffixes || (spare.total !== undefined && jp + js > spare.total)) return false;
  for (let k = 0; k < slotMasks.length; k++) {
    if (popcount(s.present & ~twice & slotMasks[k]!) < (needs?.[k] ?? 1)) return false;
  }
  return true;
}

/**
 * The positions of `present` that hold a mod the item already has in another copy (`copies`: a mask per mod that has
 * several). The first position of each stays the wanted one: the mod as the player named it.
 */
export function secondCopies(present: number, copies: readonly number[]): number {
  let twice = 0;
  for (const m of copies) {
    const on = present & m;
    twice |= on & (on - 1);
  }
  return twice;
}

/** Which positions are obstacles (markovSiblings.ts), per side — what `isAccepting` counts as junk. */
export interface ObstacleMasks {
  readonly prefix: number;
  readonly suffix: number;
}

/** No obstacles: every craft whose targets share a family with nothing on the other side. */
export const NO_OBSTACLES: ObstacleMasks = { prefix: 0, suffix: 0 };

/** How many slots this state has filled — the goal-progress count `distanceToGoal` works down from. */
export function slotsFilled(present: number, slotMasks: readonly number[]): number {
  let c = 0;
  for (const m of slotMasks) if ((present & m) !== 0) c++;
  return c;
}

/**
 * Does this state already carry a desecration-placed mod? An item holds at most one, so this is the
 * gate on desecrating again.
 *
 * One field read now. It used to also scan the masks for a target whose POOL was desecrated, which was
 * wrong twice over: it missed a bone that placed an ordinary mod (the common case, and the one that
 * actually blocks you), and it flagged a desecrated-pool target that a bone had not placed.
 */
export function hasDesecrated(s: McState): boolean {
  return s.flagged !== FLAG_NONE;
}

/**
 * Classify the START item's mods into (present, blocked, junk) plus which of them a Desecration
 * placed: a target at ≥ its wanted tier is present; the same target at too low a tier is blocked (its
 * family is taken, goal unmet); a DIFFERENT mod of a target's family on its side blocks it the same way
 * (`blocks`, markovSiblings.ts); any other mod that matches no target is junk on its side.
 *
 * The flag comes from `PlacedMod.desecrated`, which the caller sets — a bone-placed ORDINARY mod is
 * indistinguishable from an exalted one by inspection, so the app has to be told. A desecrated-POOL
 * mod is taken as flagged whether or not it was marked, since a Desecration is the only way one gets
 * onto an item. An item may carry at most one; a second is treated as ordinary rather than rejected,
 * because refusing to plan is a worse answer than planning the achievable part.
 */
export function classifyStart(
  data: PatchData, item: ItemState, list: readonly McTarget[], idxOf: ReadonlyMap<string, number>,
  /** Same-side family siblings → the position each one blocks (markovSiblings.ts). */
  blocks: ReadonlyMap<string, number> = new Map(),
  /**
   * The craft plays the Fracturing Orb, so a fractured mod on this item was locked BY the craft and is
   * read onto the `frac` axis instead of being folded out as part of the base. Only a solve whose start
   * held nothing fractured sets it; that start classifies the same either way.
   */
  dynamicFrac = false,
  /**
   * The craft plays the Omen of Whittling: put each side's junk into the bucket of the level lines its
   * tier's item level falls in (`whittleFloorOf`; one number is one line). A mod whose tier cannot be read
   * is counted above every line, the cautious reading.
   */
  whittleLines?: number | readonly number[],
  /** …and each blocked position's mod into its bucket too (`blockedLowOf`), when the solve tracks them. */
  trackBlocked = true,
): McState {
  let frac: FracCode = FRAC_NONE;
  // Several fractured mods (Forgemarks reforged together): how many, and the wanted ones at their tier among them.
  let locks = 0;
  let lockedWanted = 0;
  const lines = whittleLines === undefined ? undefined : typeof whittleLines === 'number' ? [whittleLines] : whittleLines;
  let lo: LowCode = 0;
  let present = 0;
  let blocked = 0;
  let jp = 0;
  let js = 0;
  let flagged: FlagCode = FLAG_NONE;
  let extra: Extra = 0;
  const place = (arr: ItemState['prefixes'], side: 'prefix' | 'suffix'): void => {
    // A blocked position's mod goes in the bucket its tier's level falls in, as junk does (`blockedLowOf`).
    const blockedLevel = (i: number, p: ItemState['prefixes'][number]): void => {
      if (!trackBlocked || lines === undefined || p.fractured === true || !tracksBlocked(lines.length, list.length)) return;
      const ilvl = data.mods.get(p.modId)?.tiers.find((t) => t.name === p.tierName)?.ilvl;
      const b = ilvl === undefined ? lines.length : lines.filter((l) => l <= ilvl).length;
      if (b < lines.length) lo = withBlockedLow(lo, lines.length, i, b);
    };
    for (const p of arr) {
      // Contempt's "+1 allowed" mod is the state's `extra` axis, not junk.
      if (p.modId === ALLOWED_SUFFIX_MOD && side === 'prefix') { extra = 1; continue; }
      if (p.modId === ALLOWED_PREFIX_MOD && side === 'suffix') { extra = 2; continue; }
      const fromDesecration = p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated';
      const i = idxOf.get(p.modId);
      if (i === undefined) {
        // A different mod of a target's family blocks that target just as its own off-tier roll does.
        const sibOf = blocks.get(p.modId);
        if (sibOf !== undefined) {
          blocked |= bit(sibOf);
          blockedLevel(sibOf, p);
          if (fromDesecration && flagged === FLAG_NONE) flagged = flagTarget(sibOf);
          if (dynamicFrac && p.fractured === true) { frac = fracTarget(sibOf); locks++; }
          continue;
        }
        // A fractured mod nobody asked for is part of the base, not junk: the game never removes it, so
        // `markovFromItem` takes its slot and family out of the craft instead (TODO 28) — unless the
        // craft's own Fracturing Orb locked it, when it is junk that no removal takes.
        if (p.fractured === true && !dynamicFrac) continue;
        // An unwanted CRAFTED mod (Potent Liquid Ferocity's other one) is the state's `extra`, not junk.
        if (p.crafted === true && extra === 0) { extra = side === 'prefix' ? -1 : -2; continue; }
        if (side === 'prefix') jp++;
        else js++;
        const flagsThis = fromDesecration && flagged === FLAG_NONE;
        if (flagsThis) flagged = flagJunkSide(side);
        if (p.fractured === true) { frac = flagsThis ? FRAC_FLAGGED_JUNK : side === 'prefix' ? FRAC_JUNK_PREFIX : FRAC_JUNK_SUFFIX; locks++; }
        if (lines !== undefined && p.fractured !== true) {
          const ilvl = data.mods.get(p.modId)?.tiers.find((t) => t.name === p.tierName)?.ilvl;
          const b = ilvl === undefined ? lines.length : lines.filter((l) => l <= ilvl).length;
          if (b < lines.length) lo = flagsThis ? withFlagLow(lo, lines.length, b) : bumpLow(lo, lines.length, side, b, 1);
        }
        continue;
      }
      // Judge the mod that is actually ON THE ITEM against ITS OWN floor. A merged position holds
      // several mods and the caller may ask a different tier of each, so reading the floor off the
      // target rather than the member would grade a Cold roll against the Fire member's demand.
      const member = list[i]!.mods.find((m) => m.mod.id === p.modId) ?? list[i]!.mods[0]!;
      const tierIdx = member.mod.tiers.findIndex((tt) => tt.name === p.tierName);
      // At or above the wanted tier (or an unrecognised tier — assume fine) ⇒ present; below ⇒ blocked.
      if (tierIdx < 0 || tierIdx >= member.minIndex) present |= bit(i);
      else { blocked |= bit(i); blockedLevel(i, p); }
      if (fromDesecration && flagged === FLAG_NONE) flagged = flagTarget(i);
      if (dynamicFrac && p.fractured === true) {
        frac = fracTarget(i);
        locks++;
        if (has(present, i)) lockedWanted |= bit(i);
      }
      // A wanted mod an emotion crafted: the item's one crafted slot is taken by it.
      if (p.crafted === true && extra === 0 && has(present, i)) extra = 3 + i;
    }
  };
  place(item.prefixes, 'prefix');
  place(item.suffixes, 'suffix');
  // Several locks are spelt as `multiForgemarkOutcomes` spells them: every one a wanted mod at its tier, or the dead
  // lock, whose levels are dropped.
  if (locks > 1) {
    frac = popcount(lockedWanted) === locks ? fracTargets(lockedWanted) : FRAC_MULTI_DEAD;
    if (frac === FRAC_MULTI_DEAD) lo = 0;
  }
  return {
    present, blocked, jp, js, flagged, rarity: item.rarity,
    ...(extra ? { extra } : {}), ...(frac ? { frac } : {}), ...(lo ? { lo } : {}),
  };
}

/** A base's paired emotions with the two mods each adds: its prefix one and its suffix one. */
export function emotionPairsOf(base: ItemState['base']): { emotion: string; prefix: string; suffix: string }[] {
  const out: { emotion: string; prefix: string; suffix: string }[] = [];
  for (const emotion of base.pairedEmotions ?? []) {
    const ids = Object.entries(base.emotions ?? {}).filter(([, e]) => e === emotion).map(([id]) => id);
    const prefix = ids.find((id) => base.pools.essence.prefixes.includes(id) || base.pools.normal.prefixes.includes(id));
    const suffix = ids.find((id) => base.pools.essence.suffixes.includes(id) || base.pools.normal.suffixes.includes(id));
    if (prefix && suffix) out.push({ emotion, prefix, suffix });
  }
  return out;
}
