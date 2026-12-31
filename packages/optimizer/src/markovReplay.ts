// Play a SOLVED policy on real items, dice and all — the check the solver's own number cannot give,
// and the only way to answer "how often will I see this mod on the way?".
//
// The solve works on an ABSTRACTION of the item (markovState.ts): which targets are on it, which are
// blocked, and how many other mods sit on each side. That is what makes it fast, and it is also where
// its approximations live — the lattice cannot know WHICH other mod landed, so it cannot know that that
// mod's family has left the pool, or that it happens to share a family with a target. Here the item is
// concrete: every roll picks a real mod at a real tier, by weight, under the game's family exclusion,
// and the policy is asked what to do by classifying the item exactly as a held item is classified at
// the start of a solve (`classifyStart`). So the average cost of these crafts is what following the
// policy really costs, and where it disagrees with the solver's number, the abstraction is what is off.
//
// The same walk answers the watch list. A set of mods is SEEN in a craft when every one of them sits on
// the item at the same moment, at any point before it finishes — restarts included, because a craft the
// player abandons still passes through their hands.

import { CATALYST_BY_ID, omenMultiplier } from '../../engine/src/quality.ts';
import type { AffixType, ItemState, Mod, PatchData, PlacedMod, Rarity } from '../../engine/src/types.ts';
import { CURRENCY_FLOOR } from '../../engine/src/types.ts';
import { dealBone, type BoneCard } from '../../engine/src/bone.ts';
import { comesFractured } from '../../engine/src/comesFractured.ts';
import { familiesOf, floorFor, modTierWeight, resolveMod } from '../../engine/src/pool.ts';
import { abyssMarkFloor, ALCHEMY_MOD_COUNT, ANCIENT_BONE_FLOOR, desecrationOmenForMod, essenceGives, lowestLevelMods, rollsAtItemLevel } from '../../engine/src/probability.ts';
import { limitsOf, sideCap } from '../../engine/src/item.ts';
import { forgemarkFloor } from '../../engine/src/forgemarks.ts';
import type { McAction } from './markovActions.ts';
import type { McState, McTarget, StateEncoder, StateKey } from './markovState.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, classifyStart, emotionPairsOf, holdsUntracked, withFrac, withMark, withPend } from './markovState.ts';
import { mulberry32 } from './simulate.ts';

/** The move Potent Liquid Contempt is played as (markovActions.ts `CONTEMPT_TARGET`). */
const CONTEMPT = 'Jewels/PotentLiquidContempt';

/**
 * One modifier a watch entry asks for: an id, or an id with bounds on the value it rolled — "rerolling
 * Favours 3 additional times" sells for more than "1 additional time", so the two are different
 * entries. Bounds read the modifier's FIRST stat, and a value is drawn uniformly over its tier's range
 * (whole numbers when the range is), only for a modifier some entry puts bounds on — so a replay that
 * asks for none rolls exactly the dice it always did.
 */
export type WatchMod = string | { readonly id: string; readonly min?: number; readonly max?: number };

export interface ReplayOptions {
  /** How many crafts to play. */
  readonly runs: number;
  /** Seed for the dice, so a result can be reproduced. Default 1. */
  readonly seed?: number;
  /** Sets of mods to watch for — a single mod, or a combination that has to be on the item together. */
  readonly watch?: readonly (readonly WatchMod[])[];
  /** Give up on a craft after this many moves. A runaway guard, not a budget. Default 1,000,000. */
  readonly maxActions?: number;
  /**
   * Stop starting new crafts after this many milliseconds, and report the ones played — `runs` in the
   * result says how many that was, and `stdErr` widens to match. ABSENT means no clock, which keeps a
   * test's numbers identical on every machine; only the app passes one. Declines, with the reason, when
   * even `MIN_RUNS` crafts would take `GIVE_UP_AFTER` times this.
   */
  readonly maxMillis?: number;
  /**
   * How far along the replay is, 0–1: crafts played over `runs`, or time spent over `maxMillis`,
   * whichever is further — the one that will end it. Called each time that moves by a hundredth.
   */
  readonly onProgress?: (fraction: number) => void;
  /**
   * What each watch entry SELLS for, in the solve's unit, in the order of `watch` — 0 or less for one
   * nobody priced. With it the replay plays one rule the policy cannot: when the item holds a priced
   * set and selling it beats carrying on — the price, less what filling the item costs, against the
   * start over it forces, `restartCost + V(start)`, less what finishing from here would still cost,
   * `V(here)` — fill it (a Regal if Magic, then Exalts until every slot is taken: an item is always sold
   * full, since another good modifier can only raise its price), sell it at the best priced set it then
   * holds, start a fresh base, and keep going for the target. A one-step improvement on the solved policy.
   * Needs `valueOf` and `restartCost` in the context; without either, nothing is sold.
   */
  readonly sell?: readonly number[];
  /**
   * The item each craft begins from, where that is not the solve's start: a held item the plan may set aside
   * for a new base (src/lib/solve.ts `withFreshFallback`). A start over still returns to the solve's start.
   */
  readonly from?: ItemState;
  /** Each craft's finished item, in the order played, and the item a craft began from (a mod it still has is the
   *  same object): what the craft lands as (src/lib/finishes.ts). */
  readonly onFinish?: (item: ItemState, began: ItemState) => void;
  /**
   * AUDIT ONLY (`packages/optimizer/src/audit/`): play every move with this emulator of the game instead of
   * the replay's own dice. It is written from the game's rules, apart from this file and the lattice, so a
   * move the solver models wrongly shows up as a play-out that disagrees with V, and a move the game refuses
   * as `illegal`. The replay's classify, policy and goal are kept: only what a move does to the item changes.
   */
  readonly emulator?: ReplayEmulator;
  /** AUDIT ONLY: each move played, as the state it was played in and the state it left (its goal flag too). */
  readonly onMove?: (from: StateKey, action: McAction, to: StateKey, toGoal: boolean, item: ItemState) => void;
  /**
   * AUDIT ONLY: called as a play-out starts. One solve can play out more than once (the gate's solve without the
   * costly moves, then the one with them: markovGate.ts), and only the published one's moves belong to its plan.
   */
  readonly onStart?: () => void;
}

/** The lines a bone's offer is thrown back over, by its side (`rerollLines`, markovRoute.ts). */
export interface RerollLines { readonly prefix: number; readonly suffix: number }

/** What an audit emulator is told about the craft, to play one move as the game would. */
export interface EmulatorEnv {
  readonly rng: () => number;
  /** Where a start over lands. */
  readonly start: ItemState;
  /** What finishing from an item costs under the solved plan (Infinity off the lattice): a Desecration keeps its best offer by it. */
  readonly worth: (item: ItemState) => number;
  /** For a Desecration with an Omen of Abyssal Echoes: throw the offer back when its best is worth more than its side's line. */
  readonly rerollAbove?: RerollLines;
  /** What that reroll costs. */
  readonly rerollCost?: number;
  /** For a bone on a full item (`over`): how the plan plays its second half on what the removal left. */
  readonly secondHalf?: (left: ItemState) => { readonly action: Extract<McAction, { readonly currency: 'desecrate' }>; readonly rerollAbove?: RerollLines } | undefined;
  /** The base's Mark of the Abyssal Lord, if Essence of the Abyss is in the craft. */
  readonly abyssMark?: string;
  /** For Hinekora's Lock: use the orb when its preview is worth at most this to finish from, else `else`. */
  readonly lockBar?: number;
  /**
   * For a Forgemark: the mod of `item` the plan marks — a junk mod of the side, or the wanted mod below its tier
   * that `on` names, as the plan reads the item. Which one is the player's pick, not a game rule.
   */
  readonly forgemarkSpot?: (item: ItemState, on: 'prefix' | 'suffix' | number) => { readonly side: AffixType; readonly index: number } | undefined;
}

/** An emulated move: the item it leaves and any spend beyond the move's price (an Echoes omen), or why it could not be played. */
export type EmulatedMove =
  | { readonly item: ItemState; readonly extra?: number; readonly used?: McAction }
  | { readonly illegal: string };

export type ReplayEmulator = (action: McAction, item: ItemState, env: EmulatorEnv) => EmulatedMove;

/** Crafts played whatever the clock says, so a share is never read off a handful of them. */
const MIN_RUNS = 64;
/**
 * …unless those crafts would take this many times the clock: then the replay declines rather than keep
 * the player waiting. A four-modifier tablet whose rarest pieces are 1 roll in 150 needs over a million
 * orbs and restarts a craft — seconds EACH — and at that length the cost the model gives is all
 * there is to say (reported 2026-09-23: "a craft ran past 1000000 moves", after a long wait).
 */
const GIVE_UP_AFTER = 3;

export interface ReplayResult {
  readonly ok: true;
  /** Crafts actually played — fewer than asked when `maxMillis` ran out first. */
  readonly runs: number;
  /** Mean spent to finish, restarts included, in the solve's unit (exalt-equivalents). */
  readonly meanCost: number;
  /** Standard error of `meanCost` — the dice's share of the difference from the solver's number. */
  readonly stdErr: number;
  /** Mean number of moves per craft. */
  readonly meanActions: number;
  /** Per watch entry, in the order given: the share of crafts in which it was seen. */
  readonly seen: readonly number[];
  /**
   * What one craft costs, as its percentiles: `costPercentiles[p]` is the cost p% of the crafts played
   * came in under (0–100, 101 values). The mean alone hides the question a player asks before starting —
   * "if I put this much in, how likely am I to finish?" — and the spread is wide: on a rare target half
   * the crafts cost well under the mean and one in ten several times it.
   */
  readonly costPercentiles: readonly number[];
  /**
   * With `sell`: what selling on the way brought back, per craft on average — `revenue` in the solve's
   * unit, and how many of each watch entry were sold (`perEntry`, in the order of `watch`). `meanCost`
   * and the percentiles then include the fresh bases those sales forced; revenue is NOT netted out of
   * them, so a caller shows both. Absent without `sell`.
   */
  readonly sales?: { readonly revenue: number; readonly perEntry: readonly number[] };
  /**
   * What the policy actually PLAYS, per craft on average, by currency — `restart` included (a fresh
   * base each time). The solved policy is a table over every state; this is what following it spends,
   * which is what "how does this plan work" has to be answered from.
   */
  readonly movesPerCraft: Readonly<Record<string, number>>;
  /**
   * The same per craft, move by move as priced: each distinct move (strength, omens and all), how many
   * times a craft plays it on average and what it spends on it — an Echoes omen counted when it is
   * actually spent. Sums to `meanCost` less what finishing and selling add. For a line-by-line bill. A move
   * behind Hinekora's Lock is billed twice: its `lock` action for the Lock alone, and the orb or fallback used.
   * `first`, on an Exalt with the Omen of Catalysing Exaltation: how many of them were the first such Exalt on their item,
   * so how many bases came as far as using the quality they were raised to.
   * `rerolls`, on a Desecration with an Omen of Abyssal Echoes: how many of them threw the offer back, which is when the omen is spent.
   */
  readonly spendByMove: readonly { readonly action: McAction; readonly count: number; readonly spent: number; readonly first?: number; readonly rerolls?: number }[];
}

/** A replay, or why there is none. It declines rather than guesses: see `play`. */
export type ReplayReport = ReplayResult | { readonly ok: false; readonly reason: string };

/** What the replay needs from a finished solve — the pieces that decide what the policy sees. */
export interface ReplayContext {
  readonly data: PatchData;
  /** The item the craft began from, which is also where a restart returns to. */
  readonly start: ItemState;
  readonly list: readonly McTarget[];
  readonly idxOf: ReadonlyMap<string, number>;
  /** Same-side family siblings → the position each blocks, exactly as the solve classified its start. */
  readonly blocks: ReadonlyMap<string, number>;
  /** The base's Mark of the Abyssal Lord, when the solve could play Essence of the Abyss (markovAbyss.ts). */
  readonly abyssMark?: string;
  /** The Mark the starting item already bears (`heldMarkOf`): tracked by its position until a bone takes it off. */
  readonly heldMark?: string;
  /** The solve's own encoder, canonicalisation included — any other spelling misses the policy. */
  readonly encode: StateEncoder;
  readonly policy: ReadonlyMap<StateKey, McAction>;
  readonly isGoal: (s: McState) => boolean;
  readonly costOf: (a: McAction) => number;
  /** The solved value of a state — what finishing from it still costs. Only the `sell` rule reads it. */
  readonly valueOf?: (key: StateKey) => number | undefined;
  /** What a fresh base costs, when the craft may start over. Only the `sell` rule reads it. */
  readonly restartCost?: number;
  /** What finishing costs on this real item — its empty slots filled (`MarkovOptions.fillOnFinish`). */
  readonly finishCost?: (item: ItemState) => number;
  /**
   * An Omen of Abyssal Echoes: its price, and per state the line the plan throws an offer back below
   * (`RouteTable.rerollAbove`). Without it an omened Desecration is played as a plain one.
   */
  readonly reroll?: { readonly cost: number; readonly above: (key: StateKey) => RerollLines | undefined };
  /**
   * Hinekora's Lock (markovLock.ts): per state the plan plays one in, the line its preview is used under
   * (`RouteTable.lockBar`). Without it a plan with a Lock is not played out.
   */
  readonly lock?: { readonly bar: (key: StateKey) => number | undefined };
  /** The solve played the Fracturing Orb: a fractured mod is read onto the `frac` axis (`classifyStart`). */
  readonly fracture?: boolean;
  /** The solve played the Omen of Whittling: junk under this level is read onto the `lo` axis (`classifyStart`). */
  readonly whittleLines?: readonly number[];
  /** …and each blocked position's mod into its bucket (`classifyStart`); default on. */
  readonly trackBlocked?: boolean;
  /**
   * The solve whittled only after the fracture (`MarkovOptions.whittleAfterFracture`): no level is read before
   * it, and none while a mod from before it is on the item (`McState.unknown`, which the replay tracks).
   */
  readonly whittleAfterFracture?: boolean;
}

export function replayPolicy(ctx: ReplayContext, opts: ReplayOptions): ReplayReport {
  const { data, start, list, idxOf, blocks, encode: encodePlain, policy, isGoal, costOf, finishCost, valueOf, restartCost, reroll, lock } = ctx;
  const classifyPlain = (it: ItemState): McState => classifyStart(data, it, list, idxOf, blocks, ctx.fracture === true, ctx.whittleLines, ctx.trackBlocked !== false);
  /** The item without its Mark of the Abyssal Lord, if it holds one: the lattice counts a marked item so. */
  const unmarked = (it: ItemState, mark = ctx.abyssMark): ItemState | undefined => {
    if (mark === undefined || ![...it.prefixes, ...it.suffixes].some((p) => p.modId === mark)) return undefined;
    return { ...it, prefixes: it.prefixes.filter((p) => p.modId !== mark), suffixes: it.suffixes.filter((p) => p.modId !== mark) };
  };
  const classify = (it: ItemState): McState => {
    const bare = unmarked(it);
    return bare ? { ...classifyPlain(bare), mark: true } : classifyPlain(it);
  };
  /**
   * With `whittleAfterFracture`: the item has been fractured and still holds a mod from before it. Set by the
   * fracture, cleared on the first item with none left (`holdsUntracked`), as the solve's `unknown` is.
   */
  let unknown = false;
  const after = ctx.whittleAfterFracture === true;
  // The solve's spelling of a state, its fracture lock included.
  const keyOf = (s: McState): StateKey => {
    const unk = after && unknown && s.frac !== undefined && s.frac !== 0 && holdsUntracked(s);
    const lo = after && (!s.frac || unk) ? 0 : s.lo ?? 0;
    const k = withFrac(encodePlain(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, s.extra ?? 0, lo), s.frac, unk);
    return s.pend !== undefined ? withPend(k, s.pend) : s.mark ? withMark(k) : k;
  };
  opts.onStart?.();
  const runs = Math.max(1, Math.floor(opts.runs));
  const rng = mulberry32(opts.seed ?? 1);
  const maxActions = opts.maxActions ?? 1_000_000;
  const watch = (opts.watch ?? []).map((entry) => entry.map((w) => (typeof w === 'string' ? { id: w } : w)));
  const valued = new Set(watch.flat().filter((w) => w.min !== undefined || w.max !== undefined).map((w) => w.id));
  /** The value each placed mod rolled — only for the mods in `valued`. */
  const rolled = new WeakMap<PlacedMod, number>();
  const limits = limitsOf(start.base);
  const level = start.level;

  /*
   * The normal pool, flattened once: prefixes then suffixes, each mod with its families as small
   * integers. A replay rolls millions of times, and deciding "is this family on the item?" by string
   * lookup for every mod of every roll was most of its cost.
   */
  const famIndex = new Map<string, number>();
  const famsOf = (mod: Mod): number[] => familiesOf(mod).map((f) => {
    let k = famIndex.get(f);
    if (k === undefined) { k = famIndex.size; famIndex.set(f, k); }
    return k;
  });
  const poolIds = [...start.base.pools.normal.prefixes, ...start.base.pools.normal.suffixes];
  const nPrefix = start.base.pools.normal.prefixes.length;
  const poolMods = poolIds.map((id) => resolveMod(data, id));
  const poolFams = poolMods.map(famsOf);
  const placedFams = new Map<string, readonly number[]>();
  const famsOfPlaced = (modId: string): readonly number[] => {
    let f = placedFams.get(modId);
    if (!f) { f = famsOf(resolveMod(data, modId)); placedFams.set(modId, f); }
    return f;
  };
  // Sized after every pool family is indexed; a held mod from outside the pool can add a few more.
  let occupied = new Uint8Array(famIndex.size + 16);
  const scratch = new Float64Array(poolMods.length);

  /**
   * How many mods a side holds at a rarity: none on a white item, its Magic limit (`magicLimits`), the base's own cap when
   * Rare — one more on a jewel whose OTHER side holds Contempt's "+1 … allowed" mod (which takes a slot of
   * its own side, as it is counted there).
   */
  const capOf = (rarity: Rarity, side: AffixType, item?: ItemState): number => {
    if (rarity !== 'rare') return sideCap(start.base, rarity, side);
    const bonus = side === 'prefix'
      ? (item?.suffixes.some((p) => p.modId === ALLOWED_PREFIX_MOD) ? 1 : 0)
      : (item?.prefixes.some((p) => p.modId === ALLOWED_SUFFIX_MOD) ? 1 : 0);
    return (side === 'prefix' ? limits.prefixes : limits.suffixes) + bonus;
  };
  /** The item's one crafted mod, if it holds one (an emotion's, or Contempt's). */
  const holdsCrafted = (item: ItemState): boolean => [...item.prefixes, ...item.suffixes].some((p) => p.crafted === true);

  /** Every pool mod's weight at an orb floor on this item (`modTierWeight`), once per floor. */
  const weightCache = new Map<number, Float64Array>();
  const weightsAt = (floor: number): Float64Array => {
    let w = weightCache.get(floor);
    if (!w) { w = Float64Array.from(poolMods, (m) => modTierWeight(m, floor, level)); weightCache.set(floor, w); }
    return w;
  };

  /**
   * One random mod by weight from the open sides, the game's way: every family already on the item is
   * out of the draw, the junk's included — which is exactly the part the lattice cannot see.
   * `undefined` when nothing at all can roll.
   */
  const add = (
    item: ItemState, floor: number, side: AffixType | undefined, into: Rarity,
    boost?: { readonly tag: string; readonly mult: number },
  ): ItemState | undefined => {
    const onItem = [...item.prefixes, ...item.suffixes];
    for (const p of onItem) {
      for (const f of famsOfPlaced(p.modId)) {
        if (f >= occupied.length) { const grown = new Uint8Array(f * 2 + 16); grown.set(occupied); occupied = grown; }
        occupied[f] = 1;
      }
    }
    const weights = weightsAt(floor);
    const prefixOpen = side !== 'suffix' && item.prefixes.length < capOf(into, 'prefix', item);
    const suffixOpen = side !== 'prefix' && item.suffixes.length < capOf(into, 'suffix', item);
    let total = 0;
    for (let i = 0; i < poolMods.length; i++) {
      let w = (i < nPrefix ? prefixOpen : suffixOpen) ? weights[i]! : 0;
      if (w > 0) for (const f of poolFams[i]!) if (occupied[f] === 1) { w = 0; break; }
      // An Omen of Catalysing Exaltation weighs the catalyst's modifiers up, every tier alike (markovCatalyst.ts).
      if (w > 0 && boost && poolMods[i]!.tags.includes(boost.tag)) w *= boost.mult;
      scratch[i] = w;
      total += w;
    }
    for (const p of onItem) for (const f of famsOfPlaced(p.modId)) occupied[f] = 0;
    if (total <= 0) return undefined;
    let r = rng() * total;
    // The last mod with any weight takes whatever floating-point residue survives the loop — the draw an
    // exact comparison would have made anyway.
    let pick = -1;
    for (let i = 0; i < poolMods.length; i++) {
      if (scratch[i]! <= 0) continue;
      pick = i;
      r -= scratch[i]!;
      if (r < 0) break;
    }
    const mod = poolMods[pick]!;
    const placed: PlacedMod = { modId: mod.id, tierName: pickTier(mod, floor) };
    if (valued.has(mod.id)) rolled.set(placed, rollValue(mod, placed.tierName));
    return place(item, pick < nPrefix ? 'prefix' : 'suffix', placed, into);
  };

  /** A value inside the tier's range for its first stat, uniformly — whole numbers when the range is. */
  const rollValue = (mod: Mod, tierName: string): number => {
    const range = mod.tiers.find((t) => t.name === tierName)?.ranges[0];
    const lo = range?.[0] ?? 0;
    const hi = range?.[1] ?? lo;
    return Number.isInteger(lo) && Number.isInteger(hi) ? lo + Math.floor(rng() * (hi - lo + 1)) : lo + rng() * (hi - lo);
  };

  /** Which tier the mod lands at, by tier weight inside the window — it decides present or blocked. */
  const pickTier = (mod: Mod, floor: number): string => {
    let r = rng() * modTierWeight(mod, floor, level);
    let last = '';
    const lowest = floorFor(mod, floor, level);
    for (const t of mod.tiers) {
      if (t.ilvl < lowest || t.ilvl > level || t.weight <= 0) continue;
      last = t.name;
      r -= t.weight;
      if (r < 0) return t.name;
    }
    return last;
  };

  /** What an essence gives: its mod, or one attribute of those the item can take, each as likely (`essenceGives`). */
  const given = (item: ItemState, mod: Mod): Mod => {
    const all = essenceGives(data, item, mod);
    return all.length === 1 ? mod : all[Math.floor(rng() * all.length)]!;
  };

  const place = (item: ItemState, side: AffixType, placed: PlacedMod, rarity: Rarity): ItemState => ({
    ...item,
    rarity,
    prefixes: side === 'prefix' ? [...item.prefixes, placed] : item.prefixes,
    suffixes: side === 'suffix' ? [...item.suffixes, placed] : item.suffixes,
  });

  /** One uniformly random removable mod gone, optionally from one side only (an Annulment omen). */
  const remove = (item: ItemState, side?: AffixType): ItemState => {
    const slots: [AffixType, number][] = [];
    if (side !== 'suffix') item.prefixes.forEach((p, i) => { if (!p.fractured) slots.push(['prefix', i]); });
    if (side !== 'prefix') item.suffixes.forEach((p, i) => { if (!p.fractured) slots.push(['suffix', i]); });
    if (slots.length === 0) return item;
    const [sd, drop] = slots[Math.floor(rng() * slots.length)]!;
    return sd === 'prefix'
      ? { ...item, prefixes: item.prefixes.filter((_, i) => i !== drop) }
      : { ...item, suffixes: item.suffixes.filter((_, i) => i !== drop) };
  };

  /** The mod a Desecration placed: marked by the bone, or from the desecrated pool (`classifyStart`'s rule). */
  const isFlagged = (p: PlacedMod): boolean => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated';
  /** The emotions that add one of two mods (Potent Liquid Ferocity). */
  const pairs = emotionPairsOf(start.base);
  const desPool = start.base.pools.desecrated;
  const normalPool = start.base.pools.normal;

  /**
   * One hand of a bone — the twin of `desecrateOutcomes` / `desecrateAnyOutcomes`, dealt by the rule of bone.ts. With a boss
   * omen: that boss's carved mods; without one: the base's normal and carved pools, ordinary mods above the bone's floor
   * (40 for an Ancient bone), and an Altered Collarbone's otherworldly mods. A side omen keeps it to one side, a full
   * side is out, and every family on the item is out — the junk's included, which the lattice cannot
   * see. What lands carries the bone's mark.
   */
  const desecrationHand = (
    held: ItemState, a: Extract<McAction, { readonly currency: 'desecrate' }>, only?: AffixType,
  ): { readonly side: AffixType; readonly item: ItemState }[] => {
    // On a Mark of the Abyssal Lord the bone takes the Mark off and draws on what is left, at least at its
    // floor (`bones` in markovActions.ts). A boss draw reads no floor.
    const item = a.mark ? unmarked(held, ctx.abyssMark ?? ctx.heldMark) ?? held : held;
    const fams = new Set([...item.prefixes, ...item.suffixes].flatMap((p) => familiesOf(resolveMod(data, p.modId))));
    const floor = Math.max(a.ancient ? ANCIENT_BONE_FLOOR : 0, a.mark ? abyssMarkFloor(level) : 0);
    const cands: (BoneCard & { mod: Mod })[] = [];
    for (const side of ['prefix', 'suffix'] as const) {
      if ((a.side !== undefined && a.side !== side) || (only !== undefined && only !== side)) continue;
      if ((side === 'prefix' ? item.prefixes : item.suffixes).length >= capOf('rare', side, item)) continue;
      const k = side === 'prefix' ? 'prefixes' : 'suffixes';
      // An Altered Collarbone adds the base's otherworldly mods to the plain draw.
      const ids = a.boss ? desPool[k]
        : [...normalPool[k], ...desPool[k], ...(a.altered ? start.base.pools.altered?.[k] ?? [] : [])];
      for (const id of ids) {
        const mod = resolveMod(data, id);
        if (a.boss && (desecrationOmenForMod(mod) !== a.boss || !rollsAtItemLevel(mod, level))) continue;
        if (familiesOf(mod).some((f) => fams.has(f))) continue;
        const w = a.boss ? 1 : modTierWeight(mod, floor, level);
        if (w > 0) cands.push({ mod, side, carved: mod.source === 'desecrated', w });
      }
    }
    return dealBone(cands, rng).map((i) => {
      const { mod, side } = cands[i]!;
      return { side, item: place(item, side, { modId: mod.id, tierName: pickTier(mod, floor), desecrated: true }, 'rare') };
    });
  };

  /**
   * A Desecration as the plan plays it: three mods offered, the one the plan values most KEPT — the
   * cheapest to finish from, `keepWeights`' rule — and, with an Omen of Abyssal Echoes, the whole offer
   * thrown back once when even its best sits above its side's line, the omen spent only then. `extra`
   * is that spend. `undefined` without the solved values the rule needs.
   */
  const offer = (
    a: Extract<McAction, { readonly currency: 'desecrate' }>, item: ItemState, key: StateKey,
  ): { item: ItemState; extra: number } | 'nothing-rolls' | undefined => {
    if (!valueOf) return undefined;
    const worth = (it: ItemState): number => {
      return valueOf(keyOf(classify(it))) ?? Infinity;
    };
    const best = (only?: AffixType): { side: AffixType; item: ItemState; v: number } | undefined => {
      let kept: { side: AffixType; item: ItemState; v: number } | undefined;
      for (const shown of desecrationHand(item, a, only)) {
        const v = worth(shown.item);
        if (!kept || v < kept.v) kept = { ...shown, v };
      }
      return kept;
    };
    const first = best();
    if (!first) return 'nothing-rolls';
    const lines = a.echoes && reroll ? reroll.above(key) : undefined;
    if (lines === undefined || !(first.v > lines[first.side])) return { item: first.item, extra: 0 };
    const again = best(first.side); // the bone settled the side before anything was shown
    return again ? { item: again.item, extra: reroll!.cost } : 'nothing-rolls';
  };

  /**
   * What a move does to a real item — each one the concrete twin of its distribution in markovActions.ts.
   * A Desecration is `offer`'s, since keeping one of three needs the state the item is in.
   *
   * `undefined` for a move the replay does not model, and the whole replay then declines rather than
   * approximating it: a replay that guessed would be the one number here that could not be trusted.
   */
  /**
   * The mod a Forgemark goes on: the first whose removal the lattice reads as `on` taken off — one junk mod of
   * that side, or the wanted mod at position `on` that rolled below its tier. Which junk is the player's pick.
   */
  const forgemarkSpot = (item: ItemState, on: 'prefix' | 'suffix' | number): { side: AffixType; index: number } | undefined => {
    const before = classify(item);
    const fits = (mid: McState): boolean => {
      if (typeof on === 'number') {
        const bit = 1 << on;
        return (before.blocked & bit) !== 0 && (mid.blocked & bit) === 0 && mid.present === before.present
          && mid.jp === before.jp && mid.js === before.js;
      }
      return mid.present === before.present && mid.blocked === before.blocked
        && (on === 'prefix' ? mid.jp === before.jp - 1 && mid.js === before.js : mid.js === before.js - 1 && mid.jp === before.jp);
    };
    for (const side of ['prefix', 'suffix'] as const) {
      const arr = side === 'prefix' ? item.prefixes : item.suffixes;
      for (let index = 0; index < arr.length; index++) {
        const cut = side === 'prefix' ? { ...item, prefixes: arr.filter((_, j) => j !== index) } : { ...item, suffixes: arr.filter((_, j) => j !== index) };
        if (fits(classify(cut))) return { side, index };
      }
    }
    return undefined;
  };

  const play = (action: McAction, item: ItemState): ItemState | undefined | 'nothing-rolls' => {
    switch (action.currency) {
      case 'transmute':
      case 'augment':
      case 'regal':
      case 'exalt': {
        const into: Rarity = action.currency === 'transmute' || action.currency === 'augment' ? 'magic' : 'rare';
        const side = action.currency === 'exalt' ? action.side : undefined;
        const floor = CURRENCY_FLOOR[action.currency][action.strength];
        const cat = action.currency === 'exalt' ? action.catalyst : undefined;
        const tag = cat ? CATALYST_BY_ID.get(cat.id)?.tag : undefined;
        const boost = cat && tag !== undefined ? { tag, mult: omenMultiplier(cat.quality) } : undefined;
        const once = add(item, floor, side, into, boost);
        // An Omen of Greater Exaltation adds a second mod onto what the first left (`twoAdds`).
        if (once && action.currency === 'exalt' && action.double) return add(once, floor, side, into, boost) ?? once;
        return once ?? 'nothing-rolls';
      }
      case 'alchemy': {
        // Normal or Magic → Rare with four random mods, a Magic item's own gone first, each added onto what the last
        // left (`alchemyOutcomes`).
        let at = add({ ...item, prefixes: [], suffixes: [] }, 0, undefined, 'rare');
        if (!at) return 'nothing-rolls';
        for (let k = 1; k < ALCHEMY_MOD_COUNT; k++) at = add(at, 0, undefined, 'rare') ?? at;
        return at;
      }
      case 'annul': {
        if (!action.light) return remove(item, action.side);
        // An Omen of Light takes the mod a Desecration placed, for certain (`lightOutcomes`).
        const flagged = [...item.prefixes, ...item.suffixes].find(isFlagged);
        return flagged ? { ...item, prefixes: item.prefixes.filter((p) => p !== flagged), suffixes: item.suffixes.filter((p) => p !== flagged) } : undefined;
      }
      case 'chaos': {
        // Remove, then roll one at base strength on what is left — and if nothing can roll, the
        // removal stands alone, exactly as `chaosOutcomes` has it.
        if (!action.whittle) {
          const mid = remove(item, action.side);
          return add(mid, 0, undefined, mid.rarity) ?? mid;
        }
        // The Omen of Whittling, as the GAME plays it: the real lowest-level mod goes (ties at random), not
        // the lattice's cautious reading of it — which is what lets the replay measure that reading.
        const floor = CURRENCY_FLOOR.exalt[action.strength ?? 'base'];
        if (floor > item.level) return 'nothing-rolls'; // the orb can't be used on this item, so nothing comes off either
        const lowest = lowestLevelMods(data, item);
        if (lowest.length === 0) return 'nothing-rolls';
        const pick = lowest[Math.floor(rng() * lowest.length)]!;
        const drop = (arr: readonly PlacedMod[]): PlacedMod[] => {
          const at = arr.findIndex((p) => p.modId === pick && !p.fractured);
          return at < 0 ? [...arr] : arr.filter((_, i) => i !== at);
        };
        const inPrefix = item.prefixes.some((p) => p.modId === pick && !p.fractured);
        const mid = inPrefix ? { ...item, prefixes: drop(item.prefixes) } : { ...item, suffixes: drop(item.suffixes) };
        return add(mid, floor, undefined, mid.rarity) ?? mid;
      }
      case 'restart':
        return start;
      case 'fracture': {
        // One mod of the Rare locked, each with the same chance (`fractureOutcomes`).
        // 1.0: a desecrated mod is never locked and does not count toward the four (`fractureOutcomes`).
        const sealed = (p: PlacedMod): boolean => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated';
        const any = [...item.prefixes.map((_, i) => ['prefix', i] as const), ...item.suffixes.map((_, i) => ['suffix', i] as const)];
        if (item.rarity !== 'rare' || any.some(([sd, i]) => (sd === 'prefix' ? item.prefixes : item.suffixes)[i]!.fractured)) return undefined;
        const all = any.filter(([sd, i]) => !sealed((sd === 'prefix' ? item.prefixes : item.suffixes)[i]!));
        if (all.length < 4) return undefined;
        const [sd, at] = all[Math.floor(rng() * all.length)]!;
        const lock = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p, i) => (i === at ? { ...p, fractured: true } : p));
        return sd === 'prefix' ? { ...item, prefixes: lock(item.prefixes) } : { ...item, suffixes: lock(item.suffixes) };
      }
      case 'forgemark': {
        // A Forgemark put on the mod `action.on` names, then reforged (`forgemarkOutcomes`): that mod goes, and a
        // random normal mod at the mark's floor lands wherever there is room, fractured. Never on an item with a
        // fractured, crafted or desecrated mod.
        const onItem = [...item.prefixes, ...item.suffixes];
        if (item.rarity !== 'rare' || onItem.some((p) => p.fractured === true || p.crafted === true || isFlagged(p))) return undefined;
        // Several marks (`alsoOn`, `multiForgemarkOutcomes`): each put on in turn, then one new mod rolled per mark,
        // the earlier ones already on, every one fractured.
        let mid: ItemState = item;
        for (const on of [action.on, ...(action.alsoOn ?? [])]) {
          const spot = forgemarkSpot(mid, on);
          if (!spot) return undefined;
          mid = spot.side === 'prefix'
            ? { ...mid, prefixes: mid.prefixes.filter((_, j) => j !== spot.index) }
            : { ...mid, suffixes: mid.suffixes.filter((_, j) => j !== spot.index) };
        }
        const floor = forgemarkFloor(action.strength);
        // The added mod is the last on the side that grew: it is the fractured one.
        const lockLast = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p, i) => (i === arr.length - 1 ? { ...p, fractured: true } : p));
        let landed: ItemState = mid;
        for (let k = 0; k < 1 + (action.alsoOn?.length ?? 0); k++) {
          const next = add(landed, floor, undefined, 'rare');
          if (!next) return 'nothing-rolls';
          landed = next.prefixes.length > landed.prefixes.length
            ? { ...next, prefixes: lockLast(next.prefixes) } : { ...next, suffixes: lockLast(next.suffixes) };
        }
        return landed;
      }
      case 'bloodmark': {
        // A Bloodvial on the suffix `action.on` names, then reforged (`bloodmarkOutcomes`): that suffix goes, and one
        // of the faction's Bloodforged suffixes whose family the item does not hold comes, each as likely, fractured.
        const onItem = [...item.prefixes, ...item.suffixes];
        if (item.rarity !== 'rare' || onItem.some((p) => p.fractured === true || p.crafted === true || isFlagged(p))) return undefined;
        const spot = forgemarkSpot(item, action.on);
        if (!spot || spot.side !== 'suffix') return undefined;
        const mid = { ...item, suffixes: item.suffixes.filter((_, j) => j !== spot.index) };
        const held = new Set([...mid.prefixes, ...mid.suffixes].flatMap((p) => familiesOf(resolveMod(data, p.modId))));
        const open = (item.base.pools.bloodforged?.[action.faction]?.suffixes ?? [])
          .map((id) => resolveMod(data, id)).filter((m) => !familiesOf(m).some((f) => held.has(f)));
        if (open.length === 0) return 'nothing-rolls';
        const pick = open[Math.floor(rng() * open.length)]!;
        return { ...mid, suffixes: [...mid.suffixes, { modId: pick.id, tierName: pick.tiers[0]!.name, fractured: true }] };
      }
      case 'essence': {
        // A regular Essence forces its mod at the level bought and turns the Magic item Rare (`essenceOutcomes`).
        const mod = resolveMod(data, action.target);
        const got = given(item, mod);
        const tier = got.tiers[action.tierIndex];
        return tier ? place(item, got.type, { modId: got.id, tierName: tier.name }, 'rare') : undefined;
      }
      case 'perfect-essence': {
        // A liquid emotion or Contempt adds a CRAFTED mod, and an item holds one at a time (the lattice
        // never offers either then).
        if (action.via !== undefined && holdsCrafted(item)) return undefined;
        if (action.target === CONTEMPT) {
          // Potent Liquid Contempt (`contemptOutcomes`): a random mod goes, then the prefix "+1 Suffix
          // allowed" or the suffix "+1 Prefix allowed", 50/50 between the sides with room — the removal
          // alone when neither has.
          if (item.rarity !== 'rare') return undefined;
          const mid = remove(item);
          const fits: AffixType[] = (['prefix', 'suffix'] as const)
            .filter((sd) => (sd === 'prefix' ? mid.prefixes : mid.suffixes).length < capOf('rare', sd, mid));
          if (fits.length === 0) return mid;
          const sd = fits[Math.floor(rng() * fits.length)]!;
          const id = sd === 'prefix' ? ALLOWED_SUFFIX_MOD : ALLOWED_PREFIX_MOD;
          return place(mid, sd, { modId: id, tierName: resolveMod(data, id).tiers[0]?.name ?? '', crafted: true, fractured: true }, 'rare');
        }
        const pair = pairs.find((p) => p.emotion === action.via);
        if (pair) {
          // Potent Liquid Ferocity (`pairOutcomes`): a random mod goes, then its prefix or its suffix, 50/50
          // between the sides with room — the removal alone when neither has. Crafted either way.
          if (item.rarity !== 'rare') return undefined;
          const mid = remove(item);
          const fits: AffixType[] = (['prefix', 'suffix'] as const)
            .filter((sd) => (sd === 'prefix' ? mid.prefixes : mid.suffixes).length < capOf('rare', sd, mid));
          if (fits.length === 0) return mid;
          const sd = fits[Math.floor(rng() * fits.length)]!;
          const id = sd === 'prefix' ? pair.prefix : pair.suffix;
          const lands = resolveMod(data, id);
          const at = idxOf.get(id);
          const lvl = at === undefined ? 0 : list[at]!.mods.find((m) => m.mod.id === id)?.minIndex ?? 0;
          const t = lands.tiers[lvl] ?? lands.tiers.at(-1);
          return t ? place(mid, sd, { modId: id, tierName: t.name, crafted: true }, 'rare') : undefined;
        }
        if (action.target === ctx.abyssMark) {
          // Essence of the Abyss (`markOutcomes`): one mod goes, and the Mark takes its slot (or any slot
          // on an empty item). Which side the Mark sits on decides nothing: the bone takes it off.
          if (item.rarity !== 'rare') return undefined;
          const mark = resolveMod(data, action.target);
          const mid = item.prefixes.length + item.suffixes.length === 0 ? item : remove(item, action.side);
          const sd: AffixType = mid.suffixes.length < item.suffixes.length ? 'suffix'
            : mid.prefixes.length < item.prefixes.length ? 'prefix' : mark.type;
          return place(mid, sd, { modId: mark.id, tierName: mark.tiers[0]?.name ?? '', crafted: true }, 'rare');
        }
        // Eats one mod at random — on one side under a Crystallisation omen — then forces its own
        // (`perfectEssenceOutcomes`): at the tier the craft asked of it, which is what makes it present.
        const mod = resolveMod(data, action.target);
        const i = idxOf.get(action.target);
        const minIndex = i === undefined ? 0 : list[i]!.mods.find((m) => m.mod.id === mod.id)?.minIndex ?? 0;
        const tier = mod.tiers[minIndex] ?? mod.tiers.at(-1);
        // With no omen, a full side makes its own room.
        const full = (mod.type === 'prefix' ? item.prefixes : item.suffixes).length >= capOf(item.rarity, mod.type, item);
        const mid = item.prefixes.length + item.suffixes.length === 0 ? item : remove(item, action.side ?? (full ? mod.type : undefined));
        if ((mod.type === 'prefix' ? mid.prefixes : mid.suffixes).length >= capOf(mid.rarity, mod.type, mid)) return undefined;
        const got = action.via === undefined ? given(mid, mod) : mod;
        if (got !== mod) return place(mid, got.type, { modId: got.id, tierName: got.tiers[0]!.name }, mid.rarity);
        // An emotion's mod is the crafted one (`extra` = 3 + i in the lattice).
        return tier ? place(mid, mod.type, { modId: mod.id, tierName: tier.name, ...(action.via !== undefined ? { crafted: true as const } : {}), ...(comesFractured(mod) ? { fractured: true as const } : {}) }, mid.rarity) : undefined;
      }
      default:
        return undefined;
    }
  };

  const holds = (item: ItemState, w: { readonly id: string; readonly min?: number; readonly max?: number }): boolean => {
    const placed = item.prefixes.find((p) => p.modId === w.id) ?? item.suffixes.find((p) => p.modId === w.id);
    if (!placed) return false;
    if (w.min === undefined && w.max === undefined) return true;
    const v = rolled.get(placed);
    return v !== undefined && (w.min === undefined || v >= w.min) && (w.max === undefined || v <= w.max);
  };

  const seenCount = new Array<number>(watch.length).fill(0);
  let sum = 0;
  let sumSq = 0;
  let movesTotal = 0;
  let played = 0;
  const begun = Date.now();
  const deadline = opts.maxMillis === undefined ? Infinity : begun + opts.maxMillis;
  const giveUpAt = opts.maxMillis === undefined ? Infinity : begun + GIVE_UP_AFTER * opts.maxMillis;
  /**
   * Why a craft this long is not played out, in the words the result shows: the crafts played so far
   * when there are some, else the one that ran on.
   */
  const tooLong = (inThisOne: number): string => `too long a craft to play out — ${played > 0 && movesTotal / played > inThisOne
    ? `about ${Math.round(movesTotal / played).toLocaleString('en')}`
    : `over ${inThisOne.toLocaleString('en')}`} orbs and restarts a craft`;
  let shown = 0;
  const costs: number[] = [];
  const moveCount = new Map<string, number>();
  const spendBy = new Map<string, { action: McAction; count: number; spent: number; first?: number; rerolls?: number }>();
  /** This item has had an Exalt with the Omen of Catalysing Exaltation; a start over begins another. */
  let catalysed = false;
  /** One move played and what it spent — the line-by-line bill (`spendByMove`). */
  const tally = (a: McAction, spent: number, extra = 0): void => {
    const k = JSON.stringify(a);
    let e = spendBy.get(k);
    if (e) { e.count++; e.spent += spent; } else spendBy.set(k, e = { action: a, count: 1, spent });
    if (a.currency === 'desecrate' && a.echoes) e.rerolls = (e.rerolls ?? 0) + (extra > 0 ? 1 : 0);
    if (a.currency === 'restart') catalysed = false;
    else if (a.currency === 'exalt' && a.catalyst) {
      if (!catalysed) e.first = (e.first ?? 0) + 1;
      catalysed = true;
    }
  };
  // The sell rule: priced entries, and what starting over is worth — both fixed for the whole replay.
  const sellAt = opts.sell && valueOf && restartCost !== undefined ? opts.sell : undefined;
  const startOver = sellAt ? (() => {
    return restartCost! + (valueOf!(keyOf(classify(start))) ?? Infinity);
  })() : Infinity;
  const sold = new Array<number>(watch.length).fill(0);
  let revenue = 0;
  const REGAL: McAction = { currency: 'regal', strength: 'base' };
  const EXALT: McAction = { currency: 'exalt', strength: 'base' };
  const slotsLeft = (item: ItemState): number =>
    limits.prefixes + limits.suffixes - item.prefixes.length - item.suffixes.length;
  /** What filling an item costs before selling it, counted before any dice: a Regal if Magic, an Exalt a slot. */
  const fillCostOf = (item: ItemState): number => (item.rarity === 'magic'
    ? costOf(REGAL) + Math.max(0, slotsLeft(item) - 1) * costOf(EXALT)
    : item.rarity === 'rare' ? slotsLeft(item) * costOf(EXALT) : Infinity);
  /** Fill an item to every slot, as a player does before selling: spends and counts the orbs. */
  const fillUp = (item: ItemState): { item: ItemState; spent: number } => {
    let it = item;
    let spent = 0;
    const step = (a: McAction): boolean => {
      const next = play(a, it);
      if (next === undefined || next === 'nothing-rolls') return false;
      it = next;
      spent += costOf(a);
      tally(a, costOf(a));
      moveCount.set(a.currency, (moveCount.get(a.currency) ?? 0) + 1);
      return true;
    };
    if (it.rarity === 'magic' && !step(REGAL)) return { item: it, spent };
    while (it.rarity === 'rare' && slotsLeft(it) > 0 && step(EXALT));
    return { item: it, spent };
  };
  /** The best-priced watched set this item holds, if any: [entry, price]. */
  const bestSale = (item: ItemState): [number, number] | undefined => {
    let best: [number, number] | undefined;
    for (let k = 0; k < watch.length; k++) {
      const p = sellAt![k] ?? 0;
      if (p > 0 && (!best || p > best[1]) && watch[k]!.every((w) => holds(item, w))) best = [k, p];
    }
    return best;
  };
  for (let run = 0; run < runs; run++) {
    // Read every craft: one long craft takes tens of milliseconds, so reading it every 64 overshot a
    // 2-second clock by seconds and left a progress bar still for as long.
    const now = Date.now();
    if (run >= MIN_RUNS && now > deadline) break;
    const done = Math.min(1, Math.max(run / runs, (now - begun) / (opts.maxMillis ?? Infinity)));
    if (opts.onProgress && done - shown >= 0.01) {
      shown = done;
      opts.onProgress(done);
    }
    let item = opts.from ?? start;
    unknown = false;
    catalysed = false;
    let cost = 0;
    let moves = 0;
    const seen = new Uint8Array(watch.length);
    const look = (): void => {
      for (let k = 0; k < watch.length; k++) {
        if (seen[k] === 0 && watch[k]!.every((w) => holds(item, w))) seen[k] = 1;
      }
    };
    look();
    let prev: { readonly key: StateKey; readonly action: McAction } | undefined;
    for (;;) {
      const s = classify(item);
      const done = isGoal(s);
      if (!done && unknown && (!s.frac || !holdsUntracked(s))) unknown = false;
      const key = keyOf(s);
      if (prev && opts.onMove) opts.onMove(prev.key, prev.action, key, done, item);
      prev = undefined;
      if (done) { cost += finishCost?.(item) ?? 0; opts.onFinish?.(item, opts.from ?? start); break; }
      if (sellAt) {
        // Sell when the price beats carrying on: what starting over costs, less what finishing from here
        // would still have cost. Where the policy would bin the item anyway that is any price at all.
        const sale = bestSale(item);
        const here = valueOf!(key);
        if (sale && here !== undefined && sale[1] - fillCostOf(item) > startOver - here) {
          if (++moves > maxActions) return { ok: false, reason: tooLong(moves) };
          // Filled first — it can only gain: whatever lands is added, nothing comes off.
          const full = fillUp(item);
          const best = bestSale(full.item) ?? sale;
          sold[best[0]]! += 1;
          revenue += best[1];
          cost += full.spent + restartCost!;
          tally({ currency: 'restart', cost: restartCost! }, restartCost!);
          moveCount.set('sell', (moveCount.get('sell') ?? 0) + 1);
          item = start;
          look();
          continue;
        }
      }
      const action = policy.get(key);
      if (!action) return { ok: false, reason: `the policy has no move for state ${key}` };
      if (++moves > maxActions) return { ok: false, reason: tooLong(moves) };
      // The clock, read every 4,096 moves: a craft of millions of them is seconds on its own.
      if ((moves & 4095) === 0 && played < MIN_RUNS && Date.now() > giveUpAt) return { ok: false, reason: tooLong(moves) };
      moveCount.set(action.currency, (moveCount.get(action.currency) ?? 0) + 1);
      // One move on the real item: the emulator's, a Desecration's offer, or the replay's own dice.
      let usedBy: McAction | undefined; // the orb an emulated Lock says it used
      let echoed: McAction | undefined; // a bone on a full item as the bill names it, with the Echoes omen its second half uses
      const once = (a: McAction): { next: ItemState; extra: number } | string => {
        let extra = 0;
        let next: ItemState | 'nothing-rolls' | undefined;
        /** A bone on a full item: the plan's second half once its random mod is off (`McState.pend`). */
        const secondHalf = (left: ItemState) => {
          const bone = a.currency === 'lock' ? a.else : a;
          if (bone?.currency !== 'desecrate' || bone.over === undefined) return undefined;
          const at = keyOf({ ...classify(left), mark: true, pend: bone.over });
          const then = policy.get(at);
          if (then?.currency !== 'desecrate') return undefined;
          if (then.echoes) echoed = { ...bone, echoes: true };
          return { at, action: then };
        };
        if (opts.emulator) {
          const fb = a.currency === 'lock' ? a.else : a;
          const line = fb?.currency === 'desecrate' && fb.echoes && reroll ? reroll.above(key) : undefined;
          const bar = a.currency === 'lock' ? lock?.bar(key) : undefined;
          const moved = opts.emulator(a, item, {
            rng, start,
            worth: (it) => (valueOf ? valueOf(keyOf(classify(it))) ?? Infinity : Infinity),
            ...(line !== undefined ? { rerollAbove: line } : {}),
            ...(ctx.abyssMark !== undefined ? { abyssMark: ctx.abyssMark } : {}),
            ...(bar !== undefined ? { lockBar: bar } : {}),
            ...(reroll ? { rerollCost: reroll.cost } : {}),
            secondHalf: (left) => {
              const half = secondHalf(left);
              const above = half?.action.echoes ? reroll?.above(half.at) : undefined;
              return half && { action: half.action, ...(above !== undefined ? { rerollAbove: above } : {}) };
            },
            forgemarkSpot,
          });
          if ('illegal' in moved) return `the game refuses this ${a.currency} (${JSON.stringify(a)}) at state ${key}: ${moved.illegal}`;
          next = moved.item;
          extra = moved.extra ?? 0;
          if (moved.used) usedBy = moved.used;
        } else if (a.currency === 'desecrate') {
          const left = a.over === undefined ? item : remove(item, a.side);
          const half = secondHalf(left);
          if (a.over !== undefined && !half) return `the plan starts a bone on a full item at state ${key} and has no second half for it`;
          const o = half ? offer(half.action, left, half.at) : offer(a, item, key);
          next = o === undefined || o === 'nothing-rolls' ? o : o.item;
          if (o !== undefined && o !== 'nothing-rolls') extra = o.extra;
        } else {
          next = play(a, item);
        }
        if (next === undefined) return `the route plays a ${a.currency} move the replay does not model`;
        if (next === 'nothing-rolls') return `the policy played a ${a.currency} where nothing on the real item can roll`;
        return { next, extra };
      };
      let next: ItemState;
      let spent: number;
      let extra: number; // of it, an Echoes omen's
      let used: McAction = action; // the orb that touched the item
      if (action.currency === 'lock' && opts.emulator) {
        // The emulator plays the whole Lock — preview, then the orb or the fallback — and says which it used.
        const r = once(action);
        if (typeof r === 'string') return { ok: false, reason: r };
        if (!usedBy) return { ok: false, reason: `the emulator played Hinekora's Lock at state ${key} without saying which orb it used` };
        const usedNow: McAction = usedBy;
        next = r.next;
        used = usedNow;
        extra = r.extra;
        spent = costOf(action) - costOf(action.orb) + costOf(usedNow) + extra;
        if (usedNow !== action.orb) moveCount.set(usedNow.currency, (moveCount.get(usedNow.currency) ?? 0) + 1);
      } else if (action.currency === 'lock') {
        // Hinekora's Lock (markovLock.ts): the orb's result is seen first, and used only when it is worth at most
        // the plan's line to finish from; otherwise the orb stays in the stash and the fallback is played.
        const bar = lock?.bar(key);
        if (bar === undefined || action.else === undefined || !valueOf) return { ok: false, reason: `the plan plays Hinekora's Lock at state ${key} with no rule for its preview` };
        const seen = once(action.orb);
        if (typeof seen === 'string') return { ok: false, reason: seen };
        const lockPrice = costOf(action) - costOf(action.orb);
        if ((valueOf(keyOf(classify(seen.next))) ?? Infinity) <= bar) {
          next = seen.next;
          used = action.orb;
          extra = seen.extra;
          spent = lockPrice + costOf(action.orb) + extra;
        } else {
          const fb = once(action.else);
          if (typeof fb === 'string') return { ok: false, reason: fb };
          next = fb.next;
          used = action.else;
          extra = fb.extra;
          spent = lockPrice + costOf(action.else) + extra;
          moveCount.set(action.else.currency, (moveCount.get(action.else.currency) ?? 0) + 1);
        }
      } else {
        const r = once(action);
        if (typeof r === 'string') return { ok: false, reason: r };
        next = r.next;
        extra = r.extra;
        spent = costOf(action) + extra;
      }
      cost += spent;
      if (action.currency === 'lock') {
        // The bill names what was spent: the Lock on its own line, and the orb or the fallback the player used.
        const lockPrice = costOf(action) - costOf(action.orb);
        tally(action, lockPrice);
        tally(used === action.else ? echoed ?? used : used, spent - lockPrice, extra);
      } else {
        tally(echoed ?? action, spent, extra);
      }
      item = next;
      if (used.currency === 'fracture' || used.currency === 'forgemark' || used.currency === 'bloodmark') unknown = true;
      prev = { key, action };
      look();
    }
    played++;
    costs.push(cost);
    sum += cost;
    sumSq += cost * cost;
    movesTotal += moves;
    for (let k = 0; k < watch.length; k++) seenCount[k]! += seen[k]!;
  }
  const mean = sum / played;
  const variance = played > 1 ? Math.max(0, (sumSq - played * mean * mean) / (played - 1)) : 0;
  return {
    ok: true,
    runs: played,
    meanCost: mean,
    stdErr: Math.sqrt(variance / played),
    meanActions: movesTotal / played,
    seen: seenCount.map((c) => c / played),
    costPercentiles: percentiles(costs),
    ...(sellAt ? { sales: { revenue: revenue / played, perEntry: sold.map((n) => n / played) } } : {}),
    movesPerCraft: Object.fromEntries([...moveCount].map(([k, n]) => [k, n / played])),
    spendByMove: [...spendBy.values()].map((e) => ({ action: e.action, count: e.count / played, spent: e.spent / played, ...(e.first ? { first: e.first / played } : {}), ...(e.rerolls !== undefined ? { rerolls: e.rerolls / played } : {}) })),
  };
}

/** The 0th to 100th percentile of `xs`, nearest-rank — 101 values, however many crafts were played. */
export function percentiles(xs: readonly number[]): number[] {
  const sorted = [...xs].sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  return Array.from({ length: 101 }, (_, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!);
}
