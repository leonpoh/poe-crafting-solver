import { describe, it, expect } from 'vitest';
import { whiteItem, withRunes } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../../engine/src/types.ts';
import type { Prices } from '../cost.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import { isPend } from '../markovState.ts';
import type { MarkovOptions } from '../markovFromItem.ts';
import type { TierTarget } from '../optimize.ts';
import { auditCraft, type CraftAudit } from './auditCraft.ts';
import { PROJECT_RULES, type GameRules } from './gameEmulator.ts';

// THE SOLVE, AUDITED AGAINST THE GAME (auditCraft.ts, gameEmulator.ts).
//
// Each craft is solved, then its plan is played out on real items by an emulator written apart from the
// solver. Three things must hold:
//  - no move the plan plays is one the game refuses;
//  - every outcome the emulator reaches is one the solver gave a chance (an outcome priced at 0 that
//    happens is a modelling bug), and each move's odds sit on the emulator's within the dice;
//  - the plan's true cost is not above what the solver says it is. The solver reads some things
//    cautiously (Whittling's lowest mod), so its V may sit ABOVE the play-out — never far below it.
//
// `npm run audit:solve` runs the slower crafts too (vitest's `--mode audit`): held items with every omen cheap,
// so Whittling, Light, the erasures, Crystallisation, Greater Exaltation and the Fracturing Orb are played.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const FULL = (import.meta as { readonly env?: { readonly MODE?: string } }).env?.MODE === 'audit';

/** Every omen, bone and costly orb priced low, so the plan reaches for them and the audit sees them played. */
const cheap = (p: Prices): Prices => ({
  ...p,
  currency: { ...p.currency, fracturing: 3, chaos_greater: 2, chaos_perfect: 3, alchemy: 0.5 },
  omens: {
    ...p.omens, OmenofWhittling: 0.5, OmenofLight: 1, OmenofSinistralErasure: 1, OmenofDextralErasure: 1,
    OmenofSinistralAnnulment: 1, OmenofDextralAnnulment: 1, OmenofSinistralCrystallisation: 1,
    OmenofDextralCrystallisation: 1, OmenofGreaterExaltation: 0.2,
  },
  bones: { ...(p.bones ?? {}), jawbone_ancient: 2, rib_ancient: 2, collarbone_ancient: 2 },
});

/** Today's catalyst and Omen of Catalysing Exaltation prices (2026-12-04), which the frozen sheet predates. */
const withCatalysts = (p: Prices): Prices => ({
  ...p,
  currency: { ...p.currency, 'catalyst:xophs': 97.41, 'catalyst:tuls': 65.38, 'catalyst:eshs': 53.38 },
  omens: { ...p.omens, OmenofCatalysingExaltation: 33.35 },
});

/** A mod at its `fromTop`-th best tier (1 = best). */
function placed(id: string, fromTop: number): PlacedMod {
  const tiers = data.mods.get(id)!.tiers;
  return { modId: id, tierName: tiers[Math.max(0, tiers.length - fromTop)]!.name };
}
/** A target accepting its best `n` tiers. */
function target(id: string, n: number): TierTarget {
  const len = data.mods.get(id)!.tiers.length;
  return { modId: id, minTierIndex: Math.max(0, len - Math.min(n, len)) };
}
function rare(baseId: string, pre: PlacedMod[], suf: PlacedMod[]): ItemState {
  return { base: data.bases.get(baseId)!, level: 82, rarity: 'rare', prefixes: pre, suffixes: suf };
}

interface Case {
  readonly name: string;
  readonly start: ItemState;
  readonly targets: readonly TierTarget[];
  readonly prices: Prices;
  readonly runs: number;
  readonly rules?: Partial<GameRules>;
  readonly slow?: boolean;
  /** No cautious reading on the way (no Whittling, nothing held): V must sit on the play-out both ways. */
  readonly twoSided?: boolean;
  /** The plan must play Hinekora's Lock, and the play-out must use its orb and its fallback both. */
  readonly lock?: boolean;
  /** Solve options of the case's own. */
  readonly solve?: MarkovOptions;
  /** The plan must play an Exalt under the Omen of Catalysing Exaltation. */
  readonly catalyst?: boolean;
  /** Fewest plays of a move for its odds to be checked (default 300). */
  readonly minSamples?: number;
}

const CASES: readonly Case[] = [
  {
    name: 'white boots: movement speed, life, fire resistance',
    start: whiteItem(data.bases.get('Boots_dex_int')!, 82),
    targets: [target('Boots_dex_int/MovementVelocity', 4), target('Boots_dex_int/IncreasedLife', 4), target('Boots_dex_int/FireResistance', 4)],
    prices: frozen, runs: 2000, twoSided: true,
  },
  {
    name: 'white ring: three resistances',
    start: whiteItem(data.bases.get('Rings')!, 82),
    targets: [target('Rings/FireResistance', 4), target('Rings/ColdResistance', 4), target('Rings/LightningResistance', 4)],
    prices: frozen, runs: 2000, twoSided: true,
  },
  {
    name: 'white amulet: life, fire resistance',
    start: whiteItem(data.bases.get('Amulets')!, 82),
    targets: [target('Amulets/IncreasedLife', 4), target('Amulets/FireResistance', 4)],
    prices: frozen, runs: 2000, twoSided: true,
  },
  {
    // The Omen of Catalysing Exaltation priced in (the frozen sheet predates catalysts): the plan must play it,
    // and the emulator weighs the catalyst's modifiers up by its own reading of the data file.
    name: 'white ring: three resistances, catalysts priced',
    start: whiteItem(data.bases.get('Rings')!, 82),
    targets: [target('Rings/FireResistance', 2), target('Rings/ColdResistance', 2), target('Rings/LightningResistance', 2)],
    prices: withCatalysts(frozen), runs: 2000, twoSided: true, catalyst: true, solve: { catalysts: { maxQuality: 40 } },
  },
  {
    // A Blazing Flux priced (the frozen sheet predates it): the plan may finish on Cold or Lightning Resistance and
    // pay the Flux, which the play-out charges on every finished ring without Fire Resistance.
    name: 'white ring: life and fire resistance, a Flux priced',
    start: whiteItem(data.bases.get('Rings')!, 82),
    targets: [target('Rings/IncreasedLife', 3), target('Rings/FireResistance', 3)],
    prices: { ...frozen, currency: { ...frozen.currency, 'flux:fire': 64.86 } }, runs: 2000, twoSided: true, solve: { catalysts: false },
  },
  {
    // Kolr's Hunt socketed: its Marksman pool joins what the gloves roll (runes.ts `withRunes`), and the emulator rolls
    // from that same pool. +2 to Level of all Projectile Skills (its best tier) is what top builds wear (2026-12-07).
    // Before its tiers had names of their own (apply_runes.mjs) a +2 rolled was placed as the +1, and the play-out
    // never finished a craft. ~250 orbs a craft, so fewer runs than the others.
    name: "white gloves with Kolr's Hunt: +2 Projectile Skills, life",
    start: whiteItem(withRunes(data.bases.get('Gloves_dex')!, ['kolrs-hunt']), 82),
    targets: [target('Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_projectile_skill_gem_level', 1), target('Gloves_dex/IncreasedLife', 4)],
    prices: frozen, runs: 800, twoSided: true, minSamples: 150,
  },
  {
    // Strength and Intelligence both keep the desecrated "+Strength and Intelligence" off: two mods to clear, which
    // the solve read as one (2026-12-26) and stated about a quarter under what the plan costs to play.
    name: 'held amulet: +Strength and Intelligence wanted, Strength and Intelligence both in the way',
    start: rare('Amulets', [placed('Amulets/IncreasedLife', 2)], [placed('Amulets/Strength', 5), placed('Amulets/Intelligence', 5)]),
    targets: [target('Amulets/Desecrated_Strength', 1), target('Amulets/IncreasedLife', 4)],
    prices: frozen, runs: 2000, twoSided: true, solve: { whittling: false },
  },
  // An unwanted mod an essence made excludes no rolled one, so the pool beside it is whole. Counted as junk it took a
  // rolled family out, and the wanted mods read likelier than the game makes them (2026-12-26).
  {
    // With free slots the essence's mod may stay, so most of the craft is rolled beside it: stated 50.5 for a craft
    // that takes 72.
    name: "held shield, free slots, a Perfect Essence's prefix nobody asked for",
    start: rare('Shields_str', [placed('Shields_str/PerfectEssence_IncreasedShieldBlockPercentage', 1)], [placed('Shields_str/Strength', 1)]),
    targets: [target('Shields_str/IncreasedLife', 8), target('Shields_str/Strength', 3)],
    prices: frozen, runs: 8000, solve: { whittling: false, spare: { prefixes: 2, suffixes: 2 } },
  },
  {
    // The same with an essence wanted: refused outright until then.
    name: "held boots that want a Perfect Essence's speed, another Perfect Essence's prefix in the way",
    start: rare('Boots_dex_int', [placed('Boots_dex_int/PerfectEssence_LocalRunicWardPercent', 1)], [placed('Boots_dex_int/FireResistance', 3)]),
    targets: [target('Boots_dex_int/PerfectEssence_MovementVelocity', 1), target('Boots_dex_int/FireResistance', 4)],
    prices: frozen, runs: 2000,
  },
  // An item bearing the Mark of the Abyssal Lord: the next bone replaces it, so it takes no free slot and no
  // Necromancy omen. Planned as a bone beside the Mark until 2026-12-27, which the game never does.
  {
    name: 'held shield bearing the Mark, free slots',
    start: rare('Shields_str', [placed('Shields_str/PerfectEssence_EssenceAbyss', 1)], [placed('Shields_str/Strength', 1)]),
    targets: [target('Shields_str/IncreasedLife', 4), target('Shields_str/Strength', 3)],
    prices: frozen, runs: 8000, solve: { whittling: false, spare: { prefixes: 1, suffixes: 1 } },
  },
  {
    name: 'held full boots bearing the Mark, a rolled suffix to come',
    start: rare('Boots_dex_int', [placed('Boots_dex_int/MovementVelocity', 1), placed('Boots_dex_int/IncreasedMana', 5), placed('Boots_dex_int/PerfectEssence_EssenceAbyss', 1)],
      [placed('Boots_dex_int/FireResistance', 1), placed('Boots_dex_int/ColdResistance', 1), placed('Boots_dex_int/Intelligence', 6)]),
    targets: [target('Boots_dex_int/MovementVelocity', 2), target('Boots_dex_int/FireResistance', 3), target('Boots_dex_int/ColdResistance', 3), target('Boots_dex_int/LightningResistance', 4)],
    prices: frozen, runs: 4000, solve: { whittling: false },
  },
  {
    // The Mark asked for as a modifier to keep: planned as a bone landing beside it until 2026-12-29.
    name: 'held ring whose Mark is to stay, Fire Resistance to come',
    start: rare('Rings', [placed('Rings/PerfectEssence_EssenceAbyss', 1), placed('Rings/IncreasedLife', 2)], []),
    targets: [target('Rings/PerfectEssence_EssenceAbyss', 1), target('Rings/IncreasedLife', 4), target('Rings/FireResistance', 4)],
    prices: frozen, runs: 3000, twoSided: true, solve: { whittling: false },
  },
  {
    name: 'held boots, every omen cheap',
    start: rare('Boots_dex_int', [placed('Boots_dex_int/MovementVelocity', 2)], [placed('Boots_dex_int/FireResistance', 3), placed('Boots_dex_int/ColdResistance', 5)]),
    targets: [target('Boots_dex_int/MovementVelocity', 4), target('Boots_dex_int/IncreasedLife', 4), target('Boots_dex_int/FireResistance', 4)],
    prices: cheap(frozen), runs: 1500, slow: true,
  },
  {
    // The third target a suffix, as the spell skill levels were until 1.0 made them prefixes.
    name: 'held wand, every omen cheap',
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1), placed('Wands/IncreasedMana', 8)], [placed('Wands/IncreasedCastSpeed', 2), placed('Wands/Intelligence', 7)]),
    targets: [target('Wands/WandMoreSpellDamage', 2), target('Wands/IncreasedCastSpeed', 2), target('Wands/SpellCriticalStrikeChance', 2)],
    prices: cheap(frozen), runs: 1500, slow: false,
  },
  {
    // Hinekora's Lock priced low enough to be played (it trades near 2,000 divines): the emulator shows the orb's
    // own result, uses the orb only under the plan's line, and otherwise plays the plan's fallback by its own dice.
    // One-sided: the plan's fallbacks include weighted Desecrations, whose offers the solver reads dear (above).
    name: "held wand, Hinekora's Lock cheap",
    start: rare('Wands', [placed('Wands/WandMoreSpellDamage', 1), placed('Wands/IncreasedMana', 8)], [placed('Wands/IncreasedCastSpeed', 2), placed('Wands/Intelligence', 7)]),
    targets: [target('Wands/WandMoreSpellDamage', 2), target('Wands/IncreasedCastSpeed', 2), target('Wands/SpellCriticalStrikeChance', 2)],
    // Without the Omen of Whittling, which the frozen sheet prices too (the held wand above audits it): with both
    // the solve runs ~7 minutes.
    prices: { ...frozen, currency: { ...frozen.currency, hinekora_lock: 20 } }, runs: 3000, lock: true, solve: { whittling: false },
  },
];

/** What every audited craft must satisfy. */
function expectSound(a: CraftAudit, twoSided: boolean): void {
  expect(a.refused).toBeUndefined();
  expect(a.bound).toBe('exact');
  // Every move's outcomes are all there: their odds add up to one (none dropped, none hidden).
  const t = a.result.routes!;
  for (let i = 0; i < t.keys.length; i++) {
    if (t.outStart[i + 1]! === t.outStart[i]!) continue;
    let sum = 0;
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) sum += t.outProb[e]!;
    expect(sum).toBeCloseTo(1, 6);
  }
  // A bone on a full item is drawn as one move, never as its two halves (`foldedOutcomes`, markovRoute.ts).
  expect(a.result.nodes.filter((n) => isPend(n.key))).toEqual([]);
  // A Whittled Chaos is priced on a cautious reading where the state cannot tell which mod is lowest
  // (markovWhittle.ts): the solver takes the worst one, the game the real one. Its odds are not the game's
  // by design, only its cost is checked (below, and it errs dear).
  const exact = a.odds.filter((o) => !o.action.includes('"whittle":true'));
  // No outcome the game reaches is one the solver priced at no chance at all.
  expect(exact.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to} (${x.share})`))).toEqual([]);
  // Each move's odds within the dice. A loose bar: dozens of pairs are checked, and junk families the state
  // counts on average move a share by a point or two (docs/validation.md).
  // A weighted Desecration's three distinct offers are priced on the pool's effective size, not each mod's
  // weight (markovOffer.ts): close, not exact, on a small pool (a held item's one side, above the Mark's
  // floor), so its bar is wider.
  const weighted = (o: { readonly action: string }): boolean => o.action.includes('"desecrate"') && !o.action.includes('"boss"');
  const off = exact.filter((o) => o.maxZ > 6 && o.tv > (weighted(o) ? 0.08 : 0.03));
  expect(off.map((o) => `${o.state} ${o.action} z=${o.maxZ.toFixed(1)} tv=${o.tv.toFixed(3)}`)).toEqual([]);
  // The plan costs no more than the solver says: the dear direction is the one a player pays for. Where
  // nothing is read cautiously, no less either: a weighted Desecration's offers read independently priced
  // white boots 13% dear (z −7 here).
  expect(a.z).toBeLessThan(4);
  if (twoSided) expect(a.z).toBeGreaterThan(-4);
}

describe('the solve, played out against the game', () => {
  for (const c of CASES) {
    it.skipIf(c.slow === true && !FULL)(c.name, () => {
      const a = auditCraft(data, c.prices, c.start, c.targets, {
        runs: c.runs, seed: 7, minSamples: c.minSamples ?? 300, rules: { ...PROJECT_RULES, ...(c.rules ?? {}) }, ...(c.solve ? { solve: c.solve } : {}),
      });
      expect(a.checked.pairs).toBeGreaterThan(0);
      expectSound(a, c.twoSided === true);
      if (c.catalyst) expect([...a.moves.keys()].filter((k) => k.includes('"catalyst"')).length).toBeGreaterThan(0);
      if (c.lock) expect([...a.moves.keys()].filter((k) => k.includes('"lock"')).length).toBeGreaterThan(0);
    }, 300_000);
  }
});
