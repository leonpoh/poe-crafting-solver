import type { AffixType, CurrencyTier, ItemBase, ItemState, Mod, PatchData, PlacedMod, SideCounts } from './types.ts';
import { CURRENCY_FLOOR, TABLET_CATEGORY } from './types.ts';
import { CRAFTED_SOURCES, familiesOf, familyAvailable, itemFamilies, modTierWeight, poolTotalWeight, resolveMod } from './pool.ts';
import { limitsOf, magicLimits, prefixCount, prefixesFull, suffixCount, suffixesFull, whiteItem } from './item.ts';

export interface AddAffixOptions {
  /** Currency-strength floor ilvl. Default 0 (base). */
  floor?: number;
  /** Only the desired tier and better (higher ilvl). Index into mod.tiers. Default 0 (any tier). */
  minTierIndex?: number;
  /** Omen constraint: restrict the roll to one side (Sinistral = prefix, Dextral = suffix). */
  constrainTo?: AffixType;
  /**
   * Families already on the item, excluded from the denominator (real-game family exclusion, D6).
   * Omit for the Java-parity denominator (no exclusion). The currency wrappers set this from the item.
   */
  occupiedFamilies?: ReadonlySet<string>;
  /**
   * Max mods per side for the slot-branch, overriding BOTH sides — the Magic rung (`magicLimits`, D2), which is
   * the only caller that needs it. Absent means the ITEM's own limits (`limitsOf`), which a socketed
   * rune may have raised on one side, so a Rare's cap is never written down here.
   */
  slotLimits?: SideCounts;
}

/**
 * Analytic probability that adding one random affix yields `desiredModId`.
 * Faithful port of `ExaltAndRegalProbability.NormalCompute` (shared by transmute/aug/regal/exalt):
 *
 *   numerator   = summed weight of the desired mod's eligible tiers
 *   denominator = total eligible weight of the pool(s) the roll draws from, per the slot state
 *
 * The caller is responsible for legality (family available, correct rarity/slots) — this only does
 * the weight-pool math, exactly as the Java routine does.
 */
export function addAffixProbability(data: PatchData, item: ItemState, desiredModId: string, opts: AddAffixOptions = {}): number {
  return addAffixProbabilityFromPools(
    data, item, desiredModId, item.base.pools.normal.prefixes, item.base.pools.normal.suffixes, opts,
  );
}

/**
 * Shared slot-branch weight-pool math, parameterised by the prefix/suffix id-pools it draws from.
 * `addAffixProbability` passes the base's normal pools; desecration passes normal ∪ desecrated.
 */
function addAffixProbabilityFromPools(
  data: PatchData, item: ItemState, desiredModId: string,
  prefixPool: readonly string[], suffixPool: readonly string[], opts: AddAffixOptions = {},
): number {
  const mod = resolveMod(data, desiredModId);
  const floor = opts.floor ?? 0;
  const cap = item.level;
  const constrainTo = opts.constrainTo;

  // A one-sided omen can't produce a mod of the other side.
  if (constrainTo !== undefined && mod.type !== constrainTo) return 0;

  const weight = modTierWeight(mod, floor, cap, opts.minTierIndex ?? 0);
  if (weight === 0) return 0;

  const usePrefixes = constrainTo !== 'suffix';
  const useSuffixes = constrainTo !== 'prefix';
  const exclude = opts.occupiedFamilies;
  const totalPrefix = usePrefixes ? poolTotalWeight(data, prefixPool, floor, cap, exclude) : 0;
  const totalSuffix = useSuffixes ? poolTotalWeight(data, suffixPool, floor, cap, exclude) : 0;

  // Per SIDE, since a rune can raise one of them (Serle's Triumph allows a fourth suffix). A given
  // `slotLimits` still overrides both, which is how the Magic rung is enforced.
  const limits = limitsOf(item.base);
  const limP = opts.slotLimits?.prefixes ?? limits.prefixes;
  const limS = opts.slotLimits?.suffixes ?? limits.suffixes;
  const pf = prefixCount(item);
  const sf = suffixCount(item);
  const hasPrefixes = usePrefixes && totalPrefix > 0;
  const hasSuffixes = useSuffixes && totalSuffix > 0;

  // Both sides open → draw from the combined pool.
  if (pf < limP && sf < limS && hasPrefixes && hasSuffixes) {
    return weight / (totalPrefix + totalSuffix);
  }
  // Only prefixes reachable (suffixes full or unavailable).
  if (mod.type === 'prefix' && pf < limP && hasPrefixes && (sf >= limS || !hasSuffixes)) {
    return weight / totalPrefix;
  }
  // Only suffixes reachable.
  if (mod.type === 'suffix' && sf < limS && hasSuffixes && (pf >= limP || !hasPrefixes)) {
    return weight / totalSuffix;
  }
  return 0;
}

/** Currencies that add one random NORMAL-pool affix — they share the same weight-pool math and
 *  differ only in the item rarity they act on. */
export type NormalAddCurrency = 'transmute' | 'augment' | 'regal' | 'exalt';

/** Rarity a currency legally acts on (transmute white, aug/regal magic, exalt rare). */
const VALID_RARITY: Record<NormalAddCurrency, ReadonlySet<ItemState['rarity']>> = {
  transmute: new Set(['normal']),
  augment: new Set(['magic']),
  regal: new Set(['magic']),
  exalt: new Set(['rare']),
};

/**
 * The rarity a currency LEAVES the item at, which is what decides how many mods a side can hold (D2,
 * magic = 1+1, or what the base changes that to, `magicLimits`): transmute/augment leave it Magic; regal/exalt leave it Rare, where the
 * cap is the ITEM's own (`limitsOf`, which a socketed rune may have raised). So augment on a 1-prefix
 * Magic item can only add a suffix, while regal — which converts to Rare — may add either.
 */
const RESULT_RARITY: Record<NormalAddCurrency, 'magic' | 'rare'> = {
  transmute: 'magic', augment: 'magic', regal: 'rare', exalt: 'rare',
};

export interface CurrencyOptions {
  /** Orb strength (raises the tier floor). Default 'base'. */
  currencyTier?: CurrencyTier;
  /** Desired tier or better. Default 0 (any tier of the mod). */
  minTierIndex?: number;
  /** Omen: 'prefix' (Sinistral) or 'suffix' (Dextral). */
  constrainTo?: AffixType;
}

/**
 * Probability that `currency` adds `desiredModId` to `item`, 0 if the move is illegal: wrong rarity,
 * mod not a normal-pool mod of the base, its family already present, or its side is full. Legal
 * cases defer to the shared `addAffixProbability` (the Java NormalCompute math).
 */
export function addNormalAffixProbability(
  data: PatchData, item: ItemState, currency: NormalAddCurrency, desiredModId: string, opts: CurrencyOptions = {},
): number {
  if (!VALID_RARITY[currency].has(item.rarity)) return 0;
  const mod = data.mods.get(desiredModId);
  if (!mod || mod.source !== 'normal') return 0;
  const pool = item.base.pools.normal;
  if (!pool.prefixes.includes(desiredModId) && !pool.suffixes.includes(desiredModId)) return 0;
  if (!familyAvailable(data, item, mod)) return 0;
  const magicResult = RESULT_RARITY[currency] === 'magic';
  const limits = magicResult ? magicLimits(limitsOf(item.base)) : limitsOf(item.base);
  const sideLimit = mod.type === 'prefix' ? limits.prefixes : limits.suffixes;
  if (mod.type === 'prefix' && item.prefixes.length >= sideLimit) return 0;
  if (mod.type === 'suffix' && item.suffixes.length >= sideLimit) return 0;

  const addOpts: AddAffixOptions = {
    floor: CURRENCY_FLOOR[currency][opts.currencyTier ?? 'base'],
    occupiedFamilies: itemFamilies(data, item), // real-game family exclusion (D6)
    // The Magic rung is the override (D2); a Rare result lets the math read the item's own limits.
    ...(magicResult ? { slotLimits: limits } : {}),
  };
  if (opts.minTierIndex !== undefined) addOpts.minTierIndex = opts.minTierIndex;
  if (opts.constrainTo !== undefined) addOpts.constrainTo = opts.constrainTo;
  return addAffixProbability(data, item, desiredModId, addOpts);
}

export interface TransmuteOptions extends CurrencyOptions {
  /** Item level (tier ilvl cap). Default 100. */
  level?: number;
}

/** Transmutation orb on a white `base` → one random normal affix (both slots open). */
export function transmuteProbability(data: PatchData, base: ItemBase, desiredModId: string, opts: TransmuteOptions = {}): number {
  return addNormalAffixProbability(data, whiteItem(base, opts.level ?? 100), 'transmute', desiredModId, opts);
}

/** Augmentation orb on a magic `item` → fills its open affix slot from the normal pool. */
export function augmentationProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'augment', desiredModId, opts);
}

/** Regal orb on a magic `item` (→ rare) → adds one normal affix. */
export function regalProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'regal', desiredModId, opts);
}

/** Exalted orb on a rare `item` → adds one normal affix to an open slot. */
export function exaltProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'exalt', desiredModId, opts);
}

/**
 * Probability that `currency` — a Transmutation on a Normal item, a Regal on a Magic one, an Exalt on a
 * Rare — lands ANY modifier on `side`: a throwaway (`Throwaway`, types.ts), rolled for the Perfect
 * Essence or Annulment after it to remove.
 *
 * The sum of the per-mod chances over that side's pool, so every rule an ordinary add obeys holds here
 * by construction rather than by copy: the rarity the orb acts on, the Magic 1+1 rung, the orb's ilvl
 * floor, the item-level cap, a side omen, and the families already on the item (D6). With the side's
 * own Exaltation omen it is exactly 1 wherever that side has room.
 *
 * Every modifier on the side counts, a target's included, and at any tier: the next step removes the
 * throwaway whatever it turned out to be, so neither which mod nor how well it rolled can matter.
 */
export function throwawayProbability(
  data: PatchData, item: ItemState, currency: 'transmute' | 'regal' | 'exalt', side: AffixType,
  opts: Pick<CurrencyOptions, 'currencyTier' | 'constrainTo'> = {},
): number {
  const pool = side === 'prefix' ? item.base.pools.normal.prefixes : item.base.pools.normal.suffixes;
  let p = 0;
  for (const id of pool) p += addNormalAffixProbability(data, item, currency, id, opts);
  return p;
}

/** Annulment omen: none (any mod), sinistral (prefix only), dextral (suffix only), light (desecrated). */
export type AnnulOmen = 'none' | 'sinistral' | 'dextral' | 'light';

/**
 * Omens that change what a CHAOS ORB removes.
 *
 * `whittling` is the Omen of Whittling, and it is a CHAOS omen — not an Annulment one. Traced to
 * poe2db 2026-09-02: *"your next Chaos Orb will remove the lowest level modifier"*, internal id
 * `OmenOnChaosLowestLevelMod`. Worth stating because it is easy to assume otherwise from how players
 * describe the slam-and-clean loop, and TODO 12 specified it as an Annulment omen throughout.
 *
 * **"Lowest LEVEL", not "lowest tier".** The distinction is not pedantry: tier numbers are per-mod and
 * not comparable across mods (a T5 of a five-tier mod is its worst roll; a T5 of a ten-tier mod is
 * mid-range), so "lowest tier" would have no well-defined meaning on an item carrying both. Item
 * level is one scale for every mod on the item, and every tier already carries its `ilvl`.
 *
 * The Sinistral/Dextral Erasure omens ("remove only prefix/suffix modifiers") are the other two chaos
 * omens and are deliberately NOT modelled here yet — see `stepOmenIds` in the optimizer for why the
 * `constrainTo` field on a chaos step is a different thing from them.
 */
/** Whittling: removes the lowest-level mod. Sinistral/Dextral Erasure: removes only a prefix/suffix
 *  ("your next Chaos Orb will remove only prefix modifiers", poe2db 2026-11-15). */
export type ChaosOmen = 'none' | 'whittling' | 'sinistral' | 'dextral';

/**
 * The modifiers an Omen of Whittling would consider "lowest level" on this item.
 *
 * Returns every removable mod tied at the minimum tier ilvl, so a caller can price the tie. A
 * FRACTURED mod is excluded, as it is from every other removal pool — it cannot be taken.
 *
 * A placed mod's level is the ilvl of the TIER IT WAS ROLLED AT, which is why `addMod` had to start
 * honouring a step's `minTierIndex` before this could mean anything: while every mid-plan add landed
 * at tier 0 — the lowest ilvl a mod has — everything a plan added tied for lowest.
 */
export function lowestLevelMods(data: PatchData, item: ItemState): string[] {
  const placed = [...item.prefixes, ...item.suffixes].filter((p) => !p.fractured);
  const levelOf = (p: PlacedMod): number => {
    const mod = data.mods.get(p.modId);
    const tier = mod?.tiers.find((t) => t.name === p.tierName);
    // An unresolvable tier falls back to the mod's lowest, which is the conservative reading: it can
    // only make the mod look MORE likely to be whittled, never less.
    return tier?.ilvl ?? mod?.tiers[0]?.ilvl ?? 0;
  };
  if (placed.length === 0) return [];
  const min = Math.min(...placed.map(levelOf));
  return placed.filter((p) => levelOf(p) === min).map((p) => p.modId);
}

/**
 * Probability that an Orb of Annulment removes the mod `targetModId` currently on `item`.
 * Faithful port of `AnnulProbability.ComputePercentageAnnul` — annul removes a uniformly random mod:
 *   none      → 1 / (total mods)
 *   sinistral → 1 / (prefixes)   for a prefix,  else 0
 *   dextral   → 1 / (suffixes)   for a suffix,  else 0
 *   light     → 1 if the target is a desecrated mod on a desecrated item, else 0
 * Returns 0 if the target isn't on the item.
 */
export function annulProbability(data: PatchData, item: ItemState, targetModId: string, opts: { omen?: AnnulOmen } = {}): number {
  const onPrefix = item.prefixes.some((p) => p.modId === targetModId);
  const onSuffix = item.suffixes.some((p) => p.modId === targetModId);
  if (!onPrefix && !onSuffix) return 0;
  // A fractured mod is locked — it can't be the one annulled, and it's excluded from the removal pool
  // (so removing any OTHER mod is likelier). Only non-fractured mods are removal candidates.
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === targetModId);
  if (placed?.fractured) return 0;

  const pf = item.prefixes.filter((p) => !p.fractured).length;
  const sf = item.suffixes.filter((p) => !p.fractured).length;
  switch (opts.omen ?? 'none') {
    case 'none': return pf + sf > 0 ? 1 / (pf + sf) : 0;
    case 'sinistral': return onPrefix && pf > 0 ? 1 / pf : 0;
    case 'dextral': return onSuffix && sf > 0 ? 1 / sf : 0;
    case 'light': {
      // A bone may place an ordinary-pool mod; it is the bone's, so Light takes it too (`placed.desecrated`,
      // as the MDP's `classifyStart` and the Quick check read it).
      const mod = data.mods.get(targetModId);
      return item.desecrated === true && (mod?.source === 'desecrated' || placed?.desecrated === true) ? 1 : 0;
    }
  }
}

/** Remove the first placed mod matching `modId` (prefixes then suffixes), keeping rarity/level. */
function removeFromItem(item: ItemState, modId: string): ItemState {
  const drop = (arr: readonly PlacedMod[]): PlacedMod[] => {
    const i = arr.findIndex((p) => p.modId === modId);
    return i < 0 ? [...arr] : [...arr.slice(0, i), ...arr.slice(i + 1)];
  };
  const inPrefix = item.prefixes.some((p) => p.modId === modId);
  return { ...item, prefixes: inPrefix ? drop(item.prefixes) : [...item.prefixes], suffixes: inPrefix ? [...item.suffixes] : drop(item.suffixes) };
}

/**
 * Chaos Orb (PoE2): on a **Rare** item, remove one **uniformly-random** existing mod and add one new
 * **weighted** mod. The probability of the specific swap "remove `removeModId`, add `addModId`" factors
 * cleanly into P(remove it) × P(add it):
 *   • removal = a no-omen Annulment → 1 / (total mods on the item), 0 if the mod isn't there;
 *   • add     = an Exalt on the freed item → weighted, any open side (the add is NOT tied to the removed
 *     mod's side — a removed suffix can be replaced by a prefix), family-excluding the mods that remain.
 * `opts` tune the add (orb tier, tier target).
 *
 * With an **Omen of Whittling** the removal stops being uniform and becomes the lowest-LEVEL modifier
 * — see `ChaosOmen`. The add is untouched by the omen, so the factorisation still holds and only the
 * first factor changes.
 */
export function chaosProbability(
  data: PatchData, item: ItemState, removeModId: string, addModId: string,
  opts: CurrencyOptions & { omen?: ChaosOmen } = {},
): number {
  if (item.rarity !== 'rare') return 0; // Chaos Orbs act on Rare items
  const removeP = chaosRemovalProbability(data, item, removeModId, opts.omen ?? 'none');
  if (removeP === 0) return 0;
  return removeP * exaltProbability(data, removeFromItem(item, removeModId), addModId, opts);
}

/**
 * P(a Chaos Orb removes `removeModId`), which is the only factor an omen touches.
 *
 * Without an omen this is a no-omen Annulment: uniform over the removable mods. With Whittling the
 * game takes the lowest-level modifier, so the target is taken iff it IS that modifier.
 *
 * **The tie is the one untraced piece, and is modelled by RULING rather than by evidence.** Where
 * several mods share the lowest level, poe2db's text ("will remove the lowest level modifier") does
 * not say which the game picks. Uniform among the tied is modelled — 50/50 on two, 1/k on k — which
 * the user chose on 2026-09-02 and which matches every other pick-among-equals in this engine (an
 * unomened Annulment, a boss-omened Desecration). Note what that is and is not: a decision to model
 * it this way, NOT an observation of the game. It stays on docs/validation.md's deferred list until
 * someone sees a tie resolve in play. It is also the conservative direction for the common
 * case: a plan that whittles junk off gets a LOWER probability than a deterministic tiebreak in its
 * favour would give it, so the model cannot flatter such a plan.
 */
export function chaosRemovalProbability(
  data: PatchData, item: ItemState, removeModId: string, omen: ChaosOmen = 'none',
): number {
  // Erasure narrows the removal to one side, exactly as the Annulment side omens do.
  if (omen === 'sinistral' || omen === 'dextral') return annulProbability(data, item, removeModId, { omen });
  if (omen !== 'whittling') return annulProbability(data, item, removeModId);
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === removeModId);
  if (!placed || placed.fractured === true) return 0;
  const lowest = lowestLevelMods(data, item);
  return lowest.includes(removeModId) ? 1 / lowest.length : 0;
}

/** Number of modifiers an Orb of Alchemy rolls onto a white item (PoE2: fixed at 4). */
export const ALCHEMY_MOD_COUNT = 4;

/** Number of modifiers an Omen of Greater Exaltation makes an Exalted Orb add (PoE2: fixed at 2). */
export const GREATER_EXALT_MOD_COUNT = 2;

/** A mod a multi-draw currency must land, and the tier it must land at or above. */
export interface DrawTarget {
  readonly modId: string;
  /** Index into `mod.tiers`; the draw counts only at this tier or better. Default 0 (any tier). */
  readonly minTierIndex?: number;
}

/**
 * P(every one of `targets` lands) when a currency rolls `draws` modifiers onto `item` at once.
 *
 * ONE recursion, two currencies. An Orb of Alchemy is four draws onto a white base; an Exalted Orb
 * under an Omen of Greater Exaltation is two draws onto the Rare you hold. The mechanics are the
 * same underneath — sequential weighted draws from the normal pool, where each draw shrinks the pool
 * it came from (the mod's families are now occupied) and can close a side (three per side on a Rare)
 * — and the differences are all parameters: how many draws, what the item already carries, and the
 * ilvl floor the orb's strength imposes. Writing it twice is how two currencies come to disagree
 * about family exclusion, so they share it.
 *
 * Exact, not sampled: the recursion enumerates the draw orders and sums them, which is why the
 * caller never has to say which mod lands first.
 *
 * **A target that lands at too LOW a tier is a failure, not a retry.** Its family is occupied, so the
 * craft can no longer reach the tier it asked for — the branch contributes 0. That is why a needed
 * mod advances only on its at-or-above-tier weight (`good`) while every mod, needed or not, occupies
 * its family on its FULL weight (`w`). Alchemy passes no tier requirements, where the two coincide.
 */
function multiDrawProbability(
  data: PatchData, item: ItemState, targets: readonly DrawTarget[], draws: number,
  opts: { floor?: number } = {},
): number {
  const floor = opts.floor ?? 0;
  // The ITEM's per-side limits, not a constant: a socketed rune can allow a fourth suffix, and a side
  // that is full stops being offered for the rest of the draw.
  const limits = limitsOf(item.base);
  const cap = item.level;
  const need = new Set(targets.map((t) => t.modId));
  if (need.size === 0 || need.size !== targets.length || need.size > draws) return 0;

  // Families already on the item are unreachable for the whole roll — the same D6 exclusion every
  // single-draw currency applies, only here it also has to hold BETWEEN the draws.
  const held = itemFamilies(data, item);
  const goodOf = new Map(targets.map((t) => [t.modId, t.minTierIndex ?? 0]));
  const build = (ids: readonly string[], side: AffixType) =>
    ids.map((id) => {
      const m = resolveMod(data, id);
      return {
        id, side, families: familiesOf(m),
        w: modTierWeight(m, floor, cap, 0),
        good: modTierWeight(m, floor, cap, goodOf.get(id) ?? 0),
      };
    }).filter((x) => x.w > 0 && !x.families.some((f) => held.has(f)));
  const pre = build(item.base.pools.normal.prefixes, 'prefix');
  const suf = build(item.base.pools.normal.suffixes, 'suffix');
  const reachable = new Map([...pre, ...suf].map((x) => [x.id, x]));
  for (const t of need) if ((reachable.get(t)?.good ?? 0) <= 0) return 0;

  const occupied = new Set<string>();
  const f = (left: number, pf: number, sf: number): number => {
    if (need.size === 0) return 1;      // every target already landed
    if (left < need.size) return 0;     // too few draws left to catch them all
    const pool = [...(pf < limits.prefixes ? pre : []), ...(sf < limits.suffixes ? suf : [])]
      .filter((x) => !x.families.some((fam) => occupied.has(fam)));
    let total = 0;
    for (const x of pool) total += x.w;
    if (total === 0) return 0;
    let p = 0;
    for (const x of pool) {
      // A mod occupies ALL of its families for the rest of this branch, not just the primary one.
      const added = x.families.filter((fam) => !occupied.has(fam));
      for (const fam of added) occupied.add(fam);
      const wasNeeded = need.delete(x.id); // true iff x was a still-needed target
      // A needed mod only advances the craft on its at-or-above-tier mass; the rest of its weight is
      // a branch where the family is spent on a roll too low to accept, which can never recover.
      const w = wasNeeded ? x.good : x.w;
      if (w > 0) p += (w / total) * f(left - 1, x.side === 'prefix' ? pf + 1 : pf, x.side === 'suffix' ? sf + 1 : sf);
      if (wasNeeded) need.add(x.id);
      for (const fam of added) occupied.delete(fam);
    }
    return p;
  };
  return f(draws, prefixCount(item), suffixCount(item));
}

/**
 * Orb of Alchemy (PoE2): a white item becomes Rare with 4 modifiers rolled at once — equivalent to 4
 * sequential weighted draws from the normal pool without replacement (family-excluded, max 3 per side,
 * random side). Returns P(all of `targetModIds` land among the 4). Exact via recursion over the draws
 * (each level's pool shrinks as families fill and a side caps out); "any tier" targets for now. 0 if a
 * target is off-pool, if there are >4 targets, or if the targets can't co-exist (shared family / side).
 */
export function alchemyProbability(
  data: PatchData, base: ItemBase, targetModIds: readonly string[], opts: { level?: number } = {},
): number {
  if (new Set(targetModIds).size !== targetModIds.length) return 0;
  return multiDrawProbability(
    data, whiteItem(base, opts.level ?? 100), targetModIds.map((modId) => ({ modId })), ALCHEMY_MOD_COUNT,
  );
}

/**
 * Omen of Greater Exaltation: **"your next Exalted Orb will add two random modifiers"** — traced to
 * poe2db 2026-09-02, internal id `OmenOnExaltAddTwoMods`. Returns P(both `targets` land on this one
 * orb, in either order).
 *
 * NOT a lever on the Exalt step, and `levers.test.ts` is what enforces that: a lever may change a
 * step's odds and price and nothing else, while this leaves a DIFFERENT item behind. So it is its own
 * step, enumerated where the orderings are.
 *
 * `currencyTier` is the strength of the orb the omen is spent on. That a Greater or Perfect Exalted
 * Orb can carry the omen is the user's ruling (2026-09-02) rather than something the item text
 * settles — "your next Exalted Orb" against a Greater Exalted Orb that is its own BaseType
 * (`CurrencyAddModToRare2`). Recorded in docs/validation.md as a ruling, not an observation.
 *
 * Returns 0 for anything the game refuses: a non-Rare item, fewer than two free slots, a target
 * outside the base's normal pool, a family already on the item, and two targets of one family.
 * The **one open slot** case is deliberately unmodelled — see `GREATER_EXALT_MOD_COUNT`'s caller in
 * plan.ts.
 */
export function greaterExaltProbability(
  data: PatchData, item: ItemState, targets: readonly DrawTarget[], opts: CurrencyOptions = {},
): number {
  if (item.rarity !== 'rare' || targets.length !== GREATER_EXALT_MOD_COUNT) return 0;
  // On an item with only ONE free slot this returns 0, and the recursion is what says so rather than
  // a guard here: the second draw finds both sides capped and the branch dies. An explicit
  // `free < 2` check was written first and DELETED — no mutation could distinguish it, which is the
  // project's standing test for a branch that is not really there. What the game does with a
  // half-spendable omen is untraced, and the move is dominated wherever it would be legal (it can
  // only land what a plain Exalt lands, with the omen's price on top), so nothing here claims it.
  for (const t of targets) {
    const mod = data.mods.get(t.modId);
    if (!mod || mod.source !== 'normal') return 0;
  }
  return multiDrawProbability(data, item, targets, GREATER_EXALT_MOD_COUNT, {
    floor: CURRENCY_FLOOR.exalt[opts.currencyTier ?? 'base'],
  });
}

/** Essence omen: none (any mod removed), sinistral (prefix-only removal), dextral (suffix-only removal). */
export type EssenceOmen = 'none' | 'sinistral' | 'dextral';

/**
 * Probability that a **perfect essence** removes the specific mod `removedModId`.
 * A perfect essence adds its guaranteed mod (of slot `essenceType`, deterministic — see
 * `essenceForcedProbability`) while removing one random existing mod; this is that random-remove
 * component. Faithful port of `EssenceProbability.ComputePercentageEssence` (pf/sf = prefix/suffix
 * counts *before* the essence):
 *
 *   none      → on a FULL side it makes room there: 1/pf over the prefixes for a prefix essence with every prefix
 *               slot taken, 0 for a suffix (the maintainer, tried in game 2026-12-31), and the mirror for a suffix
 *               essence; otherwise 1/(pf+sf). The Java port read a full side as 1/(pf+sf) too
 *   sinistral → 1/pf, but 0 unless the removed mod is a prefix
 *   dextral   → 1/sf, but 0 unless the removed mod is a suffix
 *
 * Returns 0 if `removedModId` isn't on the item.
 */
export function perfectEssenceProbability(
  data: PatchData,
  item: ItemState,
  essenceType: AffixType,
  removedModId: string,
  opts: { omen?: EssenceOmen } = {},
): number {
  const onPrefix = item.prefixes.some((p) => p.modId === removedModId);
  const onSuffix = item.suffixes.some((p) => p.modId === removedModId);
  if (!onPrefix && !onSuffix) return 0;
  // Fractured mods are locked: never the one removed, and out of the removal pool (see annulProbability).
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === removedModId);
  if (placed?.fractured) return 0;

  const pf = item.prefixes.filter((p) => !p.fractured).length;
  const sf = item.suffixes.filter((p) => !p.fractured).length;
  switch (opts.omen ?? 'none') {
    case 'none': {
      if (essenceType === 'prefix' ? prefixesFull(item) : suffixesFull(item)) {
        return essenceType === 'prefix' ? (onPrefix ? 1 / pf : 0) : onSuffix ? 1 / sf : 0;
      }
      return 1 / (pf + sf);
    }
    case 'sinistral': return onPrefix && pf > 0 ? 1 / pf : 0;
    case 'dextral': return onSuffix && sf > 0 ? 1 / sf : 0;
  }
}

const RIVALS = new WeakMap<ItemBase['pools']['essence'], Map<string, readonly Mod[]>>();

/**
 * The OTHER modifiers the essence that gives `mod` can give on a base with this essence pool: empty for every essence
 * that names one. The Essence of the Infinite reads "Strength, Dexterity or Intelligence" and gives one the base can
 * roll: an Amulet's is one of three, a two-attribute armour's one of two, an Energy Shield armour's always Intelligence.
 * The data holds one modifier per attribute, so the ones that share the essence's name are the choice (POE2_HTC, 2026-12-22).
 */
export function essenceRivals(data: PatchData, pool: ItemBase['pools']['essence'], mod: Mod): readonly Mod[] {
  if (!isEssenceMod(mod)) return [];
  let byMod = RIVALS.get(pool);
  if (!byMod) RIVALS.set(pool, byMod = new Map<string, readonly Mod[]>());
  let out = byMod.get(mod.id);
  if (!out) {
    const name = mod.tiers[0]?.name;
    out = (mod.type === 'prefix' ? pool.prefixes : pool.suffixes).filter((id) => id !== mod.id)
      .flatMap((id) => { const m = data.mods.get(id); return m && m.source === mod.source && name !== undefined && m.tiers[0]?.name === name ? [m] : []; });
    byMod.set(mod.id, out);
  }
  return out;
}

/** What an essence can give on `item` as it finds it: `mod`, and each other attribute not already on it (`essenceRivals`). */
export const essenceGives = (data: PatchData, item: ItemState, mod: Mod): readonly Mod[] =>
  [mod, ...essenceRivals(data, item.base.pools.essence, mod).filter((m) => familyAvailable(data, item, m))];

/**
 * The chance the essence that gives `mod` picks it on `item`. The game publishes no odds for the pick, so each
 * attribute is counted as equally likely: an estimate.
 */
export const essencePickChance = (data: PatchData, item: ItemState, mod: Mod): number => 1 / essenceGives(data, item, mod).length;

/**
 * A non-perfect essence (Lesser/Normal/Greater) forces its mod: certain when it names one, `essencePickChance` when it
 * picks an attribute (no weights; user: "the essence is deterministic"). Per the
 * PoE2 rule these apply ONLY to a **Magic** item (adding the mod and converting it to Rare), never a
 * white or an already-Rare item. Above 0 only if the forced add is legal: item is Magic, the mod
 * exists, its side has an open slot, its family isn't already present, and the chosen essence level's
 * tier is within the item's level; otherwise 0. `essenceTier` selects which level (Lesser/Normal/
 * Greater) — an essence mod's tiers ARE its levels; it defaults to the lowest (Lesser).
 */
export function essenceForcedProbability(
  data: PatchData, item: ItemState, forcedModId: string, essenceTier?: number,
): number {
  if (item.rarity !== 'magic') return 0; // regular essences apply only to magic items
  const mod = data.mods.get(forcedModId);
  if (!mod) return 0;
  const slotOpen = mod.type === 'prefix' ? !prefixesFull(item) : !suffixesFull(item);
  if (!slotOpen) return 0;
  if (!familyAvailable(data, item, mod)) return 0;
  const tier = mod.tiers[essenceTier ?? 0];
  if (tier === undefined || tier.ilvl > item.level) return 0;
  return essencePickChance(data, item, mod);
}

/** Desecration boss omen: Blackblooded=Kurgal, Liege=Amanamu, Sovereign=Ulaman. */
export type DesecrationBossOmen = 'blackblooded' | 'liege' | 'sovereign';
const DES_BOSS_TAG: Record<DesecrationBossOmen, string> = {
  blackblooded: 'kurgal_mod', liege: 'amanamu_mod', sovereign: 'ulaman_mod',
};

/**
 * The boss omen that targets a desecrated mod, from the mod's own boss tag — the inverse of
 * `DES_BOSS_TAG`. Every desecrated mod carries exactly one boss tag (kurgal/amanamu/ulaman), so its
 * omen is unambiguous. Returns undefined for a mod with no boss tag (not a desecrated mod). This is
 * how the optimizer picks the omen that makes a specific desecrated mod craftable (P = 1/N over that
 * boss's slot pool).
 */
/**
 * Which bone a Desecration consumes, by base category. Straight from the item text:
 *   Jawbone    — "Desecrates a Rare Weapon or Quiver"
 *   Rib        — "Desecrates a Rare Armour"
 *   Collarbone — "Desecrates a Rare Amulet, Ring or Belt"
 *   Cranium    — "Desecrates a Rare Jewel"        (Preserved only: poe2db lists no Gnawed or Ancient Cranium)
 *
 * A game MECHANIC rather than extracted data, so it lives here beside DES_BOSS_TAG and CURRENCY_FLOOR
 * rather than in data/patches — those hold what the poe2db extraction produces, and this is neither
 * extracted nor regenerated.
 *
 * An unknown category falls back to `rib`, which is the conservative answer for both things this
 * drives: a mid-priced bone, and NO boss targeting (see below). Claiming a plan works when it can't is
 * the worse failure.
 */
export type DesecrationBone = 'jawbone' | 'rib' | 'collarbone' | 'cranium';

const BONE_BY_CATEGORY: Record<string, DesecrationBone> = {
  // "Weapon or Quiver"
  Bows: 'jawbone', Crossbows: 'jawbone', OneHand_Maces: 'jawbone', Quarterstaves: 'jawbone', Talismans: 'jawbone',
  Sceptres: 'jawbone', Spears: 'jawbone', Staves: 'jawbone', TwoHand_Maces: 'jawbone',
  Wands: 'jawbone', Quivers: 'jawbone',
  // 1.0's swords and daggers carry the `weapon` tag every Weapon desecrated mod spawns on (RePoE, poe2db).
  OneHand_Swords: 'jawbone', TwoHand_Swords: 'jawbone', Daggers: 'jawbone',
  // A trap too: 1.0's trap bases carry `two_hand_weapon, weapon` (RePoE-fork, read 2026-12-17), and its 12 desecrated
  // mods (poe2db's trap page, shipped since 2026-12-12) spawn on `trap`. It sat in `NO_BONE` from the pre-1.0 tags.
  Traps: 'jawbone',
  // "Armour" — shields, bucklers and foci included: all carry armour/evasion/energy-shield.
  Body_Armours: 'rib', Boots: 'rib', Gloves: 'rib', Helmets: 'rib',
  Shields: 'rib', Bucklers: 'rib', Foci: 'rib',
  // "Amulet, Ring or Belt"
  // Belts were listed in this comment for weeks before the category existed, and the fallthrough was
  // NOT harmless: `?? 'rib'` would have charged a belt the armour bone (0.41ex against the
  // collarbone's 4.69ex on the 2026-09-02 sheet, ~11x under) and, because `bossOmenAllowed` is
  // defined as "not rib", silently refused the boss omens the game does allow on a belt.
  Amulets: 'collarbone', Rings: 'collarbone', Belts: 'collarbone',
  // "a Rare Jewel": Ruby, Emerald, Sapphire, Diamond and the Time-Lost four (tools/refresh/apply_jewels.mjs).
  Jewels: 'cranium',
};

/**
 * Categories no bone desecrates at all. A Precursor Tablet takes the ordinary crafting orbs and nothing
 * from the Abyss (confirmed 2026-09-21) — and the fallthrough below would otherwise hand it the armour bone,
 * which the solver then plays: measured, five of seven tablet crafts routed through a Desecration.
 */
// Jewels have their own bone (the Cranium) and pool since 2026-11-16; before that they sat here, because the
// fallthrough handed a jewel the armour bone and an empty pool (seen 2026-11-15: a Ruby plan desecrating with
// a Rib).
// Traps sat here from 2026-12-08 (pre-1.0 tags: `trap, twohand, default`, no desecrated row on poe2db) to 2026-12-17:
// the 1.0 data gives them the `weapon` tag and a desecrated pool, so a Jawbone ("a Rare Weapon or Quiver") takes them.
const NO_BONE: ReadonlySet<string> = new Set([TABLET_CATEGORY]);

/** The bone that desecrates this category, or `undefined` where none does (see `NO_BONE`). */
export function desecrationBoneFor(category: string): DesecrationBone | undefined {
  if (NO_BONE.has(category)) return undefined;
  return BONE_BY_CATEGORY[category] ?? 'rib';
}

/**
 * Whether `modId` is one of this base's otherworldly mods: drawn only by an ALTERED COLLARBONE ("Desecrates a
 * Rare Amulet, Ring or Belt with a chance for otherworldly modifiers"), at an assumed weight (`apply_altered.mjs`).
 */
export function isAlteredMod(base: ItemBase, modId: string): boolean {
  const pool = base.pools.altered;
  return pool !== undefined && (pool.prefixes.includes(modId) || pool.suffixes.includes(modId));
}

/**
 * Whether a Desecration on this base can be boss-targeted.
 *
 * The omens say "your next **Weapon or Jewellery** Desecration attempt will guarantee a random
 * Ulaman/Amanamu/Kurgal modifier" — so on ARMOUR there is no way to force a boss's pool at all. That
 * covers 342 of the app's 527 desecrated mods, every one of which the planner used to happily target
 * with an omen the game would refuse. Desecration still works there; it just draws from the whole pool
 * (`desecrationProbability`) instead of the boss's 1/N.
 *
 * Weapon-or-Jewellery is the jawbone and collarbone groups. A jewel is neither ("Jewellery" is amulets, rings
 * and belts), so the Cranium takes no boss omen.
 */
export function bossOmenAllowed(category: string): boolean {
  const bone = desecrationBoneFor(category);
  return bone === 'jawbone' || bone === 'collarbone';
}

/**
 * Whether this mod is an ESSENCE modifier — regular or perfect.
 *
 * PoE2 rule: **an item carries at most one essence modifier at a time.** A Perfect Essence cannot be
 * applied to an item that already holds a regular-essence mod, and vice versa, so the cap is on the
 * COMBINED count, not one per kind. The two kinds are otherwise unrelated: they draw from disjoint
 * pools (317 `essence` mods vs 363 `perfect_essence`, zero id overlap) and apply at opposite
 * rarities — a regular essence needs a Magic item and turns it Rare, a Perfect Essence works on a
 * Rare. It is only this one-per-item cap that they share.
 *
 * Exported as one predicate because three planners and two pickers all need the same rule, and
 * re-deriving `source === ...` at each site is how the D8 desecration mispricing survived. Every
 * caller counts with THIS, and phrases its own rejection message.
 */
export function isEssenceMod(mod: Mod): boolean {
  // Through `CRAFTED_SOURCES` (pool.ts): the cap that counts these mods
  // and the exclusion group that separates them have to agree on which sources are crafted.
  return CRAFTED_SOURCES.has(mod.source);
}

/**
 * Whether any tier of `mod` can appear on an item of this level: a tier rolls only at or under the item level.
 *
 * A boss omen's draw is count-uniform, so it never reads tier weights, and for weeks it never read the item
 * level either: an item level 60 Wand was planned a Gnawed bone with the Omen of the Sovereign landing a
 * modifier level 65 cast speed (2026-11-25), a mod the same item can never roll (and the Gnawed bone's own note
 * says it never adds one). Every planner's boss draw counts its pool through this.
 */
export function rollsAtItemLevel(mod: Mod, itemLevel: number): boolean {
  return mod.tiers.some((t) => t.ilvl <= itemLevel);
}

export function desecrationOmenForMod(mod: Mod): DesecrationBossOmen | undefined {
  for (const omen of ['blackblooded', 'liege', 'sovereign'] as const) {
    if (mod.tags.includes(DES_BOSS_TAG[omen])) return omen;
  }
  return undefined;
}

/**
 * How many modifiers one Desecration puts in front of the player to choose between.
 *
 * A bone does not apply a random mod — it OFFERS this many and you take one (you cannot decline; if
 * every offer is bad you still take one). Confirmed by the user, 2026-08-24.
 *
 * What the three can be is bone.ts's. `desecrationBossProbability` answers "what does one draw produce", a faithful
 * port of Java's `DesProbability` pinned by a differential fixture; no planner reads it.
 */
export const DESECRATION_OFFER_COUNT = 3;

/**
 * An ANCIENT bone's minimum modifier level. The item text reads "Minimum Modifier Level: 40"; a
 * Preserved bone has no such line and draws at 0. It prunes NORMAL tiers below ilvl 40 from the
 * offers — every desecrated mod in the data is ilvl 65, so the carved pool is untouched. Confirmed as a
 * bone the player actually uses, 2026-09-10.
 */
export const ANCIENT_BONE_FLOOR = 40;

/**
 * The share of the item level a Desecration's modifier must reach when it replaces a Mark of the Abyssal Lord
 * (Essence of the Abyss), in percent. The game's keyword text says only "of a higher tier". The Path of Exile 2
 * Wiki (Essence of the Abyss, read 2026-12-24, citing player tests on 0.3.1c) says it "appears to cull" modifiers
 * whose level is under 40% of the item level: an item level 80 item reveals nothing under level 32. Still an
 * ESTIMATE, disclosed wherever a plan plays it. (Until 2026-12-24 this was a flat 33, the lowest level a player
 * guide had observed, which is this rule on an item level 81 or 82.)
 */
export const ABYSS_MARK_PERCENT = 40;

/**
 * The minimum modifier level a Desecration draws at when it replaces a Mark, on an item of this level: modifier
 * levels are whole, so "not under 40%" is the next whole number up. Read as a floor like ANCIENT_BONE_FLOOR's; a
 * bone with a higher floor of its own keeps that one.
 */
export const abyssMarkFloor = (itemLevel: number): number => Math.ceil((itemLevel * ABYSS_MARK_PERCENT) / 100);

/**
 * A GNAWED bone's item-level cap. Its item text (poe2db, Gnawed Jawbone / Rib / Collarbone, read
 * 2026-11-16) reads "Maximum Item Level: 64" where a Preserved bone has no such line: it desecrates only
 * an item of level 64 or lower, with the same draw as a Preserved bone. Every desecrated mod in the data
 * is ilvl 65, so on an item it may touch the draw is the normal pool alone. There is no Gnawed Cranium.
 */
export const GNAWED_BONE_MAX_ITEM_LEVEL = 64;

/**
 * Boss-omen desecration probability, restricted to the added mod's own slot — a faithful port of
 * `DesProbability.ComputePercentageDesecrated_currency`. A boss omen forces the desecration to add a
 * uniformly-random mod from that boss's desecrated pool for that slot:
 *   P = 1 / (count of that boss's desecrated mods of the slot), 0 unless `desiredModId` carries the
 *   boss tag.
 * Java is COUNT-uniform here — it ignores mod weights (the 0.5 boss pools mix weights 1/3/1000, all
 * counted as one) — so this mirrors that exactly. When real weight-based desecration is adopted at
 * the poe2db refresh this becomes weight/Σweight; tracked for Phase 3.
 *
 * PER D8 (see docs/validation.md) this per-slot number is the **side-constrained** case: it is what a
 * Desecration yields once a Sinistral/Dextral Necromancy omen has locked the draw to one side. The
 * whole offer, three of that boss's modifiers of one side, is `desecrationOfferChance` (bone.ts). Java models only this
 * narrow path, so this function (and its differential fixture) stays exactly as ported.
 */
export function desecrationBossProbability(
  data: PatchData, item: ItemState, desiredModId: string, opts: { omen: DesecrationBossOmen },
): number {
  const mod = data.mods.get(desiredModId);
  if (!mod) return 0;
  const tag = DES_BOSS_TAG[opts.omen];
  if (!mod.tags.includes(tag) || !rollsAtItemLevel(mod, item.level)) return 0;
  const pool = mod.type === 'prefix' ? item.base.pools.desecrated.prefixes : item.base.pools.desecrated.suffixes;
  let count = 0;
  for (const id of pool) {
    const pm = data.mods.get(id);
    if (pm && pm.tags.includes(tag) && rollsAtItemLevel(pm, item.level)) count++;
  }
  return count > 0 ? 1 / count : 0;
}
