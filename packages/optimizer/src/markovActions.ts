// The from-item MDP's ACTION SPACE — every currency the policy may play, what each costs, and the
// distribution over next states it induces. Split out of markovFromItem.ts so the solver there reads
// as orchestration and this file owns "what can I do from here, and where does it land me".
//
// Actions fan out over the levers the price sheet actually lists: Exalted Orbs at base/Greater/Perfect
// strength (ilvl floor 0/35/50, which shrinks the below-tier band — a Perfect Exalt can skip the
// off-tier trap), side-constrained exalts and annuls (Omen of Sinistral/Dextral), and Chaos. A strength
// or omen with no price is NOT offered, so a missing price can't mint a free super-orb.

import { CURRENCY_FLOOR, type ItemBase, type Mod, type PatchData, type SideCounts } from '../../engine/src/types.ts';
import { magicLimits } from '../../engine/src/item.ts';
import { excluded, familiesOf, familyKey, floorFor, modTierWeight } from '../../engine/src/pool.ts';
import { createPoolMemo } from './markovPoolMemo.ts';
import {
  bossCode, checkShadow, encoderShapes, offerText, OP_ADD, OP_BLOODMARK, OP_BONE, OP_BOSS, OP_FORGEMARK, OP_ALCHEMY, OP_CHAOS, OP_CONTEMPT, OP_ESSENCE, OP_FRACTURE, OP_LIGHT, OP_MARK, OP_PAIR,
  OP_MULTI_FORGEMARK, OP_PERFECT_ESSENCE, OP_REMOVE, OP_TWO_ADDS, OP_WHITTLED_CHAOS, rarityCode, rustMovesOn, rustShadow, shadowFor, sideCode } from './rustSpace.ts';
import { FORGEMARKS, forgemarkFloor, type ForgemarkStrength } from '../../engine/src/forgemarks.ts';
import {
  bloodmarkOutcomes, forgemarkOutcomes, forgemarkSpots, multiForgemarkEndsDead, multiForgemarkOutcomes, type BloodDraw, type ForgemarkOn, type ForgemarkSpace, type OfferedBloodmark, type OfferedForgemark,
} from './markovForgemark.ts';
import { ABYSS_MARK_FAMILY } from './markovAbyss.ts';
import { createDistMemo } from './markovAddMemo.ts';
import type { DesecrationBossOmen } from '../../engine/src/probability.ts';
import { abyssMarkFloor, ALCHEMY_MOD_COUNT, ANCIENT_BONE_FLOOR, DESECRATION_OFFER_COUNT, desecrationOmenForMod, essenceRivals, isEssenceMod, rollsAtItemLevel } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices, PricedStep } from './cost.ts';
import type { Siblings } from './markovSiblings.ts';
import { LOCK_KEY, isLockable } from './markovLock.ts';
import { foldBucket, sameOutcomes } from './markovFold.ts';
import { MAX_MARK_POSITIONS, checkedMoves, marksCode, rustMoves, type RustMoves } from './rustProgram.ts';
import { boostedFor, type CatalystFill } from './markovCatalyst.ts';
import { CATALYSING_OMEN, catalystPriceKey } from '../../engine/src/quality.ts';
import { carvedCounts } from '../../engine/src/bone.ts';
import { choose, HELD_FEW, heldFewBy, heldSets, OFFER_SCENARIOS, shownBeside, type OfferAtom, type OfferScenario, WEIGHTED_POOL } from './markovOffer.ts';
import { ECHOES_OMEN, WHITTLING_OMEN, allowsStep, cheapestEssenceLevel, essenceLevelOf, plainBone, stepCost, stepIsPriced } from './cost.ts';
import type { Dist, Extra, FlagCode, FracCode, LowCode, McRarity, McState, McTarget, SideIndex, StateEncoder, StateKey } from './markovState.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, FRAC_FLAGGED_JUNK, FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, FRAC_NONE,
  fracJunkSide, fracTarget, lockedTargets, holdsUntracked, popcount, withFrac, lowAt, lowOn, bumpLow, flagLowOf, withFlagLow, blockedLowOf, withBlockedLow, tracksBlocked, addTo, anyWeightOf, bit, decodeState,
  encodeState as encodeStateRaw, withMark, withPend, flagJunkSide, flagTarget, flaggedTarget, has, hasDesecrated,
  occupiedFamilies, perSideCap, prefUsed, representative, succWeightOf, sufUsed, capBonus, craftedTargetOf, extraOn,
} from './markovState.ts';

export type ExaltStrength = 'base' | 'greater' | 'perfect';

/** The catalysts an omened Exalt spends: which kind, the quality they raise the item to, and how many (expected). */
export interface CatalystUse {
  readonly id: string;
  readonly quality: number;
  readonly uses: number;
}

/** The Perfect-Essence-shaped move Potent Liquid Contempt is played as; it targets no modifier. */
export const CONTEMPT_TARGET = 'Jewels/PotentLiquidContempt';

/** Every currency+omen the MDP can play. Exalts fan out over {side} × {strength}. */
export type McAction =
  // `double` = an Omen of Greater Exaltation: the orb adds TWO random modifiers, one after the other, each
  // drawn as a plain Exalt of that strength is (family exclusion and the side caps carry across). Offered
  // only with two slots open (the one-slot case is unmodelled, as in the step planners) and never with
  // a side omen (two omens on one orb is untraced).
  // `catalyst` = an Omen of Catalysing Exaltation on a ring or amulet raised to `quality` with `uses` (expected)
  // catalysts of that kind first: the catalyst's modifiers weigh more for this one Exalt (markovCatalyst.ts).
  | {
    readonly currency: 'exalt'; readonly strength: ExaltStrength; readonly side?: 'prefix' | 'suffix'; readonly double?: true;
    readonly catalyst?: CatalystUse;
  }
  // `light` = Omen of Light: removes the item's desecrated mod outright (P=1) instead of rolling the
  // uniform 1/N. Mutually exclusive with a side omen — Light already names its target exactly.
  | { readonly currency: 'annul'; readonly side?: 'prefix' | 'suffix'; readonly light?: true }
  // An Orb of Alchemy: a Normal or Magic item turns Rare with ALCHEMY_MOD_COUNT (4) random modifiers, a Magic
  // item's own not kept (the orb's text: "Current modifiers are not retained"), drawn one
  // after another as Exalts at base strength are (family exclusion, the Rare side caps).
  | { readonly currency: 'alchemy' }
  // A Fracturing Orb: one modifier of a Rare holding at least four is locked for good, picked at random
  // (poe2db: "Fracture a random modifier on a rare item with at least 4 modifiers"; "Cannot be used on
  // Fractured items"). Uniform over the mods is ASSUMED — poe2db says only "random" — and disclosed.
  | { readonly currency: 'fracture' }
  // A Forgemark at the Reforging Bench (markovForgemark.ts): put on in place of the modifier `on` names (a junk
  // one on that side, or the off-tier roll at that position), and reforged into a new FRACTURED modifier rolled
  // at the mark's floor (`forgemarkFloor`) as a prefix or a suffix wherever there is room.
  // `name`: the mark the player buys (Crimson Iron, Sovereign Hide…), which the step card prints and pictures.
  // `alsoOn`: more marks put on with it and reforged at once (`multiForgemarkOutcomes`), one Forgemark each.
  | { readonly currency: 'forgemark'; readonly strength: ForgemarkStrength; readonly name: string; readonly on: ForgemarkOn; readonly alsoOn?: readonly ForgemarkOn[] }
  // A Bloodvial at the Reforging Bench (markovForgemark.ts `bloodmarkOutcomes`): put on in place of a suffix (a junk
  // one, or the off-tier roll at that position), and reforged into one of its faction's Bloodforged suffixes,
  // FRACTURED, each as likely as the next (assumed). `name`: the vial the player buys (Bloodvial of Komaki…).
  | { readonly currency: 'bloodmark'; readonly faction: string; readonly name: string; readonly on: 'suffix' | number }
  // `side` = an Erasure omen: the Chaos Orb removes only a prefix (Sinistral) or a suffix (Dextral). The
  // add half is unchanged — the omen constrains what is TAKEN, not what lands.
  // `whittle` = an Omen of Whittling: the orb removes the lowest-level mod (see `whittleRemoval`), and
  // only then is it worth a Greater or Perfect Chaos Orb (`strength`, base when absent). Never with `side`.
  | {
    readonly currency: 'chaos'; readonly side?: 'prefix' | 'suffix';
    readonly whittle?: true; readonly strength?: Exclude<ExaltStrength, 'base'>;
  }
  // A Desecration. WITH a boss omen it draws from that boss's desecrated pool (count-uniform);
  // unconstrained it draws across both sides, and a Sinistral/Dextral Necromancy omen (`side`)
  // restricts it to one, shrinking the pool. WITHOUT a boss omen (`boss` absent) it draws by weight
  // from the base's combined normal ∪ desecrated pool — longer odds, but no omen to buy, and the only
  // desecration armour can perform at all (the boss omens are "Weapon or Jewellery" only).
  //
  // `ancient` is the bone's grade: an Ancient bone draws its three offers at minimum modifier level 40
  // (ANCIENT_BONE_FLOOR), a Preserved one at 0. `gnawed` is a Gnawed bone: a Preserved bone's draw at its
  // own price, on an item of level 64 or lower only (`plainBone`). `echoes` is an Omen of Abyssal Echoes: see the offer,
  // and pay the omen to throw all three back for a fresh three when that beats keeping the best of them.
  // `mark`: played on a Mark of the Abyssal Lord, which it replaces (markovAbyss.ts); the draw is at least
  // `abyssMarkFloor`. It prices as the bone it is, and is spelt only so a card can say what it does.
  // `altered`: an ALTERED COLLARBONE — a Preserved bone's draw with the base's otherworldly mods added to it
  // at their assumed weight (`apply_altered.mjs`). Offered only when a target is one of them; never with a boss.
  // `over`: played on a full item (or, with `side`, on that full side), which takes a random mod off first; the number
  // is the bone's (`McState.pend`). `pend`: that bone's second half, what it adds, already paid for.
  | {
    readonly currency: 'desecrate'; readonly boss?: DesecrationBossOmen; readonly side?: 'prefix' | 'suffix';
    readonly ancient?: true; readonly gnawed?: true; readonly echoes?: true; readonly mark?: true;
    readonly altered?: true; readonly over?: number; readonly pend?: number;
  }
  // A Perfect Essence forces one specific mod on while removing one at random. `side` is a
  // Sinistral/Dextral Crystallisation omen constraining WHICH mod the essence eats.
  // `via` names a liquid emotion that plays this move on a jewel (no omen applies to one).
  | { readonly currency: 'perfect-essence'; readonly target: string; readonly side?: 'prefix' | 'suffix'; readonly via?: string }
  // A REGULAR Essence: forces one specific mod on and converts the item Magic → Rare, removing nothing.
  // `tierIndex` picks the essence LEVEL — an essence mod's tiers ARE its levels (Lesser / Essence /
  // Greater, ascending), so the index into `mod.tiers` is both the tier the player gets and the level
  // they buy. It is the mod, not the currency, that carries the price: see `PricedStep`.
  //
  // `level` is derivable from `tierIndex` given the mod, and is carried anyway because `pricedStepOf`
  // is a pure translation with no `PatchData` to look it up in. Resolved once where the mod IS in
  // scope, by the linear planner's own `essenceLevelOf`.
  | {
    readonly currency: 'essence'; readonly target: string; readonly tierIndex: number;
    readonly level: string;
  }
  // The add-chain, for a craft that starts below Rare. Transmute takes a white base to Magic, Augment
  // fills the Magic item's second slot, Regal converts to Rare — each adding one random mod as it goes,
  // and each with the same Greater/Perfect strengths an Exalt has (all six variants are priced).
  | { readonly currency: 'transmute' | 'augment' | 'regal'; readonly strength: ExaltStrength }
  // Scrap what you have and buy another base. NOT a currency — it carries its own cost because the
  // price is a property of the craft (which base), not of the currency sheet. Offered only when the
  // caller says starting over is actually possible; a specific Rare in your stash cannot be rebought.
  | { readonly currency: 'restart'; readonly cost: number }
  // Hinekora's Lock, then `orb` (markovLock.ts): the player sees what the orb would do, uses it only when the
  // result pays, and otherwise plays `else` from the same item. The solve stores the move without `else`; the
  // plan it publishes names the fallback it settled on.
  | {
    readonly currency: 'lock';
    readonly orb: Extract<McAction, { readonly currency: 'exalt' | 'chaos' | 'annul' | 'fracture' | 'perfect-essence' }>;
    readonly else?: McAction;
  };

type DesecrateAction = Extract<McAction, { readonly currency: 'desecrate' }>;

/** An action bound to a state: what it is, what it costs, and where it lands. */
/** A bone's candidate mod (`OfferAtom`, markovOffer.ts), its share in each outcome by outcome key. */
export interface OfferAtomByKey extends Omit<OfferAtom, 'outs'> {
  readonly outs: readonly (readonly [StateKey, number])[];
}

/** A weighted offer's candidate mods, and which of them each scenario of held junk takes out (`exactKeep`). */
export interface OfferMods {
  readonly atoms: readonly OfferAtomByKey[];
  readonly scenarios: readonly OfferScenario[];
}

export interface ActionDef {
  readonly action: McAction;
  readonly cost: number;
  /**
   * Outcome distribution of ONE draw.
   *
   * For an ordinary action that is the outcome distribution, full stop. When `offer` is set it is
   * still the per-draw distribution — the action shows `offer` draws and the player keeps the best,
   * so the solver combines these entries rather than sampling one. See `offer`.
   */
  readonly dist: Dist;
  /**
   * How many independent draws from `dist` the player is shown, of which they keep ONE (they cannot
   * decline). Absent means the ordinary single-outcome action.
   *
   * Only a Desecration has this, and it cannot be folded into `dist` ahead of time: which draw a
   * player keeps is whichever leads to the cheapest state from here, so the value of the action is
   * `E[min over the offer]`, which depends on V and has to be evaluated inside value iteration. See
   * the tail-sum identity in markovFromItem's `valueOf`.
   */
  readonly offer?: number;
  /**
   * The player may throw the whole offer back ONCE for a fresh one — an Omen of Abyssal Echoes — paying
   * `cost` only if they do. Absent means no reroll. Only meaningful with `offer`; see `keepWeights`.
   */
  readonly reroll?: { readonly cost: number };
  /**
   * Hinekora's Lock's price, on a Lock move (`action.currency === 'lock'`): `cost` is then the orb's, spent
   * only when the plan uses it, and `dist` the orb's own outcomes (markovLock.ts).
   */
  readonly lock?: number;
  /**
   * The offer's draws are DISTINCT mods, each of `pool` equally likely candidates — a boss omen's
   * count-uniform draw. The game never shows one mod twice in an offer (confirmed by a player,
   * 2026-11-17), and a boss pool holds only one to eight mods a side, so three independent draws
   * understate it badly: a two-mod pool shows the wanted mod 87.5% of the time drawn independently
   * and always drawn distinct. `WEIGHTED_POOL` for a bone dealt by the rule of bone.ts, whose offers are
   * distinct too, worked out mod by mod from `atoms`. Absent means
   * independent draws (see `offerTail`, markovOffer.ts).
   */
  readonly pool?: number;
  /**
   * A weighted offer's candidate mods (`desecrateAnyOutcomes`; `OfferAtom`, markovOffer.ts): each mod's
   * weight and its share in each outcome, keyed like `dist`, from which `exactKeep` works out the offer.
   */
  readonly atoms?: OfferMods;
}

/**
 * The pricing view of an McAction — a rename, not a second price table.
 *
 * The MDP and the linear planner describe the same orb in different words (`strength` vs `tier`,
 * `side` vs `constrainTo`/`omen`), and an McAction names no mods, so it can never BE a PlanStep. But
 * both cost exactly the same thing, so translating here and deferring to `stepCost` leaves one table
 * to keep correct. Keeping two is how the D8 desecration mispricing survived: the linear planner
 * charged for a boss omen the MDP did not.
 */
function pricedStepOf(action: McAction): PricedStep {
  // The orb half of a Lock move; the Lock itself is priced beside it (`actionCostOf`).
  if (action.currency === 'lock') return pricedStepOf(action.orb);
  // On exalt and desecrate a side constraint is a Sinistral/Dextral omen on `constrainTo`; on annul
  // and perfect-essence the same idea is spelled `omen`. That split is PlanStep's, and it is load-
  // bearing for probability, so it is mirrored rather than "tidied" here.
  const asOmen = (side?: 'prefix' | 'suffix'): 'sinistral' | 'dextral' | undefined =>
    side === 'prefix' ? 'sinistral' : side === 'suffix' ? 'dextral' : undefined;
  switch (action.currency) {
    case 'alchemy':
      return { currency: 'alchemy' };
    case 'fracture':
      return { currency: 'fracturing' };
    case 'forgemark':
      return { currency: 'forgemark', tier: action.strength, ...(action.alsoOn ? { count: 1 + action.alsoOn.length } : {}) };
    case 'bloodmark':
      return { currency: 'bloodmark', faction: action.faction };
    case 'exalt':
      // An omened orb is priced as the step planners price it: the orb at its strength plus the omen.
    {
      const catalyst = action.catalyst ? { catalyst: { id: action.catalyst.id, uses: action.catalyst.uses } } : {};
      if (action.double) return { currency: 'greater-exalt', tier: action.strength, ...catalyst };
      return { currency: 'exalt', tier: action.strength, ...(action.side ? { constrainTo: action.side } : {}), ...catalyst };
    }
    case 'annul': {
      // Light names its target outright, so it is never combined with a side omen (see McAction).
      const omen = action.light ? 'light' : asOmen(action.side);
      return { currency: 'annul', ...(omen ? { omen } : {}) };
    }
    case 'desecrate':
      // No boss omen → no boss surcharge; `stepOmenIds` already prices `boss` being absent as zero
      // omens, so the step costs the bone alone (which `pricesForBase` has already resolved).
      return {
        currency: 'desecrate',
        ...(action.boss ? { boss: action.boss } : {}),
        ...(action.side ? { constrainTo: action.side } : {}),
        ...(action.ancient ? { ancient: true } : {}),
        ...(action.gnawed ? { gnawed: true } : {}),
        ...(action.altered ? { altered: true } : {}),
        ...(action.echoes ? { echoes: true } : {}),
      };
    case 'perfect-essence': {
      const omen = asOmen(action.side);
      // `target` is the mod the essence forces, which is what prices it — see PricedStep.
      return { currency: 'perfect-essence', add: action.target, ...(omen ? { omen } : {}) };
    }
    case 'essence':
      // Both halves of the price come from the mod: `add` selects `essence:<level>:<modId>`, and
      // `essenceLevel` is the fallback for a sheet with no per-essence entry.
      // No `essenceTier` here: that is a PlanStep field the PROBABILITY side reads. Pricing needs
      // only which mod and which level, and `PricedStep` carries exactly that.
      return { currency: 'essence', add: action.target, essenceLevel: action.level };
    case 'transmute':
    case 'augment':
    case 'regal':
      // `tier` is what `currencyKey` turns into `regal_greater` and friends — the same mapping the
      // linear planner's add steps use, so the two cannot drift.
      return { currency: action.currency, tier: action.strength };
    default: {
      if (action.currency === 'chaos' && action.whittle) {
        return { currency: 'chaos', omen: 'whittling', ...(action.strength ? { tier: action.strength } : {}) };
      }
      const omen = action.currency === 'chaos' ? asOmen(action.side) : undefined;
      return { currency: 'chaos', ...(omen ? { omen } : {}) };
    }
  }
}

/**
 * Cost of a single McAction from a price sheet — the same table the linear planner's steps use.
 *
 * `restart` is the one action that is not a currency purchase: it is the price of another base, which
 * belongs to the craft rather than to the sheet, so it travels on the action itself.
 */
export function actionCostOf(prices: Prices, action: McAction): number {
  // The second half of a bone on a full item: paid for with the first (`over`).
  if (action.currency === 'desecrate' && action.pend !== undefined) return 0;
  if (action.currency === 'restart') return action.cost;
  // A Lock and the orb, as when the orb is used; the plan's own bill reads which it was (markovLock.ts).
  if (action.currency === 'lock') return (prices.currency[LOCK_KEY] ?? 0) + actionCostOf(prices, action.orb);
  return stepCost(prices, pricedStepOf(action));
}

/** Whether the player can play this action — the same permission the linear planner's steps get. */
export function allowsAction(policy: CurrencyPolicy | undefined, action: McAction): boolean {
  // Nobody can "not own" the ability to start over, so there is nothing for a policy to exclude.
  if (action.currency === 'restart') return true;
  if (action.currency === 'lock') return !(policy?.excluded.has(LOCK_KEY) ?? false) && allowsAction(policy, action.orb);
  return allowsStep(policy, pricedStepOf(action));
}

/**
 * Every ilvl floor a craft can draw at: every orb strength of every currency (CURRENCY_FLOOR — the
 * ladders differ, a Perfect Transmute sits at 70), an Ancient bone's 40, and 0 for the draws that have
 * none (a Preserved bone, a Chaos), and a bone on a Mark of the Abyssal Lord's, which follows the item level
 * (`abyssMarkFloor`). Exported because the interchangeability test in markovSymmetry.ts has to compare weights at each of them — miss one and two positions could pass as swappable while
 * behaving differently under a Perfect Exalt.
 */
export const reachableFloors = (itemLevel: number): readonly number[] => [...new Set([
  0, ANCIENT_BONE_FLOOR, abyssMarkFloor(itemLevel), ...Object.values(CURRENCY_FLOOR).flatMap((ladder) => Object.values(ladder)),
  // A Forgemark's result floor (Sanguine/Sovereign marks, markovForgemark.ts).
  ...FORGEMARKS.map((m) => m.minModLevel),
])];
/** Map each exalt strength to its price key in the Prices record. */
const strengthPriceKey = (s: ExaltStrength): string => s === 'base' ? 'exalt' : s === 'greater' ? 'exalt_greater' : 'exalt_perfect';
/** The price key for any add currency at a strength — `regal_greater`, `transmute_perfect`, … */
const addPriceKey = (c: 'transmute' | 'augment' | 'regal' | 'exalt', s: ExaltStrength): string =>
  s === 'base' ? c : `${c}_${s}`;

// What a junk mod's family is taken out of (`junkFamilyWeight`), and how the junk came: numbers, as the Rust asks for them (space.rs).
/** A bone's draw: the normal pool and the desecrated one. */
const BONE_POOL = 1;
/** An Altered Collarbone's: the base's otherworldly mods too. */
const ALTERED_POOL = 2;
/** The other side can land as well, so the odds are over both sides' pools. */
const OTHER_OPEN = 4;
/** A bone placed one of the junk mods held on this side. */
const BONE_JUNK = 8;

/** Everything the distribution builders close over — resolved once per solve. */
export interface ActionSpaceParams {
  readonly data: PatchData;
  readonly prices: Prices;
  /** Item level — caps which tiers can roll. */
  readonly level: number;
  /** The base's pools: `normal` feeds exalts/chaos, `desecrated` feeds Desecrations. */
  readonly pools: ItemBase['pools'];
  readonly list: readonly McTarget[];
  readonly side: SideIndex;
  /**
   * The base's Rare per-side limits (`limitsOf`) — a socketed Serle's Triumph allows a fourth suffix.
   * Absent means the game's three a side. `magic`: what it holds while Magic (`magicLimits`).
   */
  readonly limits?: SideCounts & { readonly magic?: SideCounts };
  /**
   * Set when the targets name more crafted candidates than the item may hold (`limits.crafted`), which a
   * slot of alternatives allows ("Fire Resistance, rolled or from its essence"): then no essence or
   * Perfect Essence lands a crafted target while the item already holds this many crafted modifiers.
   * Absent, every crafted target fits at once and nothing is gated (markovFromItem refuses the rest).
   */
  readonly craftedCap?: number;
  /** Whether desecration is in play at all — see `desecratable` in markovFromItem. */
  readonly desecratable: boolean;
  /** The base's Mark of the Abyssal Lord, when Essence of the Abyss may be played (`abyssMarkOf`). */
  readonly abyssMark?: string;
  /** The position of the Mark the starting item bears (`heldMarkOf`): a bone played while it is on replaces it. */
  readonly heldMark?: number;
  /** Currencies the player doesn't have; actions needing one are never offered. */
  readonly policy?: CurrencyPolicy;
  /** False on armour: boss omens are "Weapon or Jewellery" only, and every desecrate action here
   *  carries one. See `bossOmenAllowed`. */
  readonly bossTargetable: boolean;
  /** A jewel's liquid emotions (`ItemBase.emotions`): modifier id → emotion name. */
  /** A jewel Potent Liquid Contempt can reshape (2 + 2 → 1 + 3 or 3 + 1): the emotion's name (`ItemBase.contempt`). */
  readonly contempt?: string;
  readonly emotions?: Readonly<Record<string, string>>;
  /**
   * Liquid emotions that add ONE OF TWO mods, a prefix or a suffix, 50/50 between the sides with room
   * (Potent Liquid Ferocity; `ItemBase.pairedEmotions`), with the two mods they add.
   */
  readonly pairs?: readonly { readonly emotion: string; readonly prefix: string; readonly suffix: string }[];
  /**
   * How a successor state is spelt. Defaults to `encodeState`; `markovFromItem` supplies a
   * canonicalising encoder when the target has interchangeable alternatives, which collapses the
   * permuted spellings of one situation onto a single state. See markovSymmetry.ts.
   */
  readonly encode?: StateEncoder;
  /**
   * Whether the craft can be abandoned and begun again, and at what price.
   *
   * Absent for a held item: a specific Rare in your stash cannot be rebought, which is the whole
   * premise of the push-forward model. Present for a from-white craft, where it is not a refinement
   * but a requirement — a white base costs almost nothing, so without this action the policy is forced
   * to dig a bad Transmute out with a 158.7ex Annulment instead of throwing away 0.18ex and rerolling,
   * and every from-white number would come out far too high.
   */
  readonly restart?: { readonly cost: number; readonly dist: Dist };
  /**
   * Each position's same-side family siblings, and which position each one blocks (markovSiblings.ts).
   * A roll of one lands that position as `blocked` — exactly what its own off-tier roll does. Absent
   * means none, which is every craft whose targets share a family with nothing the base can roll.
   */
  readonly siblings?: Pick<Siblings, 'sameSide' | 'blocks'>;
  /**
   * Take each junk mod's family out of the next roll's pool, as the game does — on average (TODO 23).
   * The lattice counts junk, never which junk, so without this every roll with junk on the item is
   * priced a little worse than it is. See `junkFamilyWeight`.
   */
  readonly junkFamilies?: boolean;
  /**
   * A catalysing Exalt's space draws from weights its catalyst raised (`boostedFor`): the mods at their own weights, which the
   * junk already on the item landed by. See `junkFamilyWeight`.
   */
  readonly junkRolledAs?: ReadonlyMap<string, Mod>;
  /**
   * Offer the Fracturing Orb, and read the `frac` axis in every state. Only a craft whose start holds
   * nothing fractured, and whose lattice carries the fractured states (`fracturedVariants`), sets it.
   */
  readonly fracture?: boolean;
  /**
   * Offer a Forgemark of each of these strengths (markovForgemark.ts). It locks a mod as the Fracturing Orb
   * does, so only a lattice carrying the `frac` axis sets it; the caller passes only strengths this base takes
   * and the sheet prices (an unpriced one is never offered anyway: `push` reads `stepIsPriced`).
   */
  readonly forgemarks?: readonly OfferedForgemark[];
  /**
   * Also offer several Forgemarks reforged at once (`multiForgemarkOutcomes`). Off in every plan since 2026-12-16
   * (the maintainer's call: one mark per reforge; marking a fresh base's every mod at once made start-over steps
   * several times slower for a fraction of a percent). Kept, inactive, for tests and should it return.
   */
  readonly severalForgemarks?: boolean;
  /**
   * Offer these Bloodvials (markovForgemark.ts `bloodmarkOutcomes`), each with the Bloodforged suffixes it can draw
   * here (`pool`, mod ids). Like a Forgemark it locks what it makes, so only a lattice carrying `frac` sets it.
   */
  readonly bloodmarks?: readonly OfferedBloodmark[];
  /**
   * With `fracture` and `whittle`: the Omen of Whittling only on a fractured item whose every mod's level is
   * known. Before the fracture no level is read (`lo` stays 0) and no Whittled Chaos is played; the mods on
   * the item when it is fractured are of unknown level, and the item says so (`McState.unknown`) until none
   * of them can be left (`holdsUntracked`). For a craft too big to weigh both moves with every level tracked:
   * the unlocked part with Whittling's levels is what grows (markovSplit.ts).
   */
  readonly whittleAfterFracture?: boolean;
  /** `false`: work out every in-between add afresh instead of through `addMemo` (markovAddMemo.ts); the tests compare the two. */
  readonly addMemo?: false;
  /**
   * Offer the Omen of Whittling on a Chaos Orb of every strength, and carry the `lo` axis (markovWhittle.ts):
   * `lines` are the distinct levels the targets accept, ascending (`below` the lowest of them), `levels[i]`
   * position i's (Infinity: never a target the omen could cost, an obstacle or a fractured one).
   */
  readonly whittle?: {
    readonly below: number;
    /** Whether `lo` carries each blocked position's bucket (default: wherever it can, `tracksBlocked`). */
    readonly blocked?: boolean;
    /** The level lines, ascending; absent means the one line `below`. */
    readonly lines?: readonly number[];
    readonly levels: readonly number[];
    /**
     * What finishing from this state costs WITHOUT the omen (the gate's first solve, read at the state's
     * twin), when known. A Whittled Chaos costing at least that is never better than the plan already in
     * hand, so it is not offered there: the optimum is unchanged, and the lattice builds fewer moves.
     */
    readonly worth?: (s: McState) => number | undefined;
  };
  /**
   * Offer Hinekora's Lock before each move it can go before (`isLockable`, markovLock.ts), on a Rare item, at
   * `price`. `worth`: the item's value without it (the gate's first solve); where that is at most the price no
   * Lock can pay, so none is offered there.
   */
  readonly lock?: {
    readonly price: number;
    readonly worth?: (s: McState) => number | undefined;
  };
  /**
   * The catalysing Exalts to offer on a Rare ring or amulet (markovCatalyst.ts, `catalystFills`): each is
   * every Exalt this space plays, drawn with the catalyst's modifiers weighed `mult` times more.
   */
  readonly catalysts?: readonly CatalystFill[];
}

/**
 * Build the action space for one solve. Returns `actionsOf`, which yields every action available in a
 * given state together with its cost and outcome distribution — the only thing the solver needs.
 */
/** One strength of a Whittled Chaos Orb at a state, in its luckiest case (`whittleLuckiest`). */
export interface WhittleLuck {
  /** The omen and the orb. */
  readonly cost: number;
  /** Per mod the orb could take: where taking it and the add after leave the item. */
  readonly outs: readonly Dist[];
}

export function createActionSpace(params: ActionSpaceParams): {
  actionsOf: (s: McState, twin?: readonly ActionDef[], want?: (a: McAction) => boolean) => ActionDef[];
  /** Its Rust twin and program, while moves are checked against the Rust (`rustShadow`). */
  rust?: RustMoves;
  /** A Whittled Chaos's luckiest case at a state, where the omen is a move here (`whittleLuckiest`). */
  whittleLuckiest?: (s: McState) => readonly WhittleLuck[];
} {
  const {
    data, prices, level, pools, list, side, desecratable, policy, bossTargetable, restart,
    limits = { prefixes: perSideCap('rare'), suffixes: perSideCap('rare') },
  } = params;
  const n = list.length;
  const poolMemo = createPoolMemo(data, level, list);
  // The add on an in-between item, shared by every Chaos, two-add Exalt and Alchemy that lands there (markovAddMemo.ts).
  const addMemo = createDistMemo(params.addMemo === false ? 0 : undefined);
  // THE choke point. Every successor in this file is named through `encodeState`, so canonicalising
  // here reaches all of them at once — no call site below knows, or needs to, that two arrangements of
  // an interchangeable pair are one state. `addTo` already sums duplicates, so the collapse is free.
  const encodeBase: StateEncoder = params.encode ?? encodeStateRaw;
  // The Fracturing Orb's lock is the one thing no other move changes (nothing removes a fractured mod,
  // and nothing adds a second), so every successor keeps the state's own: `actionsOf` sets it, and the
  // fracture move alone names its successors' codes itself.
  let curFrac: FracCode = FRAC_NONE;
  /** The state's `unknown`, carried like `curFrac`: cleared on the first successor with nothing it could be. */
  let curUnknown = false;
  const afterFracture = params.whittleAfterFracture === true && params.whittle !== undefined;
  // The bone's junk mod's level bucket (`flagLowOf`) lives only while that mod is on the item and free to
  // come off. Dropping it here, where every successor is named, means a move that removes the flagged mod
  // (or a Fracturing Orb that locks it) cannot leave a stale bucket behind.
  const flagK = params.whittle ? (params.whittle.lines ?? [params.whittle.below]).length : 0;
  // So does each blocked position's (`blockedLowOf`): it goes when the position is freed, or locked.
  const blockedK = params.whittle?.blocked !== false && tracksBlocked(flagK, n) ? flagK : 0;
  const encodeState: StateEncoder = (present, blocked, jp, js, flagged, rarity, extra, lo) => {
    const junkFlag = (flagged === FLAG_JUNK_PREFIX || flagged === FLAG_JUNK_SUFFIX) && curFrac !== FRAC_FLAGGED_JUNK;
    // Whittling only after the fracture: no level is read before it, nor while a mod of unknown level is on.
    const unknown = curUnknown && holdsUntracked({ jp, js, blocked, flagged: flagged ?? FLAG_NONE, frac: curFrac });
    let l = afterFracture && (curFrac === FRAC_NONE || unknown) ? 0 : junkFlag ? lo : withFlagLow(lo, flagK, -1);
    if (blockedK > 0 && l) {
      const locked = lockedTargets(curFrac);
      for (let i = 0; i < n; i++) if (!has(blocked, i) || has(locked, i)) l = withBlockedLow(l, blockedK, i, -1);
    }
    return withFrac(encodeBase(present, blocked, jp, js, flagged, rarity, extra, l), curFrac, unknown);
  };

  // Per-position weights: success = a roll that fills it; any = one that occupies its family at all.
  // Both sum over the position's members — see `succWeightOf` in markovState.ts for why, and for why
  // the interchangeability test has to ask through the same function.
  const succWeight = (t: McTarget, floor: number): number => succWeightOf(t, floor, level);
  const anyWeight = (t: McTarget, floor: number): number => anyWeightOf(t, floor, level);
  // Only mods in the NORMAL pool can be exalted/chaosed on. A desecrated target carries its own tier
  // weight, but it is absent from poolTotalWeight's denominator — counting it in the numerator would
  // let an Exalt conjure a desecrated mod and break the distribution's sum.
  const rollable = (t: McTarget): boolean => representative(t).source === 'normal';
  /** Whether a draw reaches sibling `m`: a normal one always, a carved one on a bone, an otherworldly one on an Altered Collarbone only. */
  const drawsSibling = (m: Mod, withDesecrated: boolean, withAltered: boolean): boolean =>
    (m.bone === 'altered' ? withAltered : withDesecrated || m.source === 'normal');
  const sameSide = params.siblings?.sameSide ?? [];
  const blocks = params.siblings?.blocks ?? new Map<string, number>();
  /**
   * Weight at `floor` of the mods that would land position `i` as BLOCKED without being it — its
   * same-side family siblings (markovSiblings.ts). Normal-pool ones for an Exalt-like roll; a Desecration
   * draws from both pools, so `withDesecrated` adds the carved ones. Zero for every position with none.
   */
  const siblingWeight = (i: number, floor: number, withDesecrated: boolean, withAltered = false): number => {
    let w = 0;
    for (const m of sameSide[i] ?? []) if (drawsSibling(m, withDesecrated, withAltered)) w += modTierWeight(m, floor, level);
    return w;
  };

  // Strengths/omens available on the price sheet (base always; the rest only if listed) AND not
  // excluded by the player. Pruning here rather than only in `push` keeps the solver from building
  // outcome distributions for actions that can never be offered — with omens excluded that is most of
  // the branching factor.
  const notExcluded = (key: string): boolean => !policy?.excluded.has(key);
  const strengths: ExaltStrength[] = (['base', 'greater', 'perfect'] as const)
    .filter((s) => s === 'base' || prices.currency[strengthPriceKey(s)] !== undefined)
    .filter((s) => notExcluded(strengthPriceKey(s)));
  const omenOk = (id: string): boolean => prices.omens[id] !== undefined && notExcluded(id);
  // The catalysing Exalts: the same space over data whose catalyst modifiers weigh more, asked for its Exalts
  // only. Only a fill whose catalyst and omen are priced and allowed (`push` checks the price again).
  const catalysing = omenOk(CATALYSING_OMEN) ? (params.catalysts ?? [])
    .filter((f) => prices.currency[catalystPriceKey(f.id)] !== undefined && notExcluded(catalystPriceKey(f.id)))
    .map((f) => {
      const b = boostedFor(data, list, params.siblings?.sameSide ?? [], f.id, f.mult);
      const { catalysts: _c, lock: _l, restart: _r, ...plain } = params;
      const inner = createActionSpace({
        ...plain, data: b.data, list: b.list, junkRolledAs: data.mods,
        ...(params.siblings ? { siblings: { ...params.siblings, sameSide: b.sameSide } } : {}),
      });
      return { use: { id: f.id, quality: f.quality, uses: f.uses } satisfies CatalystUse, inner };
    }) : [];
  const sinistralExaltOk = omenOk('OmenofSinistralExaltation');
  const dextralExaltOk = omenOk('OmenofDextralExaltation');
  const lightOk = omenOk('OmenofLight');
  const greaterExaltOk = omenOk('OmenofGreaterExaltation');
  const whittlingOk = omenOk(WHITTLING_OMEN);
  // A Chaos Orb adds as an Exalted Orb does (`chaosProbability`), so its strengths read the Exalt floors. One whose floor is
  // over the item's level can't be used at all (`floorFor`); every other orb there draws nothing and drops out by itself, but
  // a Chaos Orb would still be read as taking a modifier off.
  const chaosStrengths: ExaltStrength[] = (['base', 'greater', 'perfect'] as const)
    .filter((st) => CURRENCY_FLOOR.exalt[st] <= level)
    .filter((st) => st === 'base' || prices.currency[`chaos_${st}`] !== undefined)
    .filter((st) => notExcluded(st === 'base' ? 'chaos' : `chaos_${st}`));
  const necromancyOk = (sd: 'prefix' | 'suffix'): boolean =>
    omenOk(sd === 'prefix' ? 'OmenofSinistralNecromancy' : 'OmenofDextralNecromancy');
  // The omen is spent only on a reroll, so its price travels as the reroll's cost — never in an action's
  // up-front `cost` (see ECHOES_OMEN in cost.ts).
  const echoesPrice = prices.omens[ECHOES_OMEN];
  const echoesOk = echoesPrice !== undefined && notExcluded(ECHOES_OMEN);
  // The grades of bone this solve can spend: a Preserved one wherever desecration is in play, an Ancient
  // one only where the sheet prices it — an absent price must never read as a free bone. Exclusion is
  // enforced by `push` like everything else.
  // The plain grade is a Gnawed bone where one is legal (item level 64 or lower, so `pricesForBase`
  // priced it) and no dearer: the same draw as a Preserved bone, so only the cheaper is offered.
  const plain = plainBone(prices, policy);
  // An Altered Collarbone only where a position is one of its otherworldly mods: elsewhere it is a Preserved
  // bone's draw diluted by mods nobody wants, at a dearer price, so it could never be the better move.
  const alteredWanted = list.some((t) => t.mods.some((m) => m.mod.bone === 'altered'));
  const bonesOffered: readonly Pick<DesecrateAction, 'ancient' | 'gnawed' | 'altered'>[] = [
    plain,
    ...(prices.currency.desecrate_ancient !== undefined && notExcluded('desecrate_ancient')
      ? [{ ancient: true } as const] : []),
    ...(alteredWanted && pools.altered && prices.currency.desecrate_altered !== undefined && notExcluded('desecrate_altered')
      ? [{ altered: true } as const] : []),
  ];

  // Slot room depends on the RARITY, not on the Rare cap: a Magic item holds one per side unless its base says otherwise. The `into`
  // override is for a Regal, which converts to Rare as it adds and so places against the Rare cap.
  // A jewel's "+1 allowed" mod raises the other side's cap while it is on (`capBonus`).
  const onMagic = magicLimits(limits);
  const prefixOpenIn = (s: McState, into: McRarity = s.rarity): boolean =>
    prefUsed(s, side) < perSideCap(into, limits.prefixes, onMagic.prefixes) + capBonus(s).prefix;
  const suffixOpenIn = (s: McState, into: McRarity = s.rarity): boolean =>
    sufUsed(s, side) < perSideCap(into, limits.suffixes, onMagic.suffixes) + capBonus(s).suffix;

  /** The add-distribution from a state at ilvl `floor`, optionally constrained to one side (side omen).
   *  A weighted add lands a target at tier (→ present), the target below tier (→ blocked), or foreign
   *  junk (→ jp/js). Empty if no slot is open or nothing is addable; probabilities sum to 1. */
  /**
   * The weight a side's `held` junk mods take out of a roll's pool: a MEAN-FIELD stand-in for the families the lattice does not
   * record (TODO 23). Every set of families they can be (`heldSets`: drawn one after another by weight, without repeats) takes its
   * own weight out, and the roll lands a wanted mod w / (pool − taken) of the time, so what is averaged is 1 / (pool − taken), over
   * the pool of every side that is open. Until 2026-12-30 the weight itself was averaged, which reads every wanted mod a little
   * too rare, most on a pool of few families.
   *
   * Which floor rolled the junk is not recorded: read as rolled at 0 or at this roll's own floor, whichever takes less. Junk of a
   * low item level's Alchemy often has no tier a Greater Exalt can draw, so this roll's own floor alone priced those cheap (until
   * 2026-11-25). The least over EVERY reachable floor, until 2026-12-30, was often a floor nothing had been rolled at: at a Perfect
   * Transmute's 70 two families are left on boots, and two junk prefixes took 4,000 of a Greater Exalt's 21,000 where 7,300 is played.
   *
   * `how`: the draw's pool (`BONE_POOL` adds the desecrated mods, `ALTERED_POOL` the otherworldly ones, of which a held junk mod
   * takes out every one sharing a family with it), `OTHER_OPEN` when the other side can land too, and `BONE_JUNK` when a bone
   * placed one of the held mods, often a desecrated one that takes nothing out of an orb's pool.
   *
   * A catalysing Exalt (`junkRolledAs`) draws at weights its catalyst raised, but the junk on the item landed at the plain ones,
   * or at an earlier catalysing Exalt's. Which is not recorded: halfway between the two. Read as all rolled at the raised ones
   * until 2026-12-30, the catalyst's own modifiers were taken for the junk most of the time and the wanted mod came too often:
   * an amulet's two tier 1 Energy Shield modifiers read 3,189 ex against 3,263 played. Halfway, four such crafts sit within
   * 1.5% of 60,000 plays each; all at the plain weights, up to 3.3% dear.
   */
  const positionFamilies = occupiedFamilies((1 << n) - 1, 0, list);
  /** A side's junk families, by `familyKey`: in the normal pool alone, or in every pool a bone draws from. */
  const junkKeys = (sd: 'prefix' | 'suffix', kind: number): Map<string, Mod[]> => {
    const of = sd === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
    const by = new Map<string, Mod[]>();
    for (const id of [...pools.normal[of], ...(kind >= BONE_POOL ? pools.desecrated[of] : []), ...(kind === ALTERED_POOL ? pools.altered?.[of] ?? [] : [])]) {
      const mod = data.mods.get(id);
      if (!mod || familiesOf(mod).some((f) => positionFamilies.has(f))) continue;
      const k = familyKey(mod);
      const at = by.get(k);
      if (at) at.push(mod); else by.set(k, [mod]);
    }
    return by;
  };
  const weightOf = (mods: readonly Mod[], floor: number, by: ReadonlyMap<string, Mod>): number =>
    mods.reduce((x, m) => x + modTierWeight(by.get(m.id)!, floor, level), 0);
  /** Every set the held junk can be, drawn at floor `g` by the weights of `by`: its chance and what it takes out at `floor`. */
  const takenMemo = new Map<string, { p: number[]; out: number[] } | null>();
  const takenSets = (sd: 'prefix' | 'suffix', floor: number, held: number, kind: number, boned: boolean, by: ReadonlyMap<string, Mod>, g: number): { p: number[]; out: number[] } | null => {
    const key = `${sd}:${floor}:${held}:${kind}:${boned ? 1 : 0}:${by === data.mods ? 0 : 1}:${g}`;
    const hit = takenMemo.get(key);
    if (hit !== undefined) return hit;
    const drawn = [...junkKeys(sd, kind)].map(([k, mods]) => ({ fams: new Set([k, ...familiesOf(mods[0]!)]), w: weightOf(mods, floor, data.mods) }));
    const shut = (fams: ReadonlySet<string>[]): number =>
      drawn.reduce((x, d) => (fams.some((f) => [...d.fams].some((y) => f.has(y))) ? x + d.w : x), 0);
    const pool = (from: Map<string, Mod[]>, at: number, w: ReadonlyMap<string, Mod>): { fams: Set<string>; w: number }[] =>
      [...from].map(([k, mods]) => ({ fams: new Set([k, ...familiesOf(mods[0]!)]), w: weightOf(mods, at, w) })).filter((x) => x.w > 0);
    const rolled = pool(junkKeys(sd, 0), g, by);
    const byBone = boned ? pool(junkKeys(sd, BONE_POOL), 0, data.mods) : [];
    const n1 = held - (boned ? 1 : 0);
    let made: { p: number[]; out: number[] } | null = null;
    // Fewer families than junk mods at this floor: the item's junk can't all have been rolled at it.
    if (rolled.length >= n1) {
      made = { p: [], out: [] };
      for (const set of n1 > 0 ? heldSets(rolled.map((x) => x.w), n1) : [{ p: 1, drop: [] }]) {
        const fams = set.drop.map((j) => rolled[j]!.fams);
        if (!boned) { made.p.push(set.p); made.out.push(shut(fams)); continue; }
        const free = byBone.filter((x) => !fams.some((f) => [...x.fams].some((y) => f.has(y))));
        const all = free.reduce((x, y) => x + y.w, 0);
        for (const x of free) { made.p.push(set.p * x.w / all); made.out.push(shut([...fams, x.fams])); }
      }
    }
    takenMemo.set(key, made);
    return made;
  };
  const sidePool = (sd: 'prefix' | 'suffix', floor: number, kind: number, mask: number): number => {
    const of = sd === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
    return poolMemo.poolWeight(pools.normal[of], floor, mask, 0) + (kind >= BONE_POOL ? poolMemo.poolWeight(pools.desecrated[of], floor, mask, 0) : 0)
      + (kind === ALTERED_POOL && pools.altered ? poolMemo.poolWeight(pools.altered[of], floor, mask, 0) : 0);
  };
  const junkMean = new Map<string, number>();
  const junkFamilyWeight = (sd: 'prefix' | 'suffix', floor: number, held: number, mask: number, how: number): number => {
    const kind = how & 3;
    const boned = (how & BONE_JUNK) !== 0;
    const pool = sidePool(sd, floor, kind, mask) + ((how & OTHER_OPEN) !== 0 ? sidePool(sd === 'prefix' ? 'suffix' : 'prefix', floor, kind, mask) : 0);
    const key = `${sd}:${floor}:${held}:${kind}:${boned ? 1 : 0}:${pool}`;
    const cached = junkMean.get(key);
    if (cached !== undefined) return cached;
    const least = (params.junkRolledAs ? [data.mods, params.junkRolledAs] : [data.mods]).map((by) => [...new Set([0, floor])].reduce((min, g) => {
      const sets = takenSets(sd, floor, held, kind, boned, by, g);
      if (!sets) return min;
      let mean = 0;
      let inverse = 0;
      sets.p.forEach((p, i) => { mean += p * sets.out[i]!; inverse += pool > sets.out[i]! ? p / (pool - sets.out[i]!) : Infinity; });
      // A set that leaves nothing to roll has no odds to average: the weight's own mean, as with one set alone.
      return Math.min(min, Number.isFinite(inverse) && inverse > 0 ? pool - 1 / inverse : mean);
    }, Infinity));
    let taken = least.length > 1 ? (least[0]! + least[1]!) / 2 : least[0]!;
    // No floor rolls that many families: as much as the most they can be.
    if (!Number.isFinite(taken)) taken = held > (boned ? 2 : 1) ? junkFamilyWeight(sd, floor, held - 1, mask, how) : 0;
    junkMean.set(key, taken);
    return taken;
  };

  /**
   * Of the junk an add at `floor` lands on `sd`, the share that rolls BELOW the Whittling line
   * (`whittle.below`): over the side's mods in no position's family, the tier weight under the line
   * against all of it, inside [floor, item level]. 0 with no Whittling axis, so nothing is ever low. Cached.
   */
  const lines: readonly number[] = params.whittle ? params.whittle.lines ?? [params.whittle.below] : [];
  const K = lines.length;
  const lowMemo = new Map<string, readonly number[]>();
  /** Per bucket b of the level lines, the share of the side's junk that rolls in it (the rest: above). */
  const lowShares = (sd: 'prefix' | 'suffix', floor: number): readonly number[] => {
    if (K === 0) return [];
    const key = `${sd}:${floor}`;
    const hit = lowMemo.get(key);
    if (hit !== undefined) return hit;
    const under = new Array<number>(K).fill(0); // weight under line b, cumulative
    let all = 0;
    for (const id of sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes) {
      const mod = data.mods.get(id);
      if (!mod || familiesOf(mod).some((f) => positionFamilies.has(f))) continue;
      all += modTierWeight(mod, floor, level);
      for (let b = 0; b < K; b++) under[b] = under[b]! + modTierWeight(mod, floor, level, 0, lines[b]);
    }
    const q = under.map((u, b) => (all > 0 ? (u - (b > 0 ? under[b - 1]! : 0)) / all : 0));
    lowMemo.set(key, q);
    return q;
  };
  /**
   * The same split for the junk a BONE lands (`desecrateAnyOutcomes`): its draw spans the normal pool and
   * the desecrated one, by tier weight inside [floor, item level], so the bone's junk mod's bucket
   * (`flagLowOf`) reads its own level. One mod alone (`only`) for a boss omen's count-uniform draw, which
   * picks the mod and then its tier by weight.
   */
  const boneMemo = new Map<string, readonly number[]>();
  const boneShares = (sd: 'prefix' | 'suffix', floor: number, only?: string, altered = false): readonly number[] => {
    if (K === 0) return [];
    const key = `${sd}:${floor}:${only ?? ''}:${altered && only === undefined ? 1 : 0}`;
    const hit = boneMemo.get(key);
    if (hit !== undefined) return hit;
    const under = new Array<number>(K).fill(0);
    let all = 0;
    const ids = only !== undefined ? [only]
      : [...(sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes), ...(sd === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes),
        ...(altered ? (sd === 'prefix' ? pools.altered?.prefixes : pools.altered?.suffixes) ?? [] : [])];
    for (const id of ids) {
      const mod = data.mods.get(id);
      if (!mod || (only === undefined && familiesOf(mod).some((f) => positionFamilies.has(f)))) continue;
      all += modTierWeight(mod, floor, level);
      for (let b = 0; b < K; b++) under[b] = under[b]! + modTierWeight(mod, floor, level, 0, lines[b]);
    }
    const q = under.map((u, b) => (all > 0 ? (u - (b > 0 ? under[b - 1]! : 0)) / all : 0));
    boneMemo.set(key, q);
    return q;
  };
  /**
   * Where an off-tier roll of position `i` lands, per bucket (the rest: above every line): its members'
   * tiers under the wanted one (`members`, when the roll can draw them at all) and every tier of its
   * same-side siblings (desecrated ones too, for a bone), by tier weight inside [floor, item level]. Cached.
   */
  const offMemo = new Map<string, readonly number[]>();
  const offShares = (i: number, floor: number, members: boolean, withDesecrated: boolean, withAltered = false): readonly number[] => {
    if (blockedK === 0) return [];
    const key = `${i}:${floor}:${members ? 1 : 0}${withDesecrated ? 1 : 0}${withAltered ? 1 : 0}`;
    const hit = offMemo.get(key);
    if (hit !== undefined) return hit;
    const under = new Array<number>(K).fill(0);
    let all = 0;
    const add = (mod: Mod, from: number, to: number): void => {
      const lowest = floorFor(mod, floor, level);
      for (let k = from; k < to; k++) {
        const t = mod.tiers[k]!;
        if (t.ilvl < lowest || t.ilvl > level) continue;
        all += t.weight;
        const b = lines.filter((l) => l <= t.ilvl).length;
        if (b < K) under[b] = under[b]! + t.weight;
      }
    };
    if (members) for (const m of list[i]!.mods) add(m.mod, 0, m.minIndex);
    for (const m of sameSide[i] ?? []) if (drawsSibling(m, withDesecrated, withAltered)) add(m, 0, m.tiers.length);
    const q = under.map((u) => (all > 0 ? u / all : 0));
    offMemo.set(key, q);
    return q;
  };
  /** `offShares` for one mod's tiers [from, to) alone: where that mod's off-tier roll lands, per bucket. Cached. */
  const modOffMemo = new Map<string, readonly number[]>();
  const modOffShares = (mod: Mod, from: number, to: number, floor: number): readonly number[] => {
    if (blockedK === 0) return [];
    const key = `${mod.id}:${from}:${to}:${floor}`;
    const hit = modOffMemo.get(key);
    if (hit !== undefined) return hit;
    const under = new Array<number>(K).fill(0);
    let all = 0;
    const lowest = floorFor(mod, floor, level);
    for (let k = from; k < to; k++) {
      const t = mod.tiers[k]!;
      if (t.ilvl < lowest || t.ilvl > level) continue;
      all += t.weight;
      const b = lines.filter((l) => l <= t.ilvl).length;
      if (b < K) under[b] = under[b]! + t.weight;
    }
    const q = under.map((u) => (all > 0 ? u / all : 0));
    modOffMemo.set(key, q);
    return q;
  };
  /** Position `i` turns blocked with weight `p`, split by the bucket its mod's level falls in. */
  const blockedLands = (out: Dist, key: (lo: LowCode) => StateKey, lo: LowCode, i: number, p: number, q: readonly number[]): void => {
    let rest = 1;
    for (let b = 0; b < q.length; b++) {
      if (!(q[b]! > 0)) continue;
      rest -= q[b]!;
      addTo(out, key(withBlockedLow(lo, blockedK, i, b)), q[b]! * p);
    }
    if (rest > 1e-15) addTo(out, key(lo), rest * p);
  };
  /** Bone-placed junk lands on `sd` with weight `p`, split by the bucket its level falls in. */
  const flaggedJunkLands = (out: Dist, s: McState, sd: 'prefix' | 'suffix', p: number, q: readonly number[]): void => {
    const jp = s.jp + (sd === 'prefix' ? 1 : 0);
    const js = s.js + (sd === 'suffix' ? 1 : 0);
    const flag = sd === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX;
    let rest = 1;
    for (let b = 0; b < K; b++) {
      if (!(q[b]! > 0)) continue;
      rest -= q[b]!;
      addTo(out, encodeState(s.present, s.blocked, jp, js, flag, s.rarity, s.extra ?? 0, withFlagLow(s.lo, K, b)), q[b]! * p);
    }
    if (rest > 1e-15) addTo(out, encodeState(s.present, s.blocked, jp, js, flag, s.rarity, s.extra ?? 0, s.lo ?? 0), rest * p);
  };

  /** `flaggedJunkLands`' keys for `s` and `sd`, bucket by bucket and the rest last, worked out once per state. */
  const junkLandKeys = (s: McState, sd: 'prefix' | 'suffix'): StateKey[] => {
    const jp = s.jp + (sd === 'prefix' ? 1 : 0);
    const js = s.js + (sd === 'suffix' ? 1 : 0);
    const flag = sd === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX;
    const keys: StateKey[] = [];
    for (let b = 0; b < K; b++) keys.push(encodeState(s.present, s.blocked, jp, js, flag, s.rarity, s.extra ?? 0, withFlagLow(s.lo, K, b)));
    keys.push(encodeState(s.present, s.blocked, jp, js, flag, s.rarity, s.extra ?? 0, s.lo ?? 0));
    return keys;
  };
  /** `flaggedJunkLands` on keys from `junkLandKeys`. */
  const junkLandsAt = (out: Dist, keys: readonly StateKey[], p: number, q: readonly number[]): void => {
    let rest = 1;
    for (let b = 0; b < K; b++) {
      if (!(q[b]! > 0)) continue;
      rest -= q[b]!;
      addTo(out, keys[b]!, q[b]! * p);
    }
    if (rest > 1e-15) addTo(out, keys[K]!, rest * p);
  };

  const addOutcomesTs = (
    s: McState, floor: number, constrainTo?: 'prefix' | 'suffix',
    /** Rarity the item ends at. Same as it started for an Exalt/Augment; 'magic' for a Transmute,
     *  'rare' for a Regal — those two convert as they add, which is also what opens the extra slots. */
    into: McRarity = s.rarity,
  ): Dist => {
    const prefixOpen = constrainTo !== 'suffix' && prefixOpenIn(s, into);
    const suffixOpen = constrainTo !== 'prefix' && suffixOpenIn(s, into);
    const occ = poolMemo.occupied(s.present, s.blocked);
    // What the positions could draw on each side: their own weight and their siblings'. The rest of the
    // side is junk — which, with `junkFamilies`, the junk already on the item has made smaller.
    const positionWeight = { prefix: 0, suffix: 0 };
    for (let i = 0; i < n; i++) {
      if (has(s.present, i) || has(s.blocked, i)) continue;
      const t = list[i]!;
      if (excluded(representative(t), occ)) continue;
      positionWeight[t.type] += (rollable(t) ? anyWeight(t, floor) : 0) + siblingWeight(i, floor, false);
    }
    const sideTotal = (sd: 'prefix' | 'suffix', open: boolean, junkHeld: number): number => {
      if (!open) return 0;
      const total = poolMemo.poolWeight(sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes, floor, s.present, s.blocked);
      if (!params.junkFamilies || junkHeld === 0) return total;
      // Never below what the positions draw on: the correction only ever shrinks the junk share.
      const junk = Math.max(0, total - positionWeight[sd]);
      const how = (prefixOpen && suffixOpen ? OTHER_OPEN : 0) | (s.flagged === (sd === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX) ? BONE_JUNK : 0);
      return total - Math.min(junk, junkFamilyWeight(sd, floor, junkHeld, (s.present | s.blocked) >>> 0, how));
    };
    const prefTotal = sideTotal('prefix', prefixOpen, s.jp);
    const sufTotal = sideTotal('suffix', suffixOpen, s.js);
    const grand = prefTotal + sufTotal;
    const out: Dist = new Map();
    if (grand <= 0) return out;
    let anyPref = 0; // Σ whole-family weight of the free positions on the prefix side (the non-junk share)
    let anySuf = 0;
    for (let i = 0; i < n; i++) {
      if (has(s.present, i) || has(s.blocked, i)) continue; // family already occupied
      const t = list[i]!;
      if (excluded(representative(t), occ)) continue; // defensive (validated distinct upstream)
      const open = t.type === 'prefix' ? prefixOpen : suffixOpen;
      if (!open) continue;
      // An Exalt can't produce a desecrated or essence-only mod — but it can still roll one of that
      // position's same-side siblings, which blocks it all the same.
      const succ = rollable(t) ? succWeight(t, floor) : 0;
      const any = rollable(t) ? anyWeight(t, floor) : 0;
      const sib = siblingWeight(i, floor, false);
      if (succ > 0) addTo(out, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, s.flagged, into, s.extra ?? 0, s.lo ?? 0), succ / grand);
      const below = any - succ + sib;
      if (below > 0) {
        blockedLands(out, (lo) => encodeState(s.present, s.blocked | bit(i), s.jp, s.js, s.flagged, into, s.extra ?? 0, lo),
          s.lo ?? 0, i, below / grand, offShares(i, floor, rollable(t), false));
      }
      if (t.type === 'prefix') anyPref += any + sib; else anySuf += any + sib;
    }
    // Everything else the add can produce is foreign junk on its side: a family no position is in.
    const junkPref = Math.max(0, prefTotal - anyPref);
    const junkSuf = Math.max(0, sufTotal - anySuf);
    // With Whittling in play the junk that lands splits by its level: below every target's (`lo` + 1) or not.
    const junkLands = (sd: 'prefix' | 'suffix', w: number): void => {
      if (w <= 0) return;
      const jp = s.jp + (sd === 'prefix' ? 1 : 0);
      const js = s.js + (sd === 'suffix' ? 1 : 0);
      const q = lowShares(sd, floor);
      const lo = s.lo ?? 0;
      let rest = 1;
      for (let b = 0; b < K; b++) {
        if (!(q[b]! > 0)) continue;
        rest -= q[b]!;
        addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, into, s.extra ?? 0, bumpLow(lo, K, sd, b, 1)), q[b]! * w / grand);
      }
      if (rest > 1e-15) addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, into, s.extra ?? 0, lo), rest * w / grand);
    };
    junkLands('prefix', junkPref);
    junkLands('suffix', junkSuf);
    return out;
  };
  // The Rust port (rustSpace.ts), checked against this one move by move while `rustShadow` is on.
  // The Rust twin: checked against these moves (`rustShadow`), or building the solve's moves itself (`rustMovesOn`).
  const rustTwin = rustShadow() || rustMovesOn() ? shadowFor(() => ({
    data, level, pools, list, sameSide, blocks, bossPool, desecratable,
    capPrefix: limits.prefixes, capSuffix: limits.suffixes, magicPrefix: onMagic.prefixes, magicSuffix: onMagic.suffixes, junkFamilies: params.junkFamilies === true,
    lines: K, flagK, blockedK, afterFracture, shape: encoderShapes.get(encodeBase),
    lineLevels: lines, levels: params.whittle?.levels ?? [], alchemyMods: ALCHEMY_MOD_COUNT,
    perfectOk: list.map((t) => { const tier = representative(t).tiers[0]; return tier !== undefined && tier.ilvl <= level; }),
    essenceOk: list.map((t, i) => {
      const e = essenceTargets.find((x) => x.i === i);
      const tier = e ? representative(t).tiers[e.tierIndex] : undefined;
      return tier !== undefined && tier.ilvl <= level && essenceFitsAll(i, e!.tierIndex);
    }),
    essenceRivals: rivalsOf,
    essenceMask: essencePositions.reduce((m, i) => m | bit(i), 0), craftedCap: params.craftedCap, fracture: params.fracture === true,
    host: {
      num: (f, a, b, c) => {
        switch (f) {
          case 0: return succWeight(list[a]!, b);
          case 1: return anyWeight(list[a]!, b);
          case 2: return siblingWeight(a, b, (c & 1) !== 0, (c & 2) !== 0);
          case 4: return junkFamilyWeight((a & 1) === 0 ? 'prefix' : 'suffix', b, c & 7, c >>> 3, a >>> 1);
          default: throw new Error(`no host number ${f}`);
        }
      },
      shares: (f, a, b, c) => {
        if (f === 10) return lowShares(a === 0 ? 'prefix' : 'suffix', b);
        if (f === 11) return offShares(a, b, (c & 1) !== 0, (c & 2) !== 0, (c & 4) !== 0);
        if (f === 14) {
          // `bloodDraws` reads only which positions are taken, so the mask stands in for the item.
          const draw = bloodDraws.get(params.bloodmarks![a]!.faction)!({ present: b, blocked: 0, jp: 0, js: 0, flagged: FLAG_NONE, rarity: 'rare' });
          return draw ? [draw.hits.length, ...draw.hits.flat(), draw.junk] : [];
        }
        throw new Error(`no host shares ${f}`);
      },
      worth: (kind, key) => (kind === 0 ? params.whittle?.worth : params.lock?.worth)?.(decodeState(key as StateKey)) ?? NaN,
    },
    poolWeight: (ids, floor, mask) => poolMemo.poolWeight(ids, floor, mask, 0),
    boneShares, modOffShares,
  })) : undefined;
  const twin = rustShadow() ? rustTwin : undefined;
  const addOutcomes = !twin ? addOutcomesTs : (s: McState, floor: number, constrainTo?: 'prefix' | 'suffix', into: McRarity = s.rarity): Dist => {
    const d = addOutcomesTs(s, floor, constrainTo, into);
    checkShadow('add', () => `${JSON.stringify(s)} floor ${floor} ${constrainTo ?? ''} ${into}`, d,
      twin().dist(OP_ADD, s, { frac: curFrac, unknown: curUnknown }, floor, sideCode(constrainTo), rarityCode(into)));
    return d;
  };

  /**
   * The removal distribution, optionally constrained to one side (omen annul). Removes a uniformly-
   * random removable mod: a non-fractured present target (→ absent), a blocked off-tier roll (→ frees
   * the family, target addable again), junk, or the desecrated mod if the item carries one.
   *
   * NOTHING is spared here, and that includes the desecrated mod. A Chaos Orb takes it at the same
   * uniform odds as any other affix, and so does an Annulment — which is what leaves the Omen of Light
   * something to be for: it makes that removal CERTAIN, not possible.
   *
   * There was a `sparesCarvedWhenAble` flag here for a few hours on 2026-08-24, built on a ruling that
   * a Chaos cannot touch a desecrated mod. That ruling was RETRACTED by the user in the same
   * conversation and the retraction was missed, so it shipped. See docs/validation.md.
   */
  const removeOutcomesTs = (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const presentRem: number[] = [];
    const blockedRem: number[] = [];
    // The mod the craft's own Fracturing Orb locked is never taken, wherever it sits.
    const locked = lockedTargets(s.frac);
    const lockedJunk = fracJunkSide(s);
    for (let i = 0; i < n; i++) {
      const t = list[i]!;
      if (constrainTo && t.type !== constrainTo) continue;
      if (has(locked, i)) continue;
      if (has(s.present, i) && !t.fractured) presentRem.push(i);
      if (has(s.blocked, i)) blockedRem.push(i); // an off-tier occupier is a random roll — never locked
    }
    const jpRem = constrainTo === 'suffix' ? 0 : s.jp - (lockedJunk === 'prefix' ? 1 : 0);
    const jsRem = constrainTo === 'prefix' ? 0 : s.js - (lockedJunk === 'suffix' ? 1 : 0);
    // Ferocity's unwanted crafted mod is removable like any other, from its own side. Contempt's "+1 allowed" one
    // (`extra` 1, 2) comes fractured: nothing takes it off (comesFractured.ts).
    const own = capBonus(s).prefix + capBonus(s).suffix > 0 ? undefined : extraOn(s);
    const extraRem = own !== undefined && own !== (constrainTo === 'prefix' ? 'suffix' : constrainTo === 'suffix' ? 'prefix' : undefined) ? 1 : 0;
    const total = presentRem.length + blockedRem.length + jpRem + jsRem + extraRem;
    const out: Dist = new Map();
    if (total <= 0) return out;
    // Removing the flagged mod frees the item to be desecrated again, so every branch has to say
    // whether it took that one.
    const flaggedIdx = flaggedTarget(s.flagged);
    const after = (i: number): FlagCode => (flaggedIdx === i ? FLAG_NONE : s.flagged);
    for (const i of presentRem) {
      // Taking the mod an emotion crafted frees the item's one crafted slot.
      const extra = craftedTargetOf(s) === i ? 0 : s.extra ?? 0;
      addTo(out, encodeState(s.present & ~bit(i), s.blocked, s.jp, s.js, after(i), s.rarity, extra, s.lo ?? 0), 1 / total);
    }
    for (const i of blockedRem) {
      addTo(out, encodeState(s.present, s.blocked & ~bit(i), s.jp, s.js, after(i), s.rarity, s.extra ?? 0, s.lo ?? 0), 1 / total);
    }
    /**
     * Junk removal splits when the flagged mod is one of that side's junk.
     *
     * Junk mods are interchangeable except in this one respect, so with `jp = 2` and one of them
     * flagged, a random removal takes the flagged one half the time. Collapsing that to "the flag
     * survives" would make the item harder to free than it is; collapsing it the other way would make
     * clearing the flag free.
     */
    const junk = (count: number, side: 'prefix' | 'suffix'): void => {
      if (count <= 0) return;
      const jp = side === 'prefix' ? s.jp - 1 : s.jp;
      const js = side === 'suffix' ? s.js - 1 : s.js;
      const lo = s.lo ?? 0;
      // With Whittling in play, some of this side's plain junk sits in the level buckets (`lo`): taking
      // one of those lowers its bucket, taking any other leaves them. Without it this is the old split.
      for (let b = 0; b < K; b++) {
        const c = lowAt(lo, K, side, b);
        if (c > 0) addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra ?? 0, bumpLow(lo, K, side, b, -1)), c / total);
      }
      const low = lowOn(lo, K, side);
      const rest = count - low;
      if (rest <= 0) return;
      const share = rest / total;
      // A flagged mod that is also the fractured one is not among the `count` removable: the flag stays.
      if (s.flagged === flagJunkSide(side) && s.frac !== FRAC_FLAGGED_JUNK) {
        addTo(out, encodeState(s.present, s.blocked, jp, js, FLAG_NONE, s.rarity, s.extra ?? 0, lo), share / rest);
        if (rest > 1) {
          addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra ?? 0, lo), share * (rest - 1) / rest);
        }
        return;
      }
      addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra ?? 0, lo), share);
    };
    junk(jpRem, 'prefix');
    junk(jsRem, 'suffix');
    if (extraRem) addTo(out, encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, s.lo ?? 0), 1 / total);
    return out;
  };

  /**
   * Omen of Light: removes the item's flagged mod outright (P=1), wherever it sits and whatever pool it
   * came from — an ORDINARY mod a bone placed counts, confirmed 2026-08-24. Empty when nothing is
   * flagged, and `push` drops empty distributions, so the action simply isn't offered there.
   *
   * Removing a flagged TARGET is a real move, not a mistake: it is how you free the item to desecrate
   * again when the bone landed the wrong thing, and the solver decides whether that is worth it.
   */
  const lightOutcomesTs = (s: McState): Dist => {
    const out: Dist = new Map();
    if (s.flagged === FLAG_NONE) return out;
    // A fractured mod cannot be removed, by anything — the Omen of Light included.
    if (s.frac === FRAC_FLAGGED_JUNK || (flaggedTarget(s.flagged) >= 0 && has(lockedTargets(s.frac), flaggedTarget(s.flagged)))) return out;
    if (s.flagged === FLAG_JUNK_PREFIX) {
      addTo(out, encodeState(s.present, s.blocked, s.jp - 1, s.js, FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0), 1);
      return out;
    }
    if (s.flagged === FLAG_JUNK_SUFFIX) {
      addTo(out, encodeState(s.present, s.blocked, s.jp, s.js - 1, FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0), 1);
      return out;
    }
    const i = flaggedTarget(s.flagged);
    if (i < 0 || i >= n) return out;
    if (list[i]!.fractured) return out; // a fractured mod cannot be removed, by anything
    if (has(s.present, i)) addTo(out, encodeState(s.present & ~bit(i), s.blocked, s.jp, s.js, FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0), 1);
    else if (has(s.blocked, i)) addTo(out, encodeState(s.present, s.blocked & ~bit(i), s.jp, s.js, FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0), 1);
    return out;
  };

  const cur = (): { frac: FracCode; unknown: boolean } => ({ frac: curFrac, unknown: curUnknown });
  const removeOutcomes = !twin ? removeOutcomesTs : (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const d = removeOutcomesTs(s, constrainTo);
    checkShadow('remove', () => `${JSON.stringify(s)} ${constrainTo ?? ''}`, d, twin().dist(OP_REMOVE, s, cur(), sideCode(constrainTo), 0, 0));
    return d;
  };
  const lightOutcomes = !twin ? lightOutcomesTs : (s: McState): Dist => {
    const d = lightOutcomesTs(s);
    checkShadow('light', () => JSON.stringify(s), d, twin().dist(OP_LIGHT, s, cur(), 0, 0, 0));
    return d;
  };

  /**
   * A Fracturing Orb: each modifier on the item locked with the same chance (an ASSUMPTION — see
   * McAction). Needs a Rare with at least four modifiers and nothing fractured. Not offered while the
   * item holds a crafted mod (`extra`): whether the orb can lock one is untraced.
   *
   * From 1.0 (patch notes 1.0.0) desecrated modifiers cannot be fractured and the orb needs four FRACTURABLE
   * ones. The mod a Desecration placed (`flagged`, target or junk) and any desecrated-pool target are never
   * locked and do not count toward the four. That the game treats the bone's mod as desecrated whichever pool
   * it came from follows its own marking (a pasted item's "(desecrated)" line, `PlacedMod.desecrated`).
   */
  const fractureOutcomesTs = (s: McState): Dist => {
    const out: Dist = new Map();
    if (!params.fracture || s.rarity !== 'rare' || s.frac || s.extra) return out;
    if (list.some((t) => t.fractured)) return out;
    const onItem = s.present | s.blocked;
    let sealed = 0; // desecrated targets on the item: never locked, not counted
    const flaggedAt = flaggedTarget(s.flagged);
    for (let i = 0; i < n; i++) {
      if (!has(onItem, i)) continue;
      if (i === flaggedAt) { sealed |= bit(i); continue; }
      const des = list[i]!.mods.filter((m) => m.mod.source === 'desecrated').length;
      if (des === 0) continue;
      if (des < list[i]!.mods.length) return out; // either kind: which one is on the item is not tracked
      sealed |= bit(i);
    }
    const sealedJunk = s.flagged === FLAG_JUNK_PREFIX || s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0;
    const mods = popcount(onItem & ~sealed) + s.jp + s.js - sealedJunk;
    if (mods < 4) return out;
    const here = encodeBase(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, s.lo ?? 0);
    // Whittling only after the fracture: what was on the item is of unknown level from here on.
    const land = (code: FracCode, p: number, key: StateKey = here): void => {
      addTo(out, withFrac(key, code, afterFracture && holdsUntracked({ ...s, frac: code })), p);
    };
    // A locked off-tier mod can never be whittled: its bucket goes with the lock.
    for (let i = 0; i < n; i++) {
      if (!has(onItem, i) || has(sealed, i)) continue;
      land(fracTarget(i), 1 / mods, blockedK > 0 && has(s.blocked, i)
        ? encodeBase(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, withBlockedLow(s.lo, blockedK, i, -1)) : here);
    }
    const junk = (count: number, side: 'prefix' | 'suffix'): void => {
      if (count <= 0) return;
      const plain = side === 'prefix' ? FRAC_JUNK_PREFIX : FRAC_JUNK_SUFFIX;
      // Locking junk in a level bucket (Whittling's axis) takes it out of the bucket: it can never be
      // whittled now.
      for (let b = 0; b < K; b++) {
        const c = lowAt(s.lo, K, side, b);
        if (c > 0) land(plain, c / mods, encodeBase(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, bumpLow(s.lo, K, side, b, -1)));
      }
      const low = lowOn(s.lo, K, side);
      if (s.flagged === flagJunkSide(side)) {
        // The bone's mod is desecrated: never locked (1.0), so only the other junk on its side can be.
        if (count - 1 - low > 0) land(plain, (count - 1 - low) / mods);
        return;
      }
      if (count - low > 0) land(plain, (count - low) / mods);
    };
    junk(s.jp, 'prefix');
    junk(s.js, 'suffix');
    return out;
  };
  const fractureOutcomes = !twin ? fractureOutcomesTs : (s: McState): Dist => {
    const d = fractureOutcomesTs(s);
    checkShadow('fracture', () => JSON.stringify(s), d, twin().dist(OP_FRACTURE, s, cur(), 0, 0, 0));
    return d;
  };

  /** What a Forgemark reads of this space (markovForgemark.ts). */
  const forgeSpace: ForgemarkSpace = {
    n, K, blockedK, afterFracture, encodeBase,
    addOutcomes: (st, floor) => addOutcomes(st, floor),
  };
  const anyFractured = list.some((t) => t.fractured);
  /**
   * Each Bloodvial's even draw from an item (`BloodDraw`): its pool less every mod whose family a wanted position
   * on the item holds; a wanted suffix position not on the item takes the share of its members in that draw.
   */
  const bloodDraws = new Map<string, (mid: McState) => BloodDraw | undefined>();
  for (const mark of params.bloodmarks ?? []) {
    const pool = mark.pool.map((id) => data.mods.get(id)).filter((m): m is Mod => m !== undefined);
    const posFamilies = list.map((t) => new Set(t.mods.flatMap((c) => [...familiesOf(c.mod)])));
    bloodDraws.set(mark.faction, (mid) => {
      const taken = new Set<string>();
      for (let i = 0; i < n; i++) if (has(mid.present, i) || has(mid.blocked, i)) for (const f of posFamilies[i]!) taken.add(f);
      const open = pool.filter((m) => !familiesOf(m).some((f) => taken.has(f)));
      if (open.length === 0) return undefined;
      const hits: [number, number][] = [];
      let hit = 0;
      for (let i = 0; i < n; i++) {
        const t = list[i]!;
        if (t.type !== 'suffix' || t.obstacle || has(mid.present, i) || has(mid.blocked, i)) continue;
        const ids = new Set(t.mods.map((c) => c.mod.id));
        const k = open.filter((m) => ids.has(m.id)).length;
        if (k > 0) { hits.push([i, k / open.length]); hit += k; }
      }
      return { hits, junk: (open.length - hit) / open.length };
    });
  }

  /** A Forgemark's and a Bloodvial's outcomes (markovForgemark.ts), checked against the Rust while `rustShadow` is on. */
  const onCode = (on: ForgemarkOn): number => (on === 'prefix' ? 1000 : on === 'suffix' ? 1001 : on);
  const forgeOutcomes = (s: McState, on: ForgemarkOn, floor: number): Dist => {
    const d = forgemarkOutcomes(forgeSpace, s, on, floor, anyFractured);
    if (twin) checkShadow('forgemark', () => `${JSON.stringify(s)} ${on} ${floor}`, d, twin().dist(OP_FORGEMARK, s, cur(), onCode(on), floor, 0));
    return d;
  };
  const multiForgeOutcomes = (s: McState, spots: readonly ForgemarkOn[], floor: number): Dist => {
    const d = multiForgemarkOutcomes(forgeSpace, s, spots, floor, anyFractured);
    if (twin) checkShadow('forgemarks', () => `${JSON.stringify(s)} ${spots.join('+')} ${floor}`, d, twin().dist(OP_MULTI_FORGEMARK, s, cur(), marksCode(spots), floor, 0));
    return d;
  };
  const bloodOutcomes = (s: McState, on: 'suffix' | number, faction: string, drawOf: (mid: McState) => BloodDraw | undefined): Dist => {
    const d = bloodmarkOutcomes(forgeSpace, s, on, drawOf, anyFractured);
    if (twin) {
      const f = (params.bloodmarks ?? []).findIndex((m) => m.faction === faction);
      checkShadow('bloodmark', () => `${JSON.stringify(s)} ${on} ${faction}`, d, twin().dist(OP_BLOODMARK, s, cur(), onCode(on), f, 0));
    }
    return d;
  };

  /** Slots still open on a Rare, both sides together (a jewel's "+1 allowed" counted). */
  const openSlots = (s: McState): number =>
    Math.max(0, perSideCap(s.rarity, limits.prefixes, onMagic.prefixes) + capBonus(s).prefix - prefUsed(s, side))
    + Math.max(0, perSideCap(s.rarity, limits.suffixes, onMagic.suffixes) + capBonus(s).suffix - sufUsed(s, side));

  /**
   * `addOutcomes(decodeState(key), floor)`, worked out once per in-between item (`addMemo`); read it, never change
   * it. Its successors are stamped with the state's fracture code, which `key` carries already, and its unknown
   * flag, which `key` may not (it is cleared on a successor with nothing it could be), so the flag goes in.
   */
  const addAfter = (key: StateKey, floor: number): Dist =>
    addMemo.get(`${curUnknown ? 1 : 0}|${floor}|${key}`, () => addOutcomes(decodeState(key), floor));

  /** An Orb of Alchemy: a Normal or Magic item made Rare by ALCHEMY_MOD_COUNT adds, each on what the last left. What a
   *  Magic item held is gone first, so both kinds of item come out at the same odds. */
  const alchemyOutcomesTs = (s: McState): Dist => {
    const { extra: _extra, lo: _lo, ...rest } = s;
    const bare: McState = { ...rest, present: 0, blocked: 0, jp: 0, js: 0, flagged: FLAG_NONE };
    let at: Dist = addOutcomes(bare, 0, undefined, 'rare'); // the first add is what turns it Rare
    for (let k = 1; k < ALCHEMY_MOD_COUNT; k++) {
      const next: Dist = new Map();
      for (const [key, p] of at) {
        const adds = addAfter(key, 0);
        if (adds.size === 0) { addTo(next, key, p); continue; }
        for (const [toKey, q] of adds) addTo(next, toKey, p * q);
      }
      at = next;
    }
    return at;
  };
  const alchemyOutcomes = !twin ? alchemyOutcomesTs : (s: McState): Dist => {
    const d = alchemyOutcomesTs(s);
    checkShadow('alchemy', () => JSON.stringify(s), d, twin().dist(OP_ALCHEMY, s, cur(), 0, 0, 0));
    return d;
  };

  /** An Omen of Greater Exaltation: two adds at `floor`, the second on the item the first left. */
  const twoAddsTs = (s: McState, floor: number): Dist => {
    const out: Dist = new Map();
    for (const [midKey, p1] of addOutcomes(s, floor)) {
      const second = addAfter(midKey, floor);
      if (second.size === 0) { addTo(out, midKey, p1); continue; }
      for (const [toKey, p2] of second) addTo(out, toKey, p1 * p2);
    }
    return out;
  };
  const twoAdds = !twin ? twoAddsTs : (s: McState, floor: number): Dist => {
    const d = twoAddsTs(s, floor);
    checkShadow('two adds', () => `${JSON.stringify(s)} floor ${floor}`, d, twin().dist(OP_TWO_ADDS, s, cur(), floor, 0, 0));
    return d;
  };

  /** Chaos = remove one uniformly-random mod (on one side under an Erasure omen), then add one weighted
   *  mod (base strength) on the freed item. */
  const chaosOutcomesTs = (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const removals = removeOutcomes(s, constrainTo);
    const out: Dist = new Map();
    for (const [midKey, pRem] of removals) {
      const adds = addAfter(midKey, 0);
      if (adds.size === 0) { addTo(out, midKey, pRem); continue; } // no add possible → just the removal
      for (const [toKey, pAdd] of adds) addTo(out, toKey, pRem * pAdd);
    }
    return out;
  };
  const chaosOutcomes = !twin ? chaosOutcomesTs : (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const d = chaosOutcomesTs(s, constrainTo);
    checkShadow('chaos', () => `${JSON.stringify(s)} ${constrainTo ?? ''}`, d, twin().dist(OP_CHAOS, s, cur(), sideCode(constrainTo), 0, 0));
    return d;
  };

  /**
   * What an Omen of Whittling makes a Chaos Orb remove: "the lowest level modifier" (poe2db,
   * `OmenOnChaosLowestLevelMod`). The lattice knows levels only as far as the `lo` axis does:
   *
   *   • Junk in a level bucket below the lowest present target's accepted level is lower than every
   *     target on the item, so the omen takes junk: one in the lowest bucket holding any, each side in
   *     proportion to its count there (which of them is lowest is not tracked, so neither side is
   *     favoured).
   *   • Otherwise a target may be the lowest, and the model ASSUMES it is: the target with the lowest
   *     accepted level goes (ties split evenly). A cautious reading — it can only make Whittling look
   *     worse than it is — so a policy that plays the omen there gets no help from the model.
   *   • With no target to lose, everything on the item is unwanted, and the removal is a plain Chaos's.
   *
   * Never the fractured mod, the locked one, or a fractured target: nothing removes those.
   */
  const whittleRemoval = (s: McState): Dist => {
    const out: Dist = new Map();
    const levels = params.whittle?.levels ?? [];
    const locked = lockedTargets(s.frac);
    let min = Infinity;
    const lowest: number[] = [];
    for (let i = 0; i < n; i++) {
      const lvl = levels[i] ?? Infinity;
      if (!has(s.present, i) || list[i]!.fractured || has(locked, i) || !Number.isFinite(lvl)) continue;
      if (lvl < min) { min = lvl; lowest.length = 0; }
      if (lvl === min) lowest.push(i);
    }
    // The bone's junk mod sits in a bucket of its own level (`flagLowOf`), unless it is locked.
    const flagSide = s.frac === FRAC_FLAGGED_JUNK ? undefined
      : s.flagged === FLAG_JUNK_PREFIX ? 'prefix' as const : s.flagged === FLAG_JUNK_SUFFIX ? 'suffix' as const : undefined;
    const flagAt = flagSide ? flagLowOf(s.lo, K) : -1;
    // Junk in bucket b is below line b; it is provably under the lowest target when line b ≤ that level.
    for (let b = 0; b < K && lines[b]! <= min; b++) {
      const lp = lowAt(s.lo, K, 'prefix', b);
      const ls = lowAt(s.lo, K, 'suffix', b);
      const lf = flagAt === b ? 1 : 0;
      // Blocked positions whose mod sits in this bucket (never a locked one: nothing removes it).
      const off: number[] = [];
      if (blockedK > 0) for (let i = 0; i < n; i++) if (has(s.blocked, i) && !has(locked, i) && blockedLowOf(s.lo, K, i) === b) off.push(i);
      if (lp + ls + lf + off.length === 0) continue;
      const all = lp + ls + lf + off.length;
      const take = (sd: 'prefix' | 'suffix', count: number): void => {
        if (count <= 0) return;
        addTo(out, encodeState(s.present, s.blocked, s.jp - (sd === 'prefix' ? 1 : 0), s.js - (sd === 'suffix' ? 1 : 0),
          s.flagged, s.rarity, s.extra ?? 0, bumpLow(s.lo, K, sd, b, -1)), count / all);
      };
      take('prefix', lp);
      take('suffix', ls);
      // The bone's own mod goes, and with it the flag: the item can be desecrated again.
      if (lf > 0 && flagSide) {
        addTo(out, encodeState(s.present, s.blocked, s.jp - (flagSide === 'prefix' ? 1 : 0), s.js - (flagSide === 'suffix' ? 1 : 0),
          FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0), 1 / all);
      }
      // An off-tier mod goes, freeing its family to roll again (and the flag, when a bone put it there).
      for (const i of off) {
        addTo(out, encodeState(s.present, s.blocked & ~bit(i), s.jp, s.js, flaggedTarget(s.flagged) === i ? FLAG_NONE : s.flagged,
          s.rarity, s.extra ?? 0, s.lo ?? 0), 1 / all);
      }
      return out;
    }
    if (lowest.length === 0) return removeOutcomes(s);
    const flaggedIdx = flaggedTarget(s.flagged);
    for (const i of lowest) {
      const extra = craftedTargetOf(s) === i ? 0 : s.extra ?? 0;
      addTo(out, encodeState(s.present & ~bit(i), s.blocked, s.jp, s.js, flaggedIdx === i ? FLAG_NONE : s.flagged,
        s.rarity, extra, s.lo ?? 0), 1 / lowest.length);
    }
    return out;
  };

  /** A Whittled Chaos Orb at `floor` (its strength): `whittleRemoval`, then one add on what is left. */
  const whittledChaosOutcomesTs = (s: McState, floor: number): Dist => {
    const out: Dist = new Map();
    for (const [midKey, pRem] of whittleRemoval(s)) {
      const adds = addAfter(midKey, floor);
      if (adds.size === 0) { addTo(out, midKey, pRem); continue; }
      for (const [toKey, pAdd] of adds) addTo(out, toKey, pRem * pAdd);
    }
    return out;
  };
  const whittledChaosOutcomes = !twin ? whittledChaosOutcomesTs : (s: McState, floor: number): Dist => {
    const d = whittledChaosOutcomesTs(s, floor);
    checkShadow('whittled chaos', () => `${JSON.stringify(s)} floor ${floor}`, d, twin().dist(OP_WHITTLED_CHAOS, s, cur(), floor, 0, 0));
    return d;
  };

  // ── Desecration ────────────────────────────────────────────────────────────────────────────────
  // A boss omen's three offers are all that boss's, each as likely (weights are ignored — see
  // validation.md D3), and of one side (bone.ts); a Necromancy side omen says which. Candidates whose family is already on the
  // item, or whose side is full, are excluded from the draw rather than wasting it — the same way
  // poolTotalWeight excludes occupied families from a normal add.
  const bossPool: Record<DesecrationBossOmen, { readonly prefix: string[]; readonly suffix: string[] }> = {
    blackblooded: { prefix: [], suffix: [] }, liege: { prefix: [], suffix: [] }, sovereign: { prefix: [], suffix: [] },
  };
  if (desecratable) {
    for (const sd of ['prefix', 'suffix'] as const) {
      for (const id of sd === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes) {
        const mod = data.mods.get(id);
        if (!mod) continue;
        const boss = desecrationOmenForMod(mod);
        if (boss) bossPool[boss][sd].push(id);
      }
    }
  }

  /**
   * The bosses whose omen can land something this craft WANTS.
   *
   * A boss omen's only effect is to confine the draw to that boss's carved pool, so with none of that pool
   * among the targets every draw it makes is flagged junk — which a Preserved bone's own draw, or an
   * Exalt, puts on the item more cheaply. This is a pruning, NOT a proof: junk can be worth something
   * (filling a side steers the next Exalt), so an action that only adds junk is not dominated by
   * construction. Measured instead: dropping them changed no cost on the crafts in docs/validation.md
   * (2026-09-10), and on a weapon they are 18 of its 30 Desecration actions — the difference between
   * fubgun's staff finishing inside Exhaustive and not.
   */
  const bossesWanted = new Set<DesecrationBossOmen>();
  for (const t of list) {
    for (const m of t.mods) {
      const boss = m.mod.source === 'desecrated' ? desecrationOmenForMod(m.mod) : undefined;
      if (boss) bossesWanted.add(boss);
    }
  }

  /** A bone's candidate mods (`ActionDef.atoms`), by the Dist its outcomes are. */
  const offerAtoms = new WeakMap<Dist, OfferMods>();
  const desecrateOutcomesTs = (
    s: McState, boss: DesecrationBossOmen, constrainTo?: 'prefix' | 'suffix',
  ): { readonly dist: Dist; readonly pool: number } => {
    const out: Dist = new Map();
    if (!desecratable || hasDesecrated(s)) return { dist: out, pool: 0 }; // an item holds at most one desecrated mod
    const occ = poolMemo.occupied(s.present, s.blocked);
    const sides = (constrainTo ? [constrainTo] : ['prefix', 'suffix'] as const).filter(
      (sd) => (sd === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s)));
    const candidates: { id: string; sd: 'prefix' | 'suffix' }[] = [];
    for (const sd of sides) {
      for (const id of bossPool[boss][sd]) {
        const mod = data.mods.get(id)!;
        if (excluded(mod, occ)) continue; // family exclusion shrinks the pool (all of a mod's families)
        if (!rollsAtItemLevel(mod, level)) continue; // a mod above the item level is never drawn
        candidates.push({ id, sd });
      }
    }
    if (candidates.length === 0) return { dist: out, pool: 0 };
    // The bone settles the side, among those where the boss has a mod to offer (bone.ts): with both, the three are a
    // hand of one of them, dealt as a plain bone's are.
    const both = candidates.some((c) => c.sd !== candidates[0]!.sd);
    const count = { prefix: 0, suffix: 0 };
    for (const c of candidates) count[c.sd]++;
    const atoms: { m: number; side: number; carved: boolean; outs: Dist }[] = [];
    for (const { id, sd } of candidates) {
      const p = both ? 0.5 / count[sd] : 1 / candidates.length;
      const lands = (d: Dist, p: number): void => {
        // A merged position answers to any of its members' ids, and two pool ids landing on one
        // position simply sum through `addTo` — which is right: either draw fills the slot.
        const i = list.findIndex((t) => t.mods.some((m) => m.mod.id === id));
        // A same-side sibling of a position blocks it (markovSiblings.ts) — and carries the bone's mark.
        // Not where another mod on the item keeps that position off already: beside it this one is plain junk, as the
        // weighted draw and an Exalt read it. The lattice holds no item with both, so the solve stopped (2026-12-29).
        const beside = blocks.get(id);
        const blocked = beside !== undefined && !excluded(representative(list[beside]!), occ) ? beside : undefined;
        // Whatever the bone applies becomes the item's flagged mod — a target it wanted just as much as
        // junk it didn't. Landing a target you asked for still locks the item out of desecrating again.
        if (i >= 0) {
          addTo(d, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, flagTarget(i), s.rarity, s.extra ?? 0, s.lo ?? 0), p);
        } else if (blocked !== undefined) {
          blockedLands(d, (lo) => encodeState(s.present, s.blocked | bit(blocked), s.jp, s.js, flagTarget(blocked), s.rarity, s.extra ?? 0, lo),
            s.lo ?? 0, blocked, p, blockedK > 0 ? boneShares(sd, 0, id) : []);
        } else {
          flaggedJunkLands(d, s, sd, p, boneShares(sd, 0, id));
        }
      };
      lands(out, p);
      if (both) { const outs: Dist = new Map(); lands(outs, 1); atoms.push({ m: 1, side: sd === 'prefix' ? 0 : 1, carved: true, outs }); }
    }
    if (!both) return { dist: out, pool: candidates.length };
    offerAtoms.set(out, { atoms: atoms.map((x) => ({ ...x, outs: [...x.outs] })), scenarios: [{ p: 0.5, side: 0, drop: [] }, { p: 0.5, side: 1, drop: [] }] });
    return { dist: out, pool: WEIGHTED_POOL };
  };
  const desecrateOutcomes = !twin ? desecrateOutcomesTs : (
    s: McState, boss: DesecrationBossOmen, constrainTo?: 'prefix' | 'suffix',
  ): { readonly dist: Dist; readonly pool: number } => {
    const d = desecrateOutcomesTs(s, boss, constrainTo);
    checkShadow('boss bone', () => `${JSON.stringify(s)} ${boss} ${constrainTo ?? ''}`, d.dist,
      twin().dist(OP_BOSS, s, cur(), bossCode(boss), sideCode(constrainTo), 0), `#pool=${d.pool}\n${offerText(offerAtoms.get(d.dist))}`);
    return d;
  };

  /** The sets a side's held junk can be, by all they depend on, each with the places in the side's list its families take out. */
  const heldMemo = new Map<string, readonly { p: number; drop: number[] }[]>();
  /** Every mod a position names: never junk. */
  const listModIds = new Set(list.flatMap((t) => t.mods.map((m) => m.mod.id)));
  /**
   * The UNTARGETED desecration — no boss omen: one side's three offers, one of them desecrated for certain and each other
   * 8% of the time, the rest ordinary mods by weight (bone.ts). A Sinistral/Dextral Necromancy omen settles the side.
   *
   * This is the ONLY desecration an armour base can perform, since the boss omens are "Weapon or
   * Jewellery" only. On a weapon it sits alongside them as the cheap, long-odds alternative — and it
   * is what keeps a desecrated target reachable for a player who has excluded every omen.
   *
   * A mod nobody asked for becomes ordinary junk on its side whichever pool it came from, and the bone's mod carries the
   * flag. Once on the item it occupies the same slot, blocks the same family, and is removed by the
   * same currencies.
   *
   * What it returns is where one of the three offers taken at random lands; what the player keeps is worked out from the
   * candidate mods left beside it (`offerAtoms`, markovOffer.ts).
   *
   * `altered`: an Altered Collarbone, whose ordinary mods include the base's otherworldly ones (`pools.altered`)
   * at their own weight. Every other bone leaves them out, and never lands a position that is one.
   * `floor` is the bone's grade: 0 for a Preserved bone, which has no minimum modifier level, and
   * ANCIENT_BONE_FLOOR for an Ancient one. Every desecrated mod in the data is ilvl 65, so only the
   * normal pool feels it. See desecrationBoneFor.
   */
  const desecrateAnyOutcomesTs = (s: McState, constrainTo?: 'prefix' | 'suffix', floor = 0, altered = false): Dist => {
    const out: Dist = new Map();
    if (!desecratable || hasDesecrated(s)) return out; // an item holds at most one desecrated mod
    const occ = poolMemo.occupied(s.present, s.blocked);
    const atoms: { m: number; side: number; carved: boolean; outs: Dist }[] = [];
    /** A mod the bone can offer; one with no weight here is none. Its place in `atoms`. */
    const atom = (mod: Mod, sd: 'prefix' | 'suffix', w: number, fill: (d: Dist, w: number) => void): number => {
      const carved = mod.source === 'desecrated';
      const outs: Dist = new Map();
      const m = !(w > 0) ? 0 : carved ? 1 : w;
      if (m > 0) fill(outs, w);
      atoms.push({ m, side: sd === 'prefix' ? 0 : 1, carved, outs });
      return atoms.length - 1;
    };
    const scenarios: OfferScenario[] = [];
    const offering: { side: number; sets: readonly { p: number; drop: readonly number[] }[] }[] = [];
    for (const sd of ['prefix', 'suffix'] as const) {
      if ((constrainTo !== undefined && constrainTo !== sd) || !(sd === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s))) continue;
      const first = atoms.length;
      const wanted = new Set<string>();
      for (let i = 0; i < n; i++) {
        if (has(s.present, i) || has(s.blocked, i)) continue; // family already occupied
        const t = list[i]!;
        if (t.type !== sd) continue;
        const src = representative(t).source;
        if (src !== 'normal' && src !== 'desecrated') continue; // essence-only mods are in neither pool
        if (t.mods.some((m) => m.mod.bone === 'altered') && !altered) continue; // only an Altered Collarbone draws one
        if (excluded(representative(t), occ)) continue;
        for (const m of t.mods) wanted.add(m.mod.id);
        for (const m of sameSide[i] ?? []) wanted.add(m.id);
        const hit = encodeState(s.present | bit(i), s.blocked, s.jp, s.js, flagTarget(i), s.rarity, s.extra ?? 0, s.lo ?? 0);
        const blockedKey = (lo: LowCode): StateKey => encodeState(s.present, s.blocked | bit(i), s.jp, s.js, flagTarget(i), s.rarity, s.extra ?? 0, lo);
        for (const m of t.mods) {
          const good = modTierWeight(m.mod, floor, level, m.minIndex);
          atom(m.mod, sd, modTierWeight(m.mod, floor, level, 0), (d, all) => {
            if (good > 0) addTo(d, hit, good / all);
            if (all - good > 0) blockedLands(d, blockedKey, s.lo ?? 0, i, (all - good) / all, modOffShares(m.mod, 0, m.minIndex, floor));
          });
        }
        for (const m of sameSide[i] ?? []) {
          if (!drawsSibling(m, true, altered)) continue;
          atom(m, sd, modTierWeight(m, floor, level), (d) => { blockedLands(d, blockedKey, s.lo ?? 0, i, 1, modOffShares(m, 0, m.tiers.length, floor)); });
        }
      }
      // The junk the side can land: its pool's mods that are no position nor a position's sibling. The junk
      // already on this side took its families out of the pool, which the state cannot name. Where few
      // enough sets of families could be held (`OFFER_SCENARIOS`), each is its own
      // scenario — those mods gone, the set as likely as an ordinary roll drawing it (`heldSets`); past that,
      // the side is read by a few of its sets, weighed to stand for the rest (`heldFew`).
      const claimed = atoms.slice(first).reduce((x, a) => x + (a.carved ? 0 : a.m), 0);
      const firstJunk = atoms.length;
      // What the junk already held could be: a NORMAL mod only — an item holds one desecrated mod and a
      // bone is played only on an item with none — as likely as an ordinary roll lands it (`prior`).
      const prior: number[] = [];
      // By FAMILY, not by mod: a junk mod takes every mod of its family out, the desecrated ones too (`familyKey`). Until
      // 2026-12-28 it took out only itself, so a body armour of all three attributes, six of whose prefixes are one
      // family, still counted five of them in the offer. `family[j]` is mod j's, an index into `prior`.
      const family: number[] = [];
      const seen = new Map<string, number>();
      const fams: ReadonlySet<string>[] = [];
      const of = sd === 'prefix' ? 'prefixes' : 'suffixes';
      const normal = new Set(pools.normal[of]);
      const lands = junkLandKeys(s, sd);
      for (const id of [...pools.normal[of], ...pools.desecrated[of], ...(altered ? pools.altered?.[of] ?? [] : [])]) {
        const mod = data.mods.get(id);
        if (!mod || wanted.has(id) || listModIds.has(id) || excluded(mod, occ)) continue;
        const w = modTierWeight(mod, floor, level);
        if (!(w > 0)) continue;
        const key = params.junkFamilies ? familyKey(mod) : id;
        let f = seen.get(key);
        if (f === undefined) { f = prior.length; seen.set(key, f); prior.push(0); fams.push(new Set([key, ...(params.junkFamilies ? familiesOf(mod) : [])])); }
        atom(mod, sd, w, (d) => { junkLandsAt(d, lands, 1, boneShares(sd, floor, id)); });
        family.push(f);
        if (normal.has(id)) prior[f] = prior[f]! + modTierWeight(mod, 0, level);
      }
      if (!atoms.slice(first).some((a) => a.m > 0)) continue; // nothing of this side to offer: the bone is never of it
      const could = prior.filter((x) => x > 0).length;
      const held = Math.max(0, Math.min(could, prior.length - 1, sd === 'prefix' ? s.jp : s.js));
      let sets: readonly { p: number; drop: number[] }[] = [{ p: 1, drop: [] }];
      if (held > 0) {
        const hk = `${sd}|${held}|${floor}|${altered ? 1 : 0}|${(s.present | s.blocked) >>> 0}`;
        const kept = heldMemo.get(hk);
        if (kept) sets = kept;
        else {
          // Over the families that could be held. A held junk mod takes out every mod sharing a family with it, not only those of
          // the very same ones: Intelligence shuts out the desecrated Strength and Intelligence too (until 2026-12-30 it did not).
          const may = prior.map((x, j) => (x > 0 ? j : -1)).filter((j) => j >= 0);
          const shuts = may.map((j) => family.map((_, x) => x).filter((x) => [...fams[family[x]!]!].some((f) => fams[j]!.has(f))));
          const all = heldSets(may.map((j) => prior[j]!), held).map((x) => ({ p: x.p, drop: [...new Set(x.drop.flatMap((j) => shuts[j]!))].sort((a, b) => a - b) }));
          sets = choose(could, held) <= OFFER_SCENARIOS ? all
            : heldFewBy(all, all.map((x) => x.drop.filter((j) => atoms[firstJunk + j]!.carved).length),
              all.map((x) => shownBeside(family.flatMap((_, j) => { const a = atoms[firstJunk + j]!; return a.carved || x.drop.includes(j) ? [] : [a.m]; }), claimed)), HELD_FEW);
          heldMemo.set(hk, sets);
        }
      }
      offering.push({ side: sd === 'prefix' ? 0 : 1, sets: sets.map((x) => ({ p: x.p, drop: x.drop.map((j) => firstJunk + j) })) });
    }
    // Where one of the three taken at random lands: each side as likely, each atom by how often it is that offer (an
    // ordinary one by its weight, as if first drawn).
    const share = new Float64Array(atoms.length);
    for (const { side, sets } of offering) {
      let left = 0;
      const live = sets.map((x) => {
        const on = atoms.map((a, j) => a.side === side && a.m > 0 && !x.drop.includes(j));
        const any = on.includes(true);
        if (any) left += x.p;
        return any ? on : undefined;
      });
      sets.forEach((x, k) => {
        const on = live[k];
        if (!on) return; // junk that takes everything out leaves nothing to reveal: the hands are those of the rest
        const p = x.p / left / offering.length;
        scenarios.push({ p, side, drop: x.drop });
        let mass = 0, carved = 0, plain = 0;
        atoms.forEach((a, j) => { if (on[j]) { if (a.carved) carved++; else { plain++; mass += a.m; } } });
        const c = carvedCounts(carved, plain);
        const hand = Math.min(3, carved + plain);
        const bone = (c[1] + 2 * c[2] + 3 * c[3]) / hand;
        atoms.forEach((a, j) => { if (on[j]) share[j] = share[j]! + p * (a.carved ? bone / carved : (1 - bone) * a.m / mass); });
      });
    }
    atoms.forEach((a, j) => { if (share[j]! > 0) for (const [k, f] of a.outs) addTo(out, k, share[j]! * f); });
    if (out.size > 0) offerAtoms.set(out, { atoms: atoms.map((a, j) => (share[j]! > 0 ? { ...a, outs: [...a.outs] } : { ...a, m: 0, outs: [] })), scenarios });
    return out;
  };
  const desecrateAnyOutcomes = !twin ? desecrateAnyOutcomesTs : (s: McState, constrainTo?: 'prefix' | 'suffix', floor = 0, altered = false): Dist => {
    const d = desecrateAnyOutcomesTs(s, constrainTo, floor, altered);
    checkShadow('bone', () => `${JSON.stringify(s)} ${constrainTo ?? ''} floor ${floor} ${altered}`, d,
      twin().dist(OP_BONE, s, cur(), sideCode(constrainTo), floor, altered ? 1 : 0), offerText(offerAtoms.get(d)));
    return d;
  };

  // ── Perfect Essence ────────────────────────────────────────────────────────────────────────────
  // Forces its own mod on while eating one existing mod at random — so the removal half is exactly the
  // uniform draw removeOutcomes already computes (perfectEssenceProbability's 1/(pf+sf), 1/pf and 1/sf
  // branches are the same formulas), and the add half is deterministic. On an empty item there is
  // nothing to eat, so it simply adds (P=1), matching plan.ts's empty-item branch.
  //
  // The add needs room on its own side once the removal is done. When that side is FULL the game takes the mod from it,
  // each as likely as the next, whatever the other side holds (the maintainer, tried in game 2026-12-31: a prefix essence
  // on three prefixes and a suffix replaced a prefix). Under the other side's Crystallisation omen it can't make room, so
  // that isn't offered, nor is a full side with only fractured mods. The same rule as the simulator's
  // (`perfectEssenceProbability`). A liquid emotion is this move too, its text being the same ("Removes a random modifier").
  /** The other modifiers the essence behind each position can give (`essenceRivals`), as positions: all are on the list. */
  const rivalsOf = list.map((t) => {
    const ids = new Set(essenceRivals(data, pools.essence, representative(t)).map((m) => m.id));
    return ids.size === 0 ? 0 : list.reduce((m, x, j) => (ids.has(representative(x).id) ? m | bit(j) : m), 0);
  });
  /** Where position `i`'s essence can land on an item holding `mask`: itself, and each other attribute not on it already. */
  const essenceLands = (i: number, mask: number): number[] => {
    const out = [i];
    if (rivalsOf[i] === 0) return out;
    for (let j = 0; j < n; j++) if (has(rivalsOf[i]!, j) && !has(mask, j) && !excluded(representative(list[j]!), poolMemo.occupied(mask, 0))) out.push(j);
    return out;
  };
  /** Whether the level bought for `i` is good enough for every other attribute the craft wants too: that one's own essence buys more. */
  const essenceFitsAll = (i: number, tierIndex: number): boolean =>
    !list.some((t, j) => has(rivalsOf[i]!, j) && !t.obstacle && t.mods[0]!.minIndex > tierIndex);
  const perfectEssenceOutcomesTs = (s: McState, i: number, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    const t = list[i]!;
    if (has(s.present, i) || has(s.blocked, i)) return out;
    // Its family is on the item, in another position's mod (the rolled one it stands in for). What the essence does when
    // that is the very mod it would take off is not traced, so it isn't offered.
    if (excluded(representative(t), poolMemo.occupied(s.present, s.blocked))) return out;
    // The game refuses it on an item holding its crafted modifier, even one the removal is sure to take (the maintainer, 2026-12-31).
    if (craftedFull(s)) return out;
    // Item-level gate, the mirror of plan.ts's: a perfect essence's one tier carries its modifier level
    // (72 for the Perfect Essences, each line's own for Hysteria and the other corrupted essences).
    const perfTier = representative(t).tiers[0];
    if (perfTier === undefined || perfTier.ilvl > level) return out;
    const sideOpen = t.type === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s);
    const removals = removeOutcomes(s, constrainTo ?? (sideOpen ? undefined : t.type));
    if (removals.size === 0) {
      // Nothing removable: only legal when the item is genuinely empty, which is the deterministic add.
      const empty = s.present === 0 && s.blocked === 0 && s.jp === 0 && s.js === 0 && s.flagged === FLAG_NONE;
      if (empty) for (const j of essenceLands(i, 0)) addTo(out, encodeState(bit(j), 0, 0, 0, FLAG_NONE, s.rarity), 1 / essenceLands(i, 0).length);
      return out;
    }
    // The essence's own mod is never flagged; the removal half may well have cleared a flag, which
    // `removeOutcomes` has already recorded in each mid-state.
    for (const [midKey, p] of removals) {
      const mid = decodeState(midKey);
      // This removal leaves the add no room (the other side's omen on a full side).
      if (!sideOpen && !(t.type === 'prefix' ? prefixOpenIn(mid) : suffixOpenIn(mid))) return new Map();
      const gives = essenceLands(i, mid.present | mid.blocked);
      for (const j of gives) {
        addTo(out, encodeState(mid.present | bit(j), mid.blocked, mid.jp, mid.js, mid.flagged, s.rarity, mid.extra ?? 0, mid.lo ?? 0), p / gives.length);
      }
    }
    return out;
  };
  const perfectEssenceOutcomes = !twin ? perfectEssenceOutcomesTs : (s: McState, i: number, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const d = perfectEssenceOutcomesTs(s, i, constrainTo);
    checkShadow('perfect essence', () => `${JSON.stringify(s)} ${i} ${constrainTo ?? ''}`, d, twin().dist(OP_PERFECT_ESSENCE, s, cur(), i, sideCode(constrainTo), 0));
    return d;
  };
  /**
   * A REGULAR Essence: forces its mod on and converts the item Magic → Rare, removing nothing.
   *
   * The mirror of `essenceForcedProbability` (packages/engine/src/probability.ts), condition for
   * condition, because the two planners must agree on when a step is legal as well as what it costs —
   * that is the D8 lesson. One outcome at P=1, except for the Essence of the Infinite, which picks an attribute
   * (`essenceLands`).
   *
   * The side-room check is against the RARE cap, not the Magic one, exactly as a Regal's is: the
   * essence converts as it adds, so the slot it needs is a slot on the item it produces. Checking the
   * Magic cap would refuse a legal essence on a 1-prefix Magic item.
   *
   * WHICH LEVEL is not this function's choice — see `essenceTargets` below.
   */
  const essenceOutcomesTs = (s: McState, i: number, tierIndex: number): Dist => {
    const out: Dist = new Map();
    if (s.rarity !== 'magic') return out;              // a regular Essence needs a Magic item
    if (craftedFull(s)) return out;                    // the item's crafted modifier is taken
    const t = list[i]!;
    if (has(s.present, i) || has(s.blocked, i)) return out;  // its family is already occupied
    const mod = representative(t);
    const occ = poolMemo.occupied(s.present, s.blocked);
    if (excluded(mod, occ)) return out;                // defensive (validated distinct upstream)
    const open = t.type === 'prefix' ? prefixOpenIn(s, 'rare') : suffixOpenIn(s, 'rare');
    if (!open) return out;
    const tier = mod.tiers[tierIndex];
    if (tier === undefined || tier.ilvl > level) return out;  // the level outranks the item
    if (!essenceFitsAll(i, tierIndex)) return out;
    const gives = essenceLands(i, s.present | s.blocked);
    for (const j of gives) addTo(out, encodeState(s.present | bit(j), s.blocked, s.jp, s.js, s.flagged, 'rare', s.extra ?? 0, s.lo ?? 0), 1 / gives.length);
    return out;
  };
  const essenceOutcomes = !twin ? essenceOutcomesTs : (s: McState, i: number, tierIndex: number): Dist => {
    const d = essenceOutcomesTs(s, i, tierIndex);
    checkShadow('essence', () => `${JSON.stringify(s)} ${i} ${tierIndex}`, d, twin().dist(OP_ESSENCE, s, cur(), i, 0, 0));
    return d;
  };

  /**
   * The essence targets, and the level each one is bought at.
   *
   * `cheapestEssenceLevel` (cost.ts) makes the choice, and BOTH planners call it — which is what keeps
   * them from pricing the same step two ways, the failure that produced the D8 desecration bug.
   *
   * It used to be `clamp(minTierIndex)` here and in optimize.ts, mirrored on purpose. That agreed, but
   * agreed on the wrong number: the sheet is not monotone in level (Essence of Abrasion runs Lesser
   * 116ex, Normal 107ex, Greater 0.81ex), and every level at or above `minIndex` satisfies the target
   * while rolling better stats. Fixed once, in the place they share.
   */
  const essenceTargets = list.map((t, i) => {
    const mod = representative(t);
    if (mod.source !== 'essence' || t.obstacle) return undefined;
    const tierIndex = cheapestEssenceLevel(prices, mod, t.mods[0]!.minIndex, level, policy);
    return { i, tierIndex, level: essenceLevelOf(mod.tiers[tierIndex]?.name), target: mod.id };
  }).filter((e) => e !== undefined);

  // Always singleton positions: a Perfect Essence FORCES its mod at its own price, so two of them are
  // a choice rather than a union and `mergeKey` keeps them apart (see markovSymmetry.ts).
  /**
   * Potent Liquid Contempt on a jewel: removes a random mod, then adds one of two crafted mods, 50/50 (the
   * maintainer, 2026-11-15) — the prefix "+1 Suffix Modifier allowed" or the suffix "+1 Prefix Modifier
   * allowed". Where only one side has room after the removal, that one. A jewel holds one at a time here.
   */
  const contemptOutcomesTs = (s: McState): Dist => {
    const out: Dist = new Map();
    if (s.extra || s.rarity !== 'rare') return out;
    for (const [midKey, p] of removeOutcomes(s)) {
      const mid = decodeState(midKey);
      const fits: Extra[] = [];
      if (prefixOpenIn(mid)) fits.push(1);
      if (suffixOpenIn(mid)) fits.push(2);
      // No room on either side (none is met since the "+1" mod comes fractured): the removal
      // stands alone, as a Chaos Orb's does when nothing can roll — the chance is never dropped.
      if (fits.length === 0) { addTo(out, midKey, p); continue; }
      for (const e of fits) addTo(out, encodeState(mid.present, mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, e, mid.lo ?? 0), p / fits.length);
    }
    return out;
  };
  const contemptOutcomes = !twin ? contemptOutcomesTs : (s: McState): Dist => {
    const d = contemptOutcomesTs(s);
    checkShadow('contempt', () => JSON.stringify(s), d, twin().dist(OP_CONTEMPT, s, cur(), 0, 0, 0));
    return d;
  };

  // A crafted-only mod an emotion places is that emotion's move (below), never a Perfect Essence of its own.
  const perfectTargets = list.map((t, i) => (!t.obstacle && representative(t).source === 'perfect_essence'
    && params.emotions?.[representative(t).id] === undefined ? i : -1)).filter((i) => i >= 0);
  /** Positions a liquid emotion can force (jewels only): played as a Perfect Essence, named for the emotion. */
  const paired = new Set((params.pairs ?? []).flatMap((p) => [p.prefix, p.suffix]));
  const emotionTargets = params.emotions
    ? list.map((t, i) => ({ i, id: representative(t).id, obstacle: t.obstacle })).filter(({ id, obstacle }) => !obstacle && params.emotions![id] !== undefined && !paired.has(id))
    : [];
  /** Each paired emotion with the target positions it can land (-1: a mod nobody asked for). */
  const pairMoves = (params.pairs ?? []).map((p) => ({
    ...p,
    ip: list.findIndex((t) => representative(t).id === p.prefix),
    is: list.findIndex((t) => representative(t).id === p.suffix),
  })).filter((p) => [p.ip, p.is].some((i) => i >= 0 && !list[i]!.obstacle));
  /**
   * Potent Liquid Ferocity on a jewel (the maintainer, 2026-11-16): removes a random mod, then adds the
   * prefix "increased Effect of Suffixes" or the suffix "increased Effect of Prefixes", 50/50 between the
   * sides with room after the removal, the removal alone when neither has. A crafted mod, so only while
   * the item holds none; the one landed is the crafted target (3 + i) or the unwanted crafted mod (-1, -2).
   */
  const pairOutcomesTs = (s: McState, ip: number, is: number): Dist => {
    const out: Dist = new Map();
    if (s.extra || s.rarity !== 'rare') return out;
    for (const [midKey, p] of removeOutcomes(s)) {
      const mid = decodeState(midKey);
      // The two share a family: while either sits on the item (or another of the family blocks it),
      // neither can land. (The one nobody asked for is usually tracked as an obstacle position.)
      const held = mid.present | mid.blocked;
      const taken = (ip >= 0 && has(held, ip)) || (is >= 0 && has(held, is));
      const fits: ('prefix' | 'suffix')[] = [];
      if (!taken && prefixOpenIn(mid)) fits.push('prefix');
      if (!taken && suffixOpenIn(mid)) fits.push('suffix');
      if (fits.length === 0) { addTo(out, midKey, p); continue; }
      for (const sd of fits) {
        const i = sd === 'prefix' ? ip : is;
        const key = i >= 0
          ? encodeState(mid.present | bit(i), mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, 3 + i, mid.lo ?? 0)
          : encodeState(mid.present, mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, sd === 'prefix' ? -1 : -2, mid.lo ?? 0);
        addTo(out, key, p / fits.length);
      }
    }
    return out;
  };
  const pairOutcomes = !twin ? pairOutcomesTs : (s: McState, ip: number, is: number): Dist => {
    const d = pairOutcomesTs(s, ip, is);
    checkShadow('pair', () => `${JSON.stringify(s)} ${ip} ${is}`, d, twin().dist(OP_PAIR, s, cur(), ip >>> 0, is >>> 0, 0));
    return d;
  };
  const crystallisationOk = (sd: 'prefix' | 'suffix'): boolean =>
    omenOk(sd === 'prefix' ? 'OmenofSinistralCrystallisation' : 'OmenofDextralCrystallisation');
  /** Whether the item's one crafted modifier is taken: an essence target on it, or a jewel's crafted mod. */
  const essencePositions = list.map((t, i) => (isEssenceMod(representative(t)) ? i : -1)).filter((i) => i >= 0);
  const craftedOn = (s: McState): boolean => Boolean(s.extra) || essencePositions.some((i) => has(s.present, i));
  /**
   * Whether the item already holds `craftedCap` crafted modifiers — always false without one, so a craft
   * whose crafted targets all fit at once keeps exactly the action space it had. An `extra` of 3 + i is
   * a crafted TARGET, already counted by its position; any other non-zero `extra` is one more.
   */
  const craftedFull = (s: McState): boolean => {
    if (params.craftedCap === undefined) return false;
    let held = s.extra && s.extra < 3 ? 1 : 0;
    for (const i of essencePositions) if (has(s.present, i)) held++;
    return held >= params.craftedCap;
  };
  /**
   * Essence of the Abyss: a Perfect Essence's removal, then the Mark (`McState.mark`) on what is left. Empty on an item
   * holding a desecrated modifier, even one the removal is sure to take: the game refuses the essence there (the
   * maintainer, 2026-12-31). Empty too on an item holding a crafted modifier, for the same reason.
   */
  const markOutcomesTs = (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    if (hasDesecrated(s) || craftedOn(s)) return out;
    const removals = removeOutcomes(s, constrainTo);
    if (removals.size === 0) {
      const empty = s.present === 0 && s.blocked === 0 && s.jp === 0 && s.js === 0;
      if (empty) addTo(out, withMark(encodeState(0, 0, 0, 0, FLAG_NONE, s.rarity, s.extra ?? 0, s.lo ?? 0)), 1);
      return out;
    }
    for (const [k, p] of removals) addTo(out, withMark(k), p);
    return out;
  };
  const markOutcomes = !twin ? markOutcomesTs : (s: McState, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const d = markOutcomesTs(s, constrainTo);
    checkShadow('mark', () => `${JSON.stringify(s)} ${constrainTo ?? ''}`, d, twin().dist(OP_MARK, s, cur(), sideCode(constrainTo), 0, 0));
    return d;
  };

  /**
   * Two actions with the same outcome distribution are the SAME MOVE at two prices, and the dearer one
   * can never be worth playing: value is `(cost + Σ p·V)/(1 − pStay)`, which with the distribution held
   * fixed is monotone in cost. So the solver need only ever see the cheapest spelling of each
   * distribution — every sweep of both phases, and every policy-improvement round, then costs less.
   *
   * The redundancy is not a corner case; measured on real 0.5.0 crafts it is 23-31% of every action the
   * solver evaluates, from four independent causes:
   *
   *   • A SIDE OMEN that constrains nothing. `addOutcomes` uses `constrainTo` only to close the other
   *     side, so a Sinistral Exaltation is bit-identical to a plain one wherever the suffix side is
   *     already full — at 20-27x the price, since an omen costs that much more than the orb it wraps.
   *     (The opposite variant is already dropped by the empty-`dist` guard below, which is why it is
   *     the surviving one that duplicates.)
   *   • A STRENGTH that buys nothing. Greater/Perfect raise the minimum tier the roll can produce; on a
   *     high-ilvl base, or once the remaining addable mods all sit above the floor anyway, the
   *     distribution is unchanged and only the price moves.
   *   • A BOSS whose pool happens to be the whole legal pool — the case the desecrate block below has
   *     always noted, now acted on rather than merely tie-broken.
   *   • An OMEN OF LIGHT where the flagged mod is the only thing an Annulment could take, so making the
   *     removal certain makes no difference.
   *
   * Keeping the cheapest, first-pushed spelling reproduces today's policy EXACTLY rather than merely
   * costing the same: a strictly cheaper duplicate already had strictly lower value and already won the
   * argmin, and on equal cost the first survives, which is the order `bestAction`'s strict `<` already
   * resolved in. That is also the answer the player wants — the unomened action is pushed first
   * everywhere, so it is the one that survives: same odds, same cost, one fewer thing they must own.
   *
   * `isRestart` is part of the signature and MUST stay there. Phase A of the solve runs push-forward
   * only, so it skips restarts; an Annulment that empties a one-mod item lands on the start state with
   * P=1 exactly as a restart does, and folding those two together would leave phase A with no action at
   * all at that state — an Infinity where a real value belongs, and a different seed for phase B.
   *
   * The reroll is in it too: an Echoes-omened offer shares its plain twin's draw exactly and is worth
   * more, so should the two ever be offered side by side they are different moves.
   */
  /** Two 32-bit FNV-1a hashes of a weighted offer's mods and scenarios: tells two moves' offers apart in the fold. */
  const atomsHash = (x: OfferMods): string => {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const mix = (v: number): void => {
      const a = Math.floor(v * 4294967296) >>> 0, b = Math.floor(v) >>> 0;
      h1 = Math.imul(h1 ^ a, 16777619) >>> 0; h1 = Math.imul(h1 ^ b, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ (a ^ 0x9e3779b9), 2246822519) >>> 0; h2 = Math.imul(h2 ^ b, 3266489917) >>> 0;
    };
    const str = (k: string): void => { for (let i = 0; i < k.length; i++) mix(k.charCodeAt(i)); };
    for (const a of x.atoms) { mix(a.m); mix(a.side + (a.carved ? 2 : 0)); mix(a.outs.length); for (const [k, f] of a.outs) { str(k); mix(f); } }
    for (const sc of x.scenarios) { mix(sc.p); mix(sc.side); for (const d of sc.drop) mix(d); }
    return `${h1.toString(36)}${h2.toString(36)}`;
  };
  // A move's signature: equal for two moves the fold makes one. Compared in parts rather than spelt out
  // (`same`, in `pusher`), and the same comparison to the letter: `sameOutcomes` (markovFold.ts) reads the outcomes.
  //   `${action.currency === 'restart'}|${offer}|${reroll ? 1 : 0}|${pool}|`
  //   + [...dist].map(([k, p]) => `${k}=${p}`).sort().join(';') + (atoms ? `|${atomsHash(atoms)}` : '')
  // The four leading fields spell no `|` and the hash spells only [0-9a-z], so two signatures are equal exactly
  // when those fields are, the outcomes are (`sameOutcomes`), both or neither carry atoms, and their hashes are.
  const sameHead = (d: ActionDef, action: McAction, offer: number, reroll: boolean, pool: number): boolean =>
    (d.action.currency === 'restart') === (action.currency === 'restart') && `${d.offer ?? 1}` === `${offer}`
    && (d.reroll !== undefined) === reroll && `${d.pool ?? 0}` === `${pool}`;

  // The one place an action enters the space, so the one place exclusion has to hold. The `*Ok` gates
  // below also consult the policy, but only to avoid building distributions that would be thrown away
  // here — this is what makes the guarantee, not them.
  //
  // A factory rather than a plain function because the fold needs a second piece of per-state memory
  // alongside the action list, and the two must not drift apart: binding them together here means a
  // caller cannot hold one without the other, and `actionsOf` gets a `push` that reads exactly as it
  // did before the fold existed.
  const pusher = (acts: ActionDef[], want?: (a: McAction) => boolean) => {
    // Outcome signatures are compared only between moves whose cheap `foldBucket` agrees (equal signatures
    // always share one), so most moves never build theirs: building them was ~10% of a held Boots' solve.
    const seen = new Map<string, number[]>(); // fold bucket → the slots in `acts` it holds
    const hashes: (string | undefined)[] = []; // each slot's atoms hash, worked out when first compared
    const hashAt = (slot: number): string => {
      let h = hashes[slot];
      if (h === undefined) { h = atomsHash(acts[slot]!.atoms!); hashes[slot] = h; }
      return h;
    };
    // `outcomes` may be a function, called only for a move `want` asks for: a check of one plan's move
    // (markovCheckRoute.ts) works out that move's outcomes and no other's.
    return (action: McAction, outcomes: Dist | (() => Dist), offer?: number, reroll?: { readonly cost: number }, asked?: number): void => {
      if (want && !want(action)) return;
      const dist = typeof outcomes === 'function' ? outcomes() : outcomes;
      // A weighted offer reads its distinct draws from the mods `desecrateAnyOutcomes` left beside its
      // odds; one without them (none computed) stays independent, which errs dear.
      // One outcome is always kept, read either way: no atoms, so two bones landing it alike fold.
      const atoms = asked === WEIGHTED_POOL && dist.size > 1 ? offerAtoms.get(dist) : undefined;
      const pool = asked === WEIGHTED_POOL && !atoms ? undefined : asked;
      if (dist.size === 0) return;
      if (!allowsAction(policy, action)) return;
      // Unpriced is UNAVAILABLE, never free (`stepIsPriced`) — the same test the step planners apply.
      // This is what gates the boss omens, which had no price gate of their own (TODO 12d).
      if (action.currency !== 'restart' && !stepIsPriced(prices, pricedStepOf(action))) return;
      const cost = actionCostOf(prices, action);
      // The optional fields set one by one, in the order the spread of each into the literal set them: the same
      // move, without the throwaway objects the spreads built (this function allocated 2.9 GB on a 3-mod Boots, then
      // 1.4 GB, 2026-12-12).
      const def: { -readonly [K in keyof ActionDef]: ActionDef[K] } = { action, cost, dist };
      if (offer !== undefined) def.offer = offer;
      if (reroll) def.reroll = reroll;
      if (pool !== undefined) def.pool = pool;
      if (atoms) def.atoms = atoms;
      const bucket = foldBucket(action, dist, offer ?? 1, reroll !== undefined, pool ?? 0);
      const slots = seen.get(bucket);
      if (slots === undefined) seen.set(bucket, [acts.length]);
      else {
        let hash: string | undefined; // this move's atoms hash, worked out at most once
        const same = (j: number): boolean => {
          const d = acts[j]!;
          if (!sameHead(d, action, offer ?? 1, reroll !== undefined, pool ?? 0) || !sameOutcomes(d.dist, dist)) return false;
          if ((d.atoms === undefined) !== (atoms === undefined)) return false;
          return atoms === undefined || hashAt(j) === (hash ??= atomsHash(atoms));
        };
        // Slots hold distinct signatures (a match folds), so at most one matches: the one `seen` used to map it to.
        const at = slots.find(same);
        // Replace IN PLACE rather than appending, so the survivor keeps the earlier slot and the solver
        // still sees the push order the tie-breaks above rely on. Its signature is unchanged: it is the same.
        if (at !== undefined) {
          if (cost < acts[at]!.cost) acts[at] = def;
          return;
        }
        slots.push(acts.length);
        if (hash !== undefined) hashes[acts.length] = hash;
      }
      acts.push(def);
    };
  };

  /** Strengths this add currency can be bought at: base always, the rest only if priced and allowed. */
  const strengthsFor = (c: 'transmute' | 'augment' | 'regal'): ExaltStrength[] =>
    (['base', 'greater', 'perfect'] as const)
      .filter((st) => st === 'base' || prices.currency[addPriceKey(c, st)] !== undefined)
      .filter((st) => notExcluded(addPriceKey(c, st)));

  const heldMark = params.heldMark ?? -1;
  /** Every bone a full item can take, by its number (`McState.pend`): how it is spelt, and its draw once a mod is off. */
  const fullBones: { readonly action: DesecrateAction; readonly draw: (m: McState) => { readonly dist: Dist; readonly pool: number } }[] = [];
  if (desecratable) {
    const sides = ([undefined, 'prefix', 'suffix'] as const).filter((sd) => sd === undefined || necromancyOk(sd));
    for (const grade of bonesOffered) for (const sd of sides) {
      fullBones.push({ action: { currency: 'desecrate', ...grade, ...(sd ? { side: sd } : {}) },
        draw: (m) => ({ dist: desecrateAnyOutcomes(m, sd, grade.ancient ? ANCIENT_BONE_FLOOR : 0, grade.altered === true), pool: WEIGHTED_POOL }) });
    }
    if (bossTargetable) for (const boss of ['blackblooded', 'liege', 'sovereign'] as const) {
      if (bossesWanted.has(boss)) for (const sd of sides) {
        fullBones.push({ action: { currency: 'desecrate', ...plain, boss, ...(sd ? { side: sd } : {}) }, draw: (m) => desecrateOutcomes(m, boss, sd) });
      }
    }
  }

  /**
   * `twin`: the same state's actions without the lock, when the caller has them. A move that removes
   * nothing (an Exalt, a Desecration) lands exactly where it does without the lock, with the lock kept —
   * so its outcomes are the twin's, relabelled, and are copied rather than worked out again. Every move
   * that removes a mod is built afresh, since the lock changes what it can take.
   */
  const actionsOf = (s: McState, twin?: readonly ActionDef[], want?: (a: McAction) => boolean): ActionDef[] => {
    const acts: ActionDef[] = [];
    const push = pusher(acts, want);
    curFrac = s.frac ?? FRAC_NONE;
    curUnknown = s.unknown === true;
    // (Not with Whittling only after the fracture: the twin's successors read levels this state does not.)
    const twinOf = twin && curFrac !== FRAC_NONE && !afterFracture ? new Map(twin.map((d) => [JSON.stringify(d.action), d])) : undefined;
    const locked = (action: McAction, compute: () => Dist): Dist => {
      const d = twinOf?.get(JSON.stringify(action)) ?? twinOf?.get(JSON.stringify({ ...action, echoes: true }));
      if (!d) return compute();
      const out: Dist = new Map();
      for (const [k, p] of d.dist) out.set(withFrac(k, curFrac), p);
      if (d.atoms) offerAtoms.set(out, { atoms: d.atoms.atoms.map((x) => ({ ...x, outs: x.outs.map(([k, f]) => [withFrac(k, curFrac), f] as const) })), scenarios: d.atoms.scenarios });
      return out;
    };
    /**
     * Every bone this state can play. `onMark`: the item holds a Mark of the Abyssal Lord and `s` is the item
     * without it — the bone takes the Mark off and draws on what is left, at `abyssMarkFloor` or the bone's
     * own floor if that is higher (markovAbyss.ts). A boss draw is count-uniform over carved modifiers and
     * reads no floor, as an Ancient bone's does not. No side is named on a Mark: the game refuses the
     * Necromancy omen (markovAbyss.ts).
     */
    const bones = (s: McState, onMark: boolean): void => {
      const markOf = onMark ? { mark: true as const } : {};
      const sideOk = (sd: 'prefix' | 'suffix'): boolean => !onMark && necromancyOk(sd);
      // The untargeted draw is always available: it needs no omen, so nothing about the base or the
      // player's omen stock can gate it. On armour it is the ONLY desecration (see
      // desecrateAnyOutcomes); everywhere else it is the cheap alternative to a boss omen.
      //
      // It is pushed FIRST deliberately, and that ordering is now load-bearing rather than a tie-break.
      // Two of these used to be the same draw — whenever the boss's pool happens to be the whole legal
      // pool — and `pusher` folded the later spelling into the earlier one. Since 2026-11-17 they are
      // not: a boss draw carries `pool` (its three offers are distinct mods), the plain weighted draw is
      // modelled as three independent draws, and the signature tells them apart. Pushing the plain draw
      // first still decides ties in its favour (`bestAction`'s strict `<`).
      //
      // Where the player has an Omen of Abyssal Echoes every draw is offered WITH it, and not also
      // without: the omen is spent only if they reroll, and they are free not to, so the omened draw is
      // worth at least the plain one in every state. Offering both would double the work for nothing.
      // Where the reroll is never worth taking, the solve publishes the step as the plain draw it then
      // is (`published` in markovFromItem.ts).
      // `pool`: the offer's three mods are distinct, of that many (a boss draw), or by weight with each
      // outcome's class beside it (`WEIGHTED_POOL`, a bone with no boss omen). See ActionDef.pool.
      const offerDraw = (action: DesecrateAction, dist: Dist | (() => Dist), pool?: number): void => {
        if (echoesOk) push({ ...action, echoes: true }, dist, DESECRATION_OFFER_COUNT, { cost: echoesPrice }, pool);
        else push(action, dist, DESECRATION_OFFER_COUNT, undefined, pool);
      };
      const bossDraw = (action: DesecrateAction, d: () => { readonly dist: Dist; readonly pool: number }): void => {
        // Its pool is part of what is worked out, so a move nobody asked for is passed over first.
        if (want && !want(echoesOk ? { ...action, echoes: true } : action)) return;
        const o = d();
        offerDraw(action, o.dist, o.pool);
      };
      // Preserved first, then Ancient: where the floor changes nothing (every outcome of the draw already
      // at ilvl 40 or above) the two draws are identical, and the fold keeps the cheaper bone.
      for (const grade of bonesOffered) {
        const floor = Math.max(grade.ancient ? ANCIENT_BONE_FLOOR : 0, onMark ? abyssMarkFloor(level) : 0);
        const any: DesecrateAction = { currency: 'desecrate', ...grade, ...markOf };
        const alt = grade.altered === true;
        offerDraw(any, () => locked(any, () => desecrateAnyOutcomes(s, undefined, floor, alt)), WEIGHTED_POOL);
        for (const sd of ['prefix', 'suffix'] as const) {
          if (sideOk(sd)) {
            const sided: DesecrateAction = { currency: 'desecrate', ...grade, side: sd, ...markOf };
            offerDraw(sided, () => locked(sided, () => desecrateAnyOutcomes(s, sd, floor, alt)), WEIGHTED_POOL);
          }
        }
      }
      // Boss targeting is "Weapon or Jewellery" only — offering it on armour would plan a step the
      // game refuses. Preserved bones only: a boss draw is count-uniform over carved mods, all ilvl 65,
      // so an Ancient bone's floor cannot change it — the same odds for a dearer bone.
      if (bossTargetable) {
        for (const boss of ['blackblooded', 'liege', 'sovereign'] as const) {
          if (!bossesWanted.has(boss)) continue;
          bossDraw({ currency: 'desecrate', ...plain, boss, ...markOf }, () => desecrateOutcomes(s, boss));
          for (const sd of ['prefix', 'suffix'] as const) {
            if (sideOk(sd)) bossDraw({ currency: 'desecrate', ...plain, boss, side: sd, ...markOf }, () => desecrateOutcomes(s, boss, sd));
          }
        }
      }
    };

    // A marked item waits for its bone: nothing else is offered on it (bar starting over), which can only
    // make a plan dearer than the game allows, never cheaper. Its counts are the item's without the Mark.
    // Halfway through a bone on a full item (`McState.pend`): the bone lands on what the removal left.
    if (s.pend !== undefined) {
      const { mark: _m, pend, ...rest } = s;
      const bone = fullBones[pend]!;
      const action: DesecrateAction = { ...bone.action, ...(echoesOk ? { echoes: true as const } : {}), pend };
      if (want && !want(action)) return acts;
      const { dist, pool } = bone.draw(rest);
      push(action, dist, DESECRATION_OFFER_COUNT, echoesOk ? { cost: echoesPrice } : undefined, pool);
      return acts;
    }
    if (s.mark) {
      const { mark: _onIt, ...rest } = s;
      if (desecratable) bones(rest, true);
      if (restart) push({ currency: 'restart', cost: restart.cost }, restart.dist);
      return acts;
    }

    // ── Below Rare: the add-chain, and nothing else that needs a Rare item ────────────────────────
    // Transmute converts Normal→Magic, Regal converts Magic→Rare, and both add a mod as they do it —
    // which is why `addOutcomes` takes the rarity it lands in, not the one it started from. An Exalt,
    // a Chaos, a Desecration and a Perfect Essence all require a Rare item and are simply absent here;
    // that is the game's rule, enforced in plan.ts for the other planner and here for this one.
    if (s.rarity !== 'rare') {
      const chain: ('transmute' | 'augment' | 'regal')[] = s.rarity === 'normal' ? ['transmute'] : ['augment', 'regal'];
      for (const currency of chain) {
        const into: McRarity = currency === 'regal' ? 'rare' : 'magic';
        for (const strength of strengthsFor(currency)) {
          push({ currency, strength }, () => addOutcomes(s, CURRENCY_FLOOR[currency][strength], undefined, into));
        }
      }
      // An Orb of Alchemy takes a Normal or a Magic item (2026-12-26). Not one holding a fractured mod: whether that
      // one stays through it is not traced, and a Magic item can't be fractured (the orb needs four mods).
      if ((s.rarity === 'normal' || !anyFractured) && notExcluded('alchemy') && prices.currency['alchemy'] !== undefined) {
        push({ currency: 'alchemy' }, () => alchemyOutcomes(s));
      }
      // A regular Essence also converts Magic → Rare, forcing its mod instead of rolling one. It is
      // the ONLY way an essence-source target ever reaches the item, so without this the whole craft
      // is unreachable rather than merely expensive.
      for (const e of essenceTargets) {
        push({ currency: 'essence', target: e.target, tierIndex: e.tierIndex, level: e.level },
          () => essenceOutcomes(s, e.i, e.tierIndex));
      }
      // An Annulment works on a Magic item too. It is nearly always the wrong move there — 158.7ex to
      // undo a 0.18ex Transmute — but the policy should reach that conclusion from the prices rather
      // than from the action being hidden.
      for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
        push({ currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, () => removeOutcomes(s, constrainTo));
      }
      if (restart) push({ currency: 'restart', cost: restart.cost }, restart.dist);
      return acts;
    }

    const exaltSides: (undefined | 'prefix' | 'suffix')[] = [undefined];
    if (sinistralExaltOk) exaltSides.push('prefix');
    if (dextralExaltOk) exaltSides.push('suffix');
    for (const constrainTo of exaltSides) {
      for (const strength of strengths) {
        const action: McAction = { currency: 'exalt', strength, ...(constrainTo ? { side: constrainTo } : {}) };
        push(action, () => locked(action, () => addOutcomes(s, CURRENCY_FLOOR.exalt[strength], constrainTo)));
      }
    }
    if (greaterExaltOk && openSlots(s) >= 2) {
      for (const strength of strengths) {
        const action: McAction = { currency: 'exalt', strength, double: true };
        push(action, () => locked(action, () => twoAdds(s, CURRENCY_FLOOR.exalt[strength])));
      }
    }
    for (const { use, inner } of catalysing) {
      const as = (a: McAction): McAction => ({ ...a, catalyst: use }) as McAction;
      const plainExalt = (a: McAction): boolean => a.currency === 'exalt' && (!want || want(as(a)));
      for (const d of inner.actionsOf(s, undefined, plainExalt)) push(as(d.action), d.dist);
    }
    for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
      push({ currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, () => removeOutcomes(s, constrainTo));
    }
    if (lightOk) push({ currency: 'annul', light: true }, () => lightOutcomes(s));
    for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
      push({ currency: 'chaos', ...(constrainTo ? { side: constrainTo } : {}) }, () => chaosOutcomes(s, constrainTo));
    }
    // The Omen of Whittling, on a Chaos Orb of each strength the sheet sells (markovWhittle.ts says when).
    // A bone's mod on the item is read like any other: a target at its accepted level, junk by the bucket
    // of its own level (`flagLowOf`).
    //
    // A `blocked` position — an off-tier roll of a wanted family, or a sibling of it — is read by the
    // bucket of its own level (`blockedLowOf`). Where `lo` cannot carry those, no Whittled Chaos is
    // offered while one is on the item: it sits under its target's level by an amount nothing tracks, so
    // it may well be the lowest mod. Read as never the lowest, a held 5 of 6 T1 Wand's plan read 3,548,434
    // and played out at 6,397,790 ± 57,320 under the game's rules (2026-11-18).
    if (params.whittle && whittlingOk && (blockedK > 0 || s.blocked === 0)
      && !(afterFracture && (curFrac === FRAC_NONE || curUnknown))) {
      const worth = params.whittle.worth?.(s);
      for (const strength of chaosStrengths) {
        const action: McAction = { currency: 'chaos', whittle: true, ...(strength === 'base' ? {} : { strength }) };
        if (worth !== undefined && actionCostOf(prices, action) >= worth) continue;
        push(action, () => whittledChaosOutcomes(s, CURRENCY_FLOOR.exalt[strength]));
      }
    }
    // On an item still bearing the Mark it came with, a bone replaces that Mark (`heldMarkOf`), whatever else is full.
    const markOn = heldMark >= 0 && has(s.present, heldMark);
    if (desecratable && !markOn) bones(s, false);
    // A bone on a full item takes a random mod off first (the game's Desecration text): the whole item full, or with a
    // Necromancy omen the omen's side alone, the mod then coming off that side (the maintainer, 2026-12-26). A bone with
    // no omen while one side has room lands there instead, as `bones` has it.
    if (desecratable && !markOn && !hasDesecrated(s)) {
      const full = { prefix: !prefixOpenIn(s), suffix: !suffixOpenIn(s) };
      fullBones.forEach(({ action }, i) => {
        if (action.side ? !full[action.side] : !(full.prefix && full.suffix)) return;
        push({ ...action, over: i }, () => {
          const out: Dist = new Map();
          for (const [k, p] of removeOutcomes(s, action.side)) out.set(withPend(k, i), p);
          return out;
        });
      });
    }
    // (An orb can lock the Mark, and then no bone takes it.)
    if (desecratable && markOn && !has(lockedTargets(curFrac), heldMark)) bones({ ...s, present: s.present & ~bit(heldMark) }, true);
    // Essence of the Abyss: the removal a Perfect Essence makes (one side under a Crystallisation omen), and
    // the Mark goes on, for a bone to replace (markovAbyss.ts). `markOutcomes` is empty where no bone could follow.
    if (params.abyssMark && desecratable) {
      for (const sd of [undefined, 'prefix', 'suffix'] as const) {
        if (sd && !crystallisationOk(sd)) continue;
        push({ currency: 'perfect-essence', target: params.abyssMark, ...(sd ? { side: sd } : {}) }, () => markOutcomes(s, sd));
      }
    }
    for (const i of perfectTargets) {
      // A Mark the player asked for comes from the same essence, refused on the same items (`markOutcomes`).
      if (representative(list[i]!).family === ABYSS_MARK_FAMILY && hasDesecrated(s)) continue;
      const target = representative(list[i]!).id;
      push({ currency: 'perfect-essence', target }, () => perfectEssenceOutcomes(s, i));
      for (const sd of ['prefix', 'suffix'] as const) {
        if (crystallisationOk(sd)) {
          push({ currency: 'perfect-essence', target, side: sd }, () => perfectEssenceOutcomes(s, i, sd));
        }
      }
    }
    if (params.contempt && prices.currency[`essence:perfect:${CONTEMPT_TARGET}`] !== undefined) {
      push({ currency: 'perfect-essence', target: CONTEMPT_TARGET, via: params.contempt }, () => contemptOutcomes(s));
    }
    for (const { i, id } of emotionTargets) {
      // Only an emotion the sheet actually prices (`pricesForBase` writes its key): the generic Perfect
      // Essence fallback price must never stand in for one.
      if (prices.currency[`essence:perfect:${id}`] === undefined) continue;
      // An emotion's mod is CRAFTED: only while the item holds no crafted mod, and it marks the one it adds.
      if (s.extra) continue;
      push({ currency: 'perfect-essence', target: id, via: params.emotions![id]! }, () => {
        const dist: Dist = new Map();
        for (const [k, p] of perfectEssenceOutcomes(s, i)) {
          const t = decodeState(k);
          addTo(dist, encodeState(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 3 + i, t.lo ?? 0), p);
        }
        return dist;
      });
    }
    for (const m of pairMoves) {
      const target = m.ip >= 0 ? m.prefix : m.suffix;
      if (prices.currency[`essence:perfect:${target}`] === undefined) continue;
      if (s.extra) continue;
      push({ currency: 'perfect-essence', target, via: m.emotion }, () => pairOutcomes(s, m.ip, m.is));
    }
    if (params.fracture) push({ currency: 'fracture' }, () => fractureOutcomes(s));
    // Forgemarks only before any wanted mod is on the item: reforge bases until a good fractured mod, then craft from
    // it (the maintainer's call, 2026-12-16: a mark in the middle of a step made start-over steps slow, and is dropped
    // even where it was cheaper). `G_MARK_FIRST` and `walk_marks` in the Rust.
    if (params.forgemarks && curFrac === FRAC_NONE && !anyFractured && s.present === 0) {
      const marks: ForgemarkOn[] = [];
      if (s.jp > 0) marks.push('prefix');
      if (s.js > 0) marks.push('suffix');
      for (let i = 0; i < n; i++) if (has(s.blocked, i)) marks.push(i);
      // Several at once: every set of two or more spots that could all come back wanted (`forgemarkSpots`).
      const several = params.severalForgemarks === true && n <= MAX_MARK_POSITIONS ? forgemarkSpots(s, n, n - popcount(s.present)) : [];
      for (const { strength, name } of params.forgemarks) {
        for (const on of marks) {
          push({ currency: 'forgemark', strength, name, on }, () => forgeOutcomes(s, on, forgemarkFloor(strength)));
        }
        for (const [on, ...alsoOn] of several) {
          // A craft that cannot start over passes over a reforge that can lock junk (`worthWeighing`): not built.
          if (!restart && multiForgemarkEndsDead(forgeSpace, s, [on!, ...alsoOn], forgemarkFloor(strength), anyFractured)) continue;
          push({ currency: 'forgemark', strength, name, on: on!, alsoOn }, () => multiForgeOutcomes(s, [on!, ...alsoOn], forgemarkFloor(strength)));
        }
      }
    }
    if (params.bloodmarks && curFrac === FRAC_NONE && !anyFractured) {
      const marks: ('suffix' | number)[] = [];
      if (s.js > 0) marks.push('suffix');
      for (let i = 0; i < n; i++) if (has(s.blocked, i) && list[i]!.type === 'suffix') marks.push(i);
      for (const { faction, name } of params.bloodmarks) {
        const drawOf = bloodDraws.get(faction)!;
        for (const on of marks) push({ currency: 'bloodmark', faction, name, on }, () => bloodOutcomes(s, on, faction, drawOf));
      }
    }
    if (restart) push({ currency: 'restart', cost: restart.cost }, restart.dist);
    return acts;
  };

  /**
   * A Whittled Chaos Orb at `s` in its LUCKIEST case, for each strength the sheet sells: its price, and per mod a
   * Chaos Orb could take, where taking that one and the add after leave the item (markovGate.ts, the skip check).
   * The omen takes one of those mods; which one depends on levels a lattice without the omen does not track, so the
   * check reads the best of them. Read on a lattice WITHOUT the omen's axis: there `s.lo` is 0.
   */
  const whittleLuckiest = (s: McState): WhittleLuck[] => {
    // Where `actionsOf` offers no Whittled Chaos whatever the levels: off a Rare, and on a marked item, which waits for its bone.
    if (s.rarity !== 'rare' || s.mark) return [];
    curFrac = s.frac ?? FRAC_NONE;
    curUnknown = s.unknown === true;
    const takes = [...removeOutcomesTs(s).keys()];
    if (takes.length === 0) return [];
    const out: WhittleLuck[] = [];
    for (const strength of chaosStrengths) {
      const action: McAction = { currency: 'chaos', whittle: true, ...(strength === 'base' ? {} : { strength }) };
      if (!allowsAction(policy, action) || !stepIsPriced(prices, pricedStepOf(action))) continue;
      const floor = CURRENCY_FLOOR.exalt[strength];
      out.push({ cost: actionCostOf(prices, action), outs: takes.map((mid) => {
        const adds = addAfter(mid, floor);
        return adds.size === 0 ? new Map([[mid, 1]]) : adds;
      }) });
    }
    return out;
  };

  // The Rust's moves, state by state (rustProgram.ts), while they are checked against these.
  const rust = rustTwin ? rustMoves(rustTwin, () => ({
    n, list, costOf: (a) => actionCostOf(prices, a),
    availableOf: (a) => allowsAction(policy, a) && (a.currency === 'restart' || stepIsPriced(prices, pricedStepOf(a))),
    lockOf: params.lock ? (a) => (isLockable(a) ? { currency: 'lock', orb: a } : undefined) : undefined,
    strengths, strengthsFor, floorOf: (c, st) => CURRENCY_FLOOR[c][st], sinistralExaltOk, dextralExaltOk, greaterExaltOk,
    catalysts: catalysing.map(({ use, inner }) => ({ use, program: inner.rust!.program(), space: inner.rust!.space().id })),
    lightOk, chaosStrengths, whittles: Boolean(params.whittle && whittlingOk),
    alchemyOk: notExcluded('alchemy') && prices.currency['alchemy'] !== undefined,
    essenceTargets, desecratable, bonesOffered, plainBone: plain, necromancyOk,
    echoes: echoesOk ? { price: echoesPrice } : undefined, bossTargetable, bossesWanted,
    ancientFloor: ANCIENT_BONE_FLOOR, markFloor: abyssMarkFloor(level), abyssMark: params.abyssMark || undefined, heldMark, crystallisationOk,
    perfectTargets, isMark: (i) => representative(list[i]!).family === ABYSS_MARK_FAMILY, representativeId: (i) => representative(list[i]!).id, contempt: params.contempt, contemptTarget: CONTEMPT_TARGET,
    priced: (k) => prices.currency[k] !== undefined, emotionTargets, emotionVia: (id) => params.emotions![id]!, pairMoves,
    fracture: Boolean(params.fracture), forgemarks: params.forgemarks, severalForgemarks: params.severalForgemarks === true, forgemarkFloor: (st) => forgemarkFloor(st as ForgemarkStrength), bloodmarks: params.bloodmarks,
    caps: limits,
    anyFractured, restart,
  }), params.lock?.price, restart?.dist, () => { for (const c of catalysing) c.inner.rust?.free(); }) : undefined;

  const lockAt = params.lock;
  const luck = whittlingOk && !params.whittle ? { whittleLuckiest } : {};
  if (!lockAt) return rust ? { actionsOf: twin ? checkedMoves(actionsOf, rust) : actionsOf, rust, ...luck } : { actionsOf, ...luck };
  /** Each move a Lock can go before, again behind a Lock: appended, so a state's Lock moves come last. */
  const withLock = (s: McState, twin?: readonly ActionDef[], want?: (a: McAction) => boolean): ActionDef[] => {
    const wantOrb = want ? (a: McAction): boolean => want(a) || (isLockable(a) && want({ currency: 'lock', orb: a })) : undefined;
    const acts = actionsOf(s, twin, wantOrb);
    if (s.rarity !== 'rare' || s.mark) return want ? acts.filter((d) => want(d.action)) : acts;
    const worth = lockAt.worth?.(s);
    if (worth !== undefined && worth <= lockAt.price) return want ? acts.filter((d) => want(d.action)) : acts;
    const out = want ? acts.filter((d) => want(d.action)) : [...acts];
    for (const d of acts) {
      if (d.offer !== undefined || !isLockable(d.action)) continue;
      const action: McAction = { currency: 'lock', orb: d.action };
      if (want && !want(action)) continue;
      out.push({ action, cost: d.cost, dist: d.dist, lock: lockAt.price });
    }
    return out;
  };
  return rust ? { actionsOf: twin ? checkedMoves(withLock, rust) : withLock, rust, ...luck } : { actionsOf: withLock, ...luck };
}
