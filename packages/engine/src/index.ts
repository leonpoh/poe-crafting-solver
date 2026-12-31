export type {
  AffixType, ModSource, Rarity, Tier, Mod, Pool, ItemBase, ItemLimits, PatchData,
  PlacedMod, ItemState, CurrencyTier, Throwaway,
} from './types.ts';
export { CURRENCY_FLOOR, TABLET_CATEGORY } from './types.ts';

export { resolveMod, modTierWeight, floorFor, poolTotalWeight, itemFamilies, familyAvailable, familiesOf, excluded } from './pool.ts';
export { baseNameIndex, findBase, findBaseInName } from './baseLookup.ts';
export type { BaseMatch } from './baseLookup.ts';
export { resolveMods, linesOf } from './resolveMods.ts';
export { parseItemText, linesOfKind } from './parseItem.ts';
export { statIndex, resolveByStats, statsOf, familyConflicts } from './statLookup.ts';
export { resolveProfileItems } from './profileItems.ts';
export type { ProfileItem, ProfileMod, ProfileResult, ProfileSkip, SourceItem } from './profileItems.ts';
export { runeRoute, runeOpportunity, runeOpportunities, gainAsExtraByElement } from './runeConvert.ts';
export type { RuneRoute, RuneOpportunity } from './runeConvert.ts';
export { RUNES, RUNE_BY_ID, runesFor, runePriceKey, aldurEats, withRunes, ALDUR_RUNE_BY_ELEMENT } from './runes.ts';
export type { Rune, RuneEffect } from './runes.ts';
export type { StatMod, StatMatch } from './statLookup.ts';
export { tierFit, within, fitsTier, tiersFitting, aboveEveryTier } from './tierFit.ts';
export { itemStats, itemStatsRange, movesStats, DAMAGE_TYPES } from './itemStats.ts';
export type { BaseStats, ItemStats, StatKey, StatRange, StatRoll, StatSlots, DamageType } from './itemStats.ts';
export type { TierFit } from './tierFit.ts';
export type { ParsedItem, ParsedMod, ModKind } from './parseItem.ts';
export type { ResolvedLine, UnresolvedLine, ResolveResult, ResolveOptions } from './resolveMods.ts';
export {
  MAX_AFFIXES_PER_SIDE, DEFAULT_LIMITS, limitsOf, magicLimits, sideCap,
  whiteItem, prefixCount, suffixCount, prefixesFull, suffixesFull, withAffix,
} from './item.ts';
export {
  addAffixProbability, addNormalAffixProbability,
  transmuteProbability, augmentationProbability, regalProbability, exaltProbability, throwawayProbability,
  annulProbability, perfectEssenceProbability, essenceForcedProbability, essenceGives, essencePickChance, essenceRivals,
  desecrationBossProbability, desecrationOmenForMod, chaosProbability, chaosRemovalProbability, lowestLevelMods, alchemyProbability,
  ALCHEMY_MOD_COUNT, greaterExaltProbability, GREATER_EXALT_MOD_COUNT,
  bossOmenAllowed, desecrationBoneFor, isAlteredMod, isEssenceMod, ANCIENT_BONE_FLOOR, ABYSS_MARK_PERCENT, abyssMarkFloor, GNAWED_BONE_MAX_ITEM_LEVEL,
} from './probability.ts';
export type {
  AddAffixOptions, CurrencyOptions, TransmuteOptions, NormalAddCurrency,
  AnnulOmen, ChaosOmen, EssenceOmen, DesecrationBossOmen, DrawTarget,
} from './probability.ts';
export { BONE_CARVED_CHANCE, boneAllIn, boneOffers, carvedCounts, dealBone, desecrationOfferChance } from './bone.ts';
export type { BoneCard, BoneOptions } from './bone.ts';

export { indexPatch } from './indexPatch.ts';
export type { ModsFile, BasesFile } from './indexPatch.ts';
export { loadPatch, FROZEN_PATCH_DIR } from './loadPatch.ts';

export { evaluatePlan, evaluatePlanFrom, planStates, stepProbability, isThrowaway, heldThrowaway } from './plan.ts';
export type { PlanStep, PlanStepResult, PlanResult, ThrowawayStep } from './plan.ts';

export {
  moveCheck, moveOutcomes, rollMove, addDraws, floorOf, desecrationCandidates, boneLandings, rollBone, offerChances, rollOffers, takeOffer,
} from './emulate.ts';
export { comesFractured, markFractured } from './comesFractured.ts';
export type { EmuMove, EmuAdded, EmuRemoved, EmuOutcome, EmuCheck, BoneGrade, BoneCandidate } from './emulate.ts';
