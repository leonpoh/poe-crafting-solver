import { describe, it, expect } from 'vitest';
import { appendFileSync } from 'node:fs';
import { whiteItem } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../../engine/src/types.ts';
import type { Prices } from '../cost.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import type { MarkovOptions } from '../markovFromItem.ts';
import type { TierTarget } from '../optimize.ts';
import { auditCraft } from './auditCraft.ts';

// EVERY CRAFTING ITEM, USED IN A REAL SOLVE AND PLAYED AGAINST THE GAME.
//
// For each currency, omen, bone and essence the solver can spend, one small craft on real data where that
// item is the cheapest way forward (it is priced near nothing and its rivals dear). The craft is solved by
// the same `markovFromItem` the browser's worker runs, then its plan is played out with the game emulator
// (auditCraft.ts). Each must hold:
//  - the plan really plays the item (it is offered, legal and chosen);
//  - no move the plan plays is one the game refuses;
//  - no outcome the game reaches is one the solver gave no chance at.
// docs/test-checklist.md lists every item and the case here that covers it.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const PROBE = process.env['ITEM_PROBE'];
// About nine minutes for all of them, so they run with the slow audit (`npm run audit:solve`, vitest's
// `--mode audit`) and on their own (`npm run test:items`), not in every `npm test`.
const RUN = (import.meta as { readonly env?: { readonly MODE?: string } }).env?.MODE === 'audit' || process.env['ITEMS'] === '1';

/** A mod at its `fromTop`-th best tier (1 = best). */
function mod(id: string): NonNullable<ReturnType<typeof data.mods.get>> {
  const m = data.mods.get(id);
  if (!m) throw new Error(`no mod ${id}`);
  return m;
}
function placed(id: string, fromTop: number, extra: Partial<PlacedMod> = {}): PlacedMod {
  const tiers = mod(id).tiers;
  return { modId: id, tierName: tiers[Math.max(0, tiers.length - fromTop)]!.name, ...extra };
}
/** A target accepting its best `n` tiers. */
function target(id: string, n = 99): TierTarget {
  const len = mod(id).tiers.length;
  return { modId: id, minTierIndex: Math.max(0, len - Math.min(n, len)) };
}
function rare(baseId: string, pre: PlacedMod[], suf: PlacedMod[], level = 82): ItemState {
  const carved = [...pre, ...suf].some((p) => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated');
  return { base: data.bases.get(baseId)!, level, rarity: 'rare', prefixes: pre, suffixes: suf, ...(carved ? { desecrated: true } : {}) };
}
function magic(baseId: string, pre: PlacedMod[], suf: PlacedMod[], level = 82): ItemState {
  return { base: data.bases.get(baseId)!, level, rarity: 'magic', prefixes: pre, suffixes: suf };
}
const white = (baseId: string, level = 82): ItemState => whiteItem(data.bases.get(baseId)!, level);

/** A target at the best tier an item level 82 rolls. */
function bestAt82(id: string): TierTarget {
  const tiers = mod(id).tiers;
  let k = tiers.length - 1;
  while (tiers[k]!.ilvl > 82) k--;
  return { modId: id, minTierIndex: k };
}

/** Every orb and omen dear, so a case opens exactly the ones it names. */
const DEAR = 1e6;
function priced(over: { currency?: Record<string, number>; omens?: Record<string, number>; bones?: Record<string, number> }, cheapBase = false): Prices {
  const currency: Record<string, number> = {};
  for (const [k, v] of Object.entries(frozen.currency)) currency[k] = cheapBase ? v : DEAR;
  const omens: Record<string, number> = {};
  for (const k of Object.keys(frozen.omens)) omens[k] = DEAR;
  const bones: Record<string, number> = {};
  for (const k of Object.keys(frozen.bones ?? {})) bones[k] = DEAR;
  return {
    ...frozen,
    currency: { ...currency, ...(over.currency ?? {}) },
    omens: { ...omens, ...(over.omens ?? {}) },
    bones: { ...bones, ...(over.bones ?? {}) },
  };
}

interface Case {
  /** The checklist's name for the item. */
  readonly item: string;
  readonly craft: string;
  readonly start: ItemState;
  readonly targets: readonly TierTarget[];
  readonly prices: Prices;
  readonly solve?: MarkovOptions;
  /** Does this played move (its JSON) spend the item? */
  readonly uses: (move: string) => boolean;
  readonly runs?: number;
}

const has = (...parts: string[]) => (m: string): boolean => parts.every((p) => m.includes(p));
const RESTART: MarkovOptions = { restartCost: 1 };

const CASES: readonly Case[] = [
  // --- the add chain, at each strength ---------------------------------------------------------------
  {
    item: 'Orb of Transmutation', craft: 'white ring, one suffix',
    start: white('Rings'), targets: [target('Rings/FireResistance')], solve: RESTART,
    prices: priced({ currency: { transmute: 0.01 } }), uses: has('"transmute"', '"base"'),
  },
  {
    item: 'Greater Orb of Transmutation', craft: 'white ring, a top-two-tier suffix',
    start: white('Rings'), targets: [target('Rings/FireResistance', 2)], solve: RESTART,
    prices: priced({ currency: { transmute: 1, transmute_greater: 0.01 } }), uses: has('"transmute"', '"greater"'),
  },
  {
    item: 'Perfect Orb of Transmutation', craft: 'white ring, the best-tier suffix',
    start: white('Rings'), targets: [target('Rings/FireResistance', 1)], solve: RESTART,
    prices: priced({ currency: { transmute: 1, transmute_greater: 1, transmute_perfect: 0.01 } }), uses: has('"transmute"', '"perfect"'),
  },
  {
    item: 'Orb of Augmentation', craft: 'magic ring holding its prefix, wanting a suffix',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], []), targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance')],
    prices: priced({ currency: { augment: 0.01, annul: 0.5 } }), uses: has('"augment"', '"base"'),
  },
  {
    item: 'Greater Orb of Augmentation', craft: 'magic ring, a top-two-tier suffix',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], []), targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance', 2)],
    prices: priced({ currency: { augment: 1, augment_greater: 0.01, annul: 0.5 } }), uses: has('"augment"', '"greater"'),
  },
  {
    item: 'Perfect Orb of Augmentation', craft: 'magic ring, the best-tier suffix',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], []), targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance', 1)],
    prices: priced({ currency: { augment: 1, augment_greater: 1, augment_perfect: 0.01, annul: 0.5 } }), uses: has('"augment"', '"perfect"'),
  },
  {
    item: 'Regal Orb', craft: 'magic ring with two mods, wanting a third',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance')],
    prices: priced({ currency: { regal: 0.01, annul: 0.5 } }), uses: has('"regal"', '"base"'),
  },
  {
    item: 'Greater Regal Orb', craft: 'magic ring, a top-three-tier third mod',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance', 3)],
    prices: priced({ currency: { regal: 1, regal_greater: 0.01, annul: 0.5 } }), uses: has('"regal"', '"greater"'),
  },
  {
    item: 'Perfect Regal Orb', craft: 'magic ring, a top-two-tier third mod',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance', 2)],
    prices: priced({ currency: { regal: 1, regal_greater: 1, regal_perfect: 0.01, annul: 0.5 } }), uses: has('"regal"', '"perfect"'),
  },
  {
    item: 'Exalted Orb', craft: 'rare ring with two mods, wanting a third',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance')],
    prices: priced({ currency: { exalt: 0.01, annul: 0.5 } }), uses: has('"exalt"', '"base"'),
  },
  {
    item: 'Greater Exalted Orb', craft: 'rare ring, a top-three-tier third mod',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance', 3)],
    prices: priced({ currency: { exalt: 1, exalt_greater: 0.01, annul: 0.5 } }), uses: has('"exalt"', '"greater"'),
  },
  {
    item: 'Perfect Exalted Orb', craft: 'rare ring, a top-two-tier third mod',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance', 2)],
    prices: priced({ currency: { exalt: 1, exalt_greater: 1, exalt_perfect: 0.01, annul: 0.5 } }), uses: has('"exalt"', '"perfect"'),
  },
  // --- other orbs ------------------------------------------------------------------------------------
  {
    item: 'Orb of Alchemy', craft: 'white ring, one suffix',
    start: white('Rings'), targets: [target('Rings/FireResistance')], solve: RESTART,
    prices: priced({ currency: { alchemy: 0.01, annul: 0.5 } }), uses: has('"alchemy"'),
  },
  {
    item: 'Chaos Orb', craft: 'full rare ring, swap a junk mod for the one wanted',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 1)],
      [placed('Rings/FireResistance', 1), placed('Rings/Strength', 1), placed('Rings/Dexterity', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance')],
    prices: priced({ currency: { chaos: 0.01 } }), uses: (m) => m.includes('"chaos"') && !m.includes('whittle'),
  },
  {
    item: 'Orb of Annulment', craft: 'rare ring with a junk mod and one open suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance')],
    prices: priced({ currency: { annul: 0.01, exalt: 0.5 } }), uses: (m) => m === '{"currency":"annul"}',
  },
  {
    // The craft markovFracture.test.ts certifies the orb on: a crit Bow from white at its best tiers.
    item: 'Fracturing Orb', craft: 'white bow, four best-tier attack mods',
    start: white('Bows'),
    targets: ['LocalCriticalStrikeChance', 'LocalCriticalStrikeMultiplier', 'LocalIncreasedAttackSpeed', 'LocalPhysicalDamagePercent'].map((m) => bestAt82(`Bows/${m}`)),
    solve: { restartCost: 660, fractureOrb: true, whittling: false },
    prices: { ...frozen, currency: { ...frozen.currency, fracturing: 0.01 } }, uses: has('"fracture"'), runs: 10,
  },
  // --- omens on orbs ---------------------------------------------------------------------------------
  {
    item: 'Omen of Sinistral Exaltation', craft: 'rare ring wanting a prefix, its suffix side open',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/IncreasedMana')],
    prices: priced({ currency: { exalt: 0.5, annul: 0.5 }, omens: { OmenofSinistralExaltation: 0.01 } }), uses: has('"exalt"', '"side":"prefix"'),
  },
  {
    item: 'Omen of Dextral Exaltation', craft: 'rare ring wanting a suffix, its prefix side open',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance')],
    prices: priced({ currency: { exalt: 0.5, annul: 0.5 }, omens: { OmenofDextralExaltation: 0.01 } }), uses: has('"exalt"', '"side":"suffix"'),
  },
  {
    item: 'Omen of Greater Exaltation', craft: 'rare ring wanting two more mods',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/IncreasedMana'), target('Rings/ColdResistance')],
    prices: priced({ currency: { exalt: 0.5, annul: 0.5 }, omens: { OmenofGreaterExaltation: 0.01 } }), uses: has('"exalt"', '"double":true'),
  },
  {
    item: 'Omen of Sinistral Annulment', craft: 'rare ring with a junk prefix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1)], [placed('Rings/FireResistance', 1), placed('Rings/Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance')],
    prices: priced({ currency: { annul: 0.5, exalt: 0.5 }, omens: { OmenofSinistralAnnulment: 0.01 } }), uses: has('"annul"', '"side":"prefix"'),
  },
  {
    item: 'Omen of Dextral Annulment', craft: 'rare ring with a junk suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1)], [placed('Rings/FireResistance', 1), placed('Rings/Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance')],
    prices: priced({ currency: { annul: 0.5, exalt: 0.5 }, omens: { OmenofDextralAnnulment: 0.01 } }), uses: has('"annul"', '"side":"suffix"'),
  },
  {
    item: 'Omen of Sinistral Erasure', craft: 'full rare ring, a junk prefix to swap',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 1)],
      [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/LightningResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/LightningResistance'), target('Rings/FireDamagePercentage')],
    prices: priced({ currency: { chaos: 0.5 }, omens: { OmenofSinistralErasure: 0.01 } }), uses: has('"chaos"', '"side":"prefix"'),
  },
  {
    item: 'Omen of Dextral Erasure', craft: 'full rare ring, a junk suffix to swap',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 1)],
      [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/EvasionRating'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/LightningResistance')],
    prices: priced({ currency: { chaos: 0.5 }, omens: { OmenofDextralErasure: 0.01 } }), uses: has('"chaos"', '"side":"suffix"'),
  },
  {
    item: 'Omen of Whittling', craft: 'rare ring, the one junk mod the lowest in level',
    start: rare('Rings', [placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 9)],
      [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/LightningResistance', 1)]),
    targets: [target('Rings/IncreasedMana', 1), target('Rings/FireResistance', 1), target('Rings/ColdResistance', 1), target('Rings/LightningResistance', 1), target('Rings/FireDamagePercentage')],
    prices: priced({ currency: { chaos: 0.01 }, omens: { OmenofWhittling: 0.01 } }), uses: has('"chaos"', '"whittle":true'), runs: 10,
  },
  {
    item: 'Greater Chaos Orb (with Whittling)', craft: 'full rare ring, a top-three-tier prefix wanted',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 9)],
      [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/LightningResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/LightningResistance'), target('Rings/FireDamagePercentage', 2)],
    prices: priced({ currency: { chaos: 1, chaos_greater: 0.01 }, omens: { OmenofWhittling: 0.01 } }), uses: has('"chaos"', '"whittle":true', '"greater"'),
  },
  {
    item: 'Perfect Chaos Orb (with Whittling)', craft: 'full rare ring, the best-tier prefix wanted',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 9)],
      [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/LightningResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/LightningResistance'), target('Rings/FireDamagePercentage', 1)],
    prices: priced({ currency: { chaos: 1, chaos_greater: 1, chaos_perfect: 0.01 }, omens: { OmenofWhittling: 0.01 } }), uses: has('"chaos"', '"whittle":true', '"perfect"'),
  },
  // --- bones and their omens -------------------------------------------------------------------------
  {
    item: 'Preserved Jawbone', craft: 'rare wand wanting a desecrated suffix',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1)], [placed('Wands/IncreasedCastSpeed', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_SpellAreaOfEffect')],
    prices: priced({ bones: { jawbone: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: (m) => m === '{"currency":"desecrate"}',
  },
  {
    item: 'Ancient Jawbone', craft: 'rare wand wanting a desecrated suffix',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1)], [placed('Wands/IncreasedCastSpeed', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_SpellAreaOfEffect')],
    prices: priced({ bones: { jawbone: 1, jawbone_ancient: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"ancient":true'),
  },
  {
    item: 'Gnawed Jawbone', craft: 'level-60 rare wand wanting a third mod',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 3)], [placed('Wands/IncreasedCastSpeed', 3)], 60),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Intelligence')],
    prices: priced({ bones: { jawbone: 1, jawbone_gnawed: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"gnawed":true'),
  },
  {
    item: 'Preserved Rib', craft: 'rare boots wanting a desecrated suffix',
    start: rare('Boots_dex_int', [placed('Boots_dex_int/MovementVelocity', 1)], [placed('Boots_dex_int/FireResistance', 1)]),
    targets: [target('Boots_dex_int/MovementVelocity'), target('Boots_dex_int/FireResistance'), target('Boots_dex_int/Desecrated_DodgeRoll')],
    prices: priced({ bones: { rib: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: (m) => m === '{"currency":"desecrate"}',
  },
  {
    item: 'Ancient Rib', craft: 'rare boots wanting a desecrated suffix',
    start: rare('Boots_dex_int', [placed('Boots_dex_int/MovementVelocity', 1)], [placed('Boots_dex_int/FireResistance', 1)]),
    targets: [target('Boots_dex_int/MovementVelocity'), target('Boots_dex_int/FireResistance'), target('Boots_dex_int/Desecrated_DodgeRoll')],
    prices: priced({ bones: { rib: 1, rib_ancient: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"ancient":true'),
  },
  {
    item: 'Gnawed Rib', craft: 'level-60 rare boots wanting a third mod',
    start: rare('Boots_dex_int', [placed('Boots_dex_int/MovementVelocity', 3)], [placed('Boots_dex_int/FireResistance', 3)], 60),
    targets: [target('Boots_dex_int/MovementVelocity'), target('Boots_dex_int/FireResistance'), target('Boots_dex_int/ColdResistance')],
    prices: priced({ bones: { rib: 1, rib_gnawed: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"gnawed":true'),
  },
  {
    item: 'Preserved Collarbone', craft: 'rare ring wanting a desecrated suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/Desecrated_CooldownRecovery')],
    prices: priced({ bones: { collarbone: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: (m) => m === '{"currency":"desecrate"}',
  },
  {
    item: 'Ancient Collarbone', craft: 'rare ring wanting a desecrated suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/Desecrated_CooldownRecovery')],
    prices: priced({ bones: { collarbone: 1, collarbone_ancient: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"ancient":true'),
  },
  {
    item: 'Gnawed Collarbone', craft: 'level-60 rare ring wanting a third mod',
    start: rare('Rings', [placed('Rings/IncreasedLife', 3)], [placed('Rings/FireResistance', 3)], 60),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance')],
    prices: priced({ bones: { collarbone: 1, collarbone_gnawed: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"desecrate"', '"gnawed":true'),
  },
  {
    // Its otherworldly mods are drawn at an ASSUMED weight (apply_altered.mjs); the emulator plays the same draw.
    item: 'Altered Collarbone', craft: 'rare ring wanting an otherworldly suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/Altered_RingMinionCooldownRecovery')],
    prices: priced({ bones: { collarbone: 0.01, collarbone_altered: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }),
    uses: has('"desecrate"', '"altered":true'),
  },
  {
    item: 'Preserved Cranium', craft: 'rare ruby jewel wanting an abyssal suffix',
    start: rare('Jewels_ruby', [placed('Jewels/JewelAttackDamage', 1)], [placed('Jewels/JewelLifeLeech', 1)]),
    targets: [target('Jewels/JewelAttackDamage'), target('Jewels/JewelLifeLeech'), target('Jewels/AbyssModJewelSuffixIncreasedStrength')],
    prices: priced({ bones: { cranium: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: (m) => m === '{"currency":"desecrate"}',
  },
  {
    item: 'Omen of the Blackblooded', craft: 'rare wand wanting a Kurgal suffix',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1)], [placed('Wands/IncreasedCastSpeed', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_HinderedEnemyTakeIncreasedDamage_2')],
    prices: priced({ bones: { jawbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenoftheBlackblooded: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"boss":"blackblooded"'),
  },
  {
    item: 'Omen of the Liege', craft: 'rare wand wanting an Amanamu suffix',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1)], [placed('Wands/IncreasedCastSpeed', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_SpellAreaOfEffect')],
    prices: priced({ bones: { jawbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenoftheLiege: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"boss":"liege"'),
  },
  {
    item: 'Omen of the Sovereign', craft: 'rare wand wanting an Ulaman suffix',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1)], [placed('Wands/IncreasedCastSpeed', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_ArmourBreak')],
    prices: priced({ bones: { jawbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenoftheSovereign: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"boss":"sovereign"'),
  },
  {
    item: 'Omen of Sinistral Necromancy', craft: 'rare boots wanting a desecrated prefix-side mod',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/Desecrated_AttackDamage')],
    prices: priced({ bones: { collarbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenofSinistralNecromancy: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"side":"prefix"'),
  },
  {
    item: 'Omen of Dextral Necromancy', craft: 'rare ring wanting a desecrated suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/FireResistance'), target('Rings/Desecrated_CooldownRecovery')],
    prices: priced({ bones: { collarbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenofDextralNecromancy: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"side":"suffix"'),
  },
  {
    item: 'Omen of Abyssal Echoes', craft: 'rare ring wanting one desecrated suffix among many',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/Desecrated_CooldownRecovery')],
    prices: priced({ bones: { collarbone: 0.5 }, currency: { annul: 0.5 }, omens: { OmenofAbyssalEchoes: 0.01, OmenofLight: 0.01 } }), uses: has('"desecrate"', '"echoes":true'),
  },
  {
    item: 'Omen of Light', craft: 'rare ring holding a desecrated junk mod',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1), placed('Rings/Desecrated_Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/Desecrated_CooldownRecovery')],
    prices: priced({ bones: { collarbone: 0.01 }, currency: { annul: 0.5 }, omens: { OmenofLight: 0.01 } }), uses: has('"annul"', '"light":true'),
  },
  // --- essences ---------------------------------------------------------------------------------------
  {
    item: 'Essence (regular)', craft: 'magic ring, the essence suffix wanted',
    start: magic('Rings', [placed('Rings/IncreasedLife', 1)], []),
    targets: [target('Rings/IncreasedLife'), target('Rings/Essence_FireResistance')],
    prices: priced({ currency: { 'essence:greater:Rings/Essence_FireResistance': 0.01, 'essence:normal:Rings/Essence_FireResistance': 0.01, 'essence:lesser:Rings/Essence_FireResistance': 0.01, annul: 0.5 } }),
    uses: has('"essence"', 'Essence_FireResistance'),
  },
  {
    item: 'Perfect Essence', craft: 'rare ring, the perfect essence suffix wanted',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1)], [placed('Rings/FireResistance', 1), placed('Rings/Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/FireResistance'), target('Rings/PerfectEssence_IncreasedCastSpeed')],
    prices: priced({ currency: { 'essence:perfect:Rings/PerfectEssence_IncreasedCastSpeed': 0.01, perfect_essence: 0.01, annul: 0.5, exalt: 0.5 } }),
    uses: has('"perfect-essence"'),
  },
  {
    item: 'Omen of Sinistral Crystallisation', craft: 'rare ring, a perfect essence prefix eating a junk prefix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1), placed('Rings/EvasionRating', 1)], [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/PerfectEssence_MaximumManaIncreasePercent')],
    prices: priced({ currency: { 'essence:perfect:Rings/PerfectEssence_MaximumManaIncreasePercent': 0.01, perfect_essence: 0.01, annul: 0.5 }, omens: { OmenofSinistralCrystallisation: 0.01 } }),
    uses: has('"perfect-essence"', '"side":"prefix"'),
  },
  {
    item: 'Omen of Dextral Crystallisation', craft: 'rare ring, a perfect essence suffix eating a junk suffix',
    start: rare('Rings', [placed('Rings/IncreasedLife', 1), placed('Rings/IncreasedMana', 1)], [placed('Rings/FireResistance', 1), placed('Rings/ColdResistance', 1), placed('Rings/Strength', 1)]),
    targets: [target('Rings/IncreasedLife'), target('Rings/IncreasedMana'), target('Rings/FireResistance'), target('Rings/ColdResistance'), target('Rings/PerfectEssence_IncreasedCastSpeed')],
    prices: priced({ currency: { 'essence:perfect:Rings/PerfectEssence_IncreasedCastSpeed': 0.01, perfect_essence: 0.01, annul: 0.5 }, omens: { OmenofDextralCrystallisation: 0.01 } }),
    uses: has('"perfect-essence"', '"side":"suffix"'),
  },
  {
    item: 'Essence of the Abyss (Mark of the Abyssal Lord)', craft: 'rare wand, the Mark then a bone for a desecrated suffix',
    // Suffixes full and an Annulment dear, so the Mark is what makes room: no Necromancy omen is played on it (2026-12-23).
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1), placed('Wands/IncreasedMana', 1)], [placed('Wands/IncreasedCastSpeed', 1), placed('Wands/Intelligence', 1), placed('Wands/ManaRegeneration', 1)]),
    targets: [target('Wands/WandMoreSpellDamage'), target('Wands/IncreasedCastSpeed'), target('Wands/Desecrated_SpellAreaOfEffect')],
    prices: priced({ currency: { 'essence:perfect:Wands/PerfectEssence_EssenceAbyss': 0.01, perfect_essence: 0.01, annul: 5 }, omens: { OmenofDextralCrystallisation: 0.01 }, bones: { jawbone: 0.01 } }),
    uses: has('"perfect-essence"', 'EssenceAbyss'),
  },
];

function report(c: Case, lines: string[]): void {
  if (PROBE) appendFileSync(PROBE, `\n== ${c.item} — ${c.craft}\n${lines.join('\n')}\n`);
}

describe.skipIf(!RUN)('every crafting item, used in a real solve and played against the game', () => {
  for (const c of CASES) {
    it(`${c.item}: ${c.craft}`, () => {
      const a = auditCraft(data, c.prices, c.start, c.targets, { runs: c.runs ?? 40, seed: 3, minSamples: 100, ...(c.solve ? { solve: c.solve } : {}) });
      const moves = [...a.moves.keys()];
      report(c, [`V=${a.V} bound=${a.bound} refused=${a.refused ?? ''}`, ...[...a.moves].map(([m, n]) => `  ${n} ${m}`)]);
      expect(a.refused).toBeUndefined();
      expect(moves.filter(c.uses), `moves played: ${moves.join(' ')}`).not.toEqual([]);
      // A Whittled Chaos is priced on a cautious reading where the state cannot tell which mod is lowest
      // (markovWhittle.ts), so its outcomes are not the game's by design: solveAudit.test.ts skips them too.
      const exact = a.odds.filter((o) => !o.action.includes('"whittle":true'));
      expect(exact.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to}`))).toEqual([]);
    }, 300_000);
  }
});
