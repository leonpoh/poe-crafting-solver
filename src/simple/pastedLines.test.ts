// The first lines players pasted that the page could not read, as the owner's page listed them (2026-12-25).
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readPastedItem } from '../lib/pasteItem.ts';
import { modLike } from './failedText.ts';
import { readAgainst } from './readAgainst.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const read = (text: string, base: string) => {
  const r = readAgainst(data, text, base, 82)!;
  return { mods: r.rows.map((x) => x.assumed?.modId.split('/')[1]), unread: r.unresolved };
};
const copied = (cls: string, base: string, body: string) => {
  const r = readPastedItem(data, `Item Class: ${cls}\nRarity: Rare\nDoom Loop\n${base}\n--------\nItem Level: 80\n--------\n${body}`)!;
  return { mods: r.rows.map((x) => x.assumed?.modId.split('/')[1]), unread: r.unresolved, skipped: r.skipped };
};

describe('lines players pasted', () => {
  it('reads Light Radius with its other half above it, apart from it, or left out', () => {
    for (const text of ['+50 to Accuracy Rating\n15% increased Light Radius', '+50 to Accuracy Rating\n+100 to maximum Life\n15% increased Light Radius', '15% increased Light Radius']) {
      const r = read(text, 'Helmets_dex');
      expect(r.unread, text).toEqual([]);
      expect(r.mods, text).toContain('LightRadiusAndAccuracy');
    }
    expect(read('15% increased Light Radius', 'Rings')).toEqual({ mods: ['LightRadiusAndManaRegeneration'], unread: [] });
    // A jewel has no such modifier: still said to be unread.
    expect(read('15% increased Light Radius', 'Jewels_ruby').unread).toEqual(['15% increased Light Radius']);
  });

  it('reads an advanced copy that says a value cannot scale, and one whose header was broken over lines', () => {
    expect(copied('Rings', 'Sapphire Ring', '{ Crafted Prefix Modifier "Essences" }\n+20% to Maximum Quality — Unscalable Value')).toMatchObject({ mods: ['PerfectEssence_LocalMaximumQuality'], unread: [] });
    expect(copied('Rings', 'Sapphire Ring', 'Bears the Mark of the Abyssal Lord — Unscalable Value')).toMatchObject({ mods: ['PerfectEssence_EssenceAbyss'], unread: [] });
    expect(copied('Rings', 'Sapphire Ring', '{ Suffix Modifier\n"of the Rainbow" (Tier: 1) — Elemental, Fire, Cold, Lightning, Resistance }\n+11(9-11)% to all Elemental Resistances')).toMatchObject({ mods: ['AllResistances'], unread: [] });
    expect(copied('Bows', 'Gemini Bow', '{ Suffix Modifier "of Radiance" (Tier: 1) — Attack }\n+50(41-60) to Accuracy Rating\n15% increased Light Radius')).toMatchObject({ mods: ['LocalLightRadiusAndAccuracy'], unread: [] });
    expect(copied('Rings', 'Sapphire Ring', 'Grants Skill: Purity of Ice — Unscalable Value\n+100 to maximum Life')).toMatchObject({ mods: ['IncreasedLife'], unread: [], skipped: [{ kind: 'implicit', lines: ['Grants Skill: Purity of Ice'] }] });
  });

  it('leaves out what is no modifier, this page’s own card included, and takes tagged modifiers apart', () => {
    const r = read('Bow\nPrefixes 3 of 3 · Suffixes 3 of 3\nany tier\ndesecrated suffix\nItem level 80\n{ Implicit Modifier }\n+2 to Level of all Projectile Skills S1 22% increased Critical Hit Chance', 'Bows');
    expect(r.unread).toEqual([]);
    expect(r.mods).toEqual(['GlobalIncreaseProjectileSkillGemLevelWeapon', 'LocalCriticalStrikeChance']);
  });

  it('never takes Strike Skills for all Skills, and still knows a critical strike', () => {
    expect(read('+1 to Level of all Strike Skill Gems', 'Amulets')).toEqual({ mods: [], unread: ['+1 to Level of all Strike Skill Gems'] });
    expect(read('30% critical strike chance', 'Amulets').mods).toEqual(['CriticalStrikeChance']);
  });

  it('keeps an item’s own numbers off the list of failed lines', () => {
    expect(modLike(data, ['Rarity: Magic', 'Item Level: 80', 'Physical Damage: 139-209', 'any tier', '{ Implicit Modifier }', '15% increased Light Radius'])).toEqual(['15% increased Light Radius']);
  });

  it('reads a mod list’s "#" as the number: "+# to" is the flat modifier, "#%" the share', () => {
    expect(read('+# to maximum life', 'Amulets')).toEqual({ mods: ['IncreasedLife'], unread: [] });
    expect(read('+# to armour', 'Boots_str')).toEqual({ mods: ['LocalPhysicalDamageReductionRating'], unread: [] });
    expect(read('#% increased armour', 'Boots_str')).toEqual({ mods: ['LocalPhysicalDamageReductionRatingPercent'], unread: [] });
    // An amulet has only the share, so the flat one stays unread rather than becoming it.
    expect(read('+# to armour', 'Amulets')).toEqual({ mods: [], unread: ['+# to armour'] });
  });

  it('knows a site’s damage per second line is no modifier', () => {
    expect(read('Physical DPS: 562.8–861.3\n+50 to Accuracy Rating', 'Bows').unread).toEqual([]);
  });

  it('reads a mod database’s numbered list of a weapon’s own modifiers, "(Local)" and "#" included (2026-12-26)', () => {
    const r = read('1. #% increased Physical Damage (Local)\n2. # to Accuracy Rating (Local)\n3. Adds # to # Lightning Damage (Local)\n4. Adds # to # Physical Damage (Local)\n6. # to Level of all Attack Skills', 'Quarterstaves');
    expect(r.unread).toEqual([]);
    expect(r.mods).toEqual(['LocalPhysicalDamagePercent', 'LocalAccuracyRating', 'LocalLightningDamage', 'LocalPhysicalDamage', 'PerfectEssence_IncreaseSocketedGemLevel']);
    // No amulet modifier says it: still unread.
    expect(read('# to Level of all Attack Skills', 'Amulets').unread).toEqual(['# to Level of all Attack Skills']);
  });

  it('knows an anoint and a base’s own line without their tags are no modifiers (2026-12-26)', () => {
    expect(copied('Amulets', 'Stellar Amulet', 'Allocates Doomsayer\n+100 to maximum Life')).toEqual({ mods: ['IncreasedLife'], unread: [], skipped: [{ kind: 'enchant', lines: ['Allocates Doomsayer'] }] });
    expect(copied('Belts', 'Heavy Belt', 'Has 3 Charm Slot\n+100 to maximum Life')).toMatchObject({ mods: ['IncreasedLife'], unread: [], skipped: [{ kind: 'implicit' }] });
    expect(read('Allocates Doomsayer\n50% reduced Projectile Range\n+50 to Accuracy Rating', 'Bows')).toEqual({ mods: ['LocalAccuracyRating'], unread: [] });
    // Both of these are modifiers.
    expect(read('+1 Charm Slot', 'Belts').unread).toEqual([]);
    expect(read('Allocates a random Notable Passive Skill', 'Body_Armours_str').unread).toEqual([]);
  });

  it('reads the sword’s Sand Disk suffix, which the data lacked (2026-12-26)', () => {
    expect(read('Your Sand Disks are Vampiric\nTrigger Blood Pool when your Sand Disks expire', 'TwoHand_Swords')).toEqual({ mods: ['Blood_SwordVampiricSandDisks1'], unread: [] });
  });

  it('knows a base’s own line, a rune’s and another item’s heading are no modifiers (2026-12-27)', () => {
    const range = '25% increased Melee Strike Range with this weapon';
    expect(read(`${range}\n+50 to Accuracy Rating`, 'Spears')).toEqual({ mods: ['LocalAccuracyRating'], unread: [] });
    // One whose number rolls, on two lines.
    expect(read('Ambushing Hits with this Weapon inflict Corrupted Blood on\nHit equal to 28% of Damage dealt', 'Daggers').unread).toEqual([]);
    // A base that prints no such line: still said to be unread.
    expect(read(range, 'Bows').unread).toEqual([range]);
    const whole = (base: string, body: string) => readAgainst(data, `Item Class: Spears\nRarity: Rare\nDoom Loop\n${base}\n--------\nItem Level: 80\n--------\n${body}\n+50 to Accuracy Rating`, 'Bows', 82)!;
    expect(whole('Grand Spear', range)).toMatchObject({ unresolved: [], skipped: [{ kind: 'implicit', lines: [range] }] });
    expect(whole('Barbed Spear', range).unresolved).toEqual([range]);
    expect(copied('Rings', 'Sapphire Ring', 'Bonded: 20% increased effect of Fully Broken Armour\nCan have 1 additional Crafted Modifier\n+100 to maximum Life'))
      .toMatchObject({ mods: ['IncreasedLife'], unread: [], skipped: [{ kind: 'rune' }] });
    expect(read('Two Hand Sword\nStack Size: 1/10\n+50 to Accuracy Rating', 'TwoHand_Swords').unread).toEqual([]);
    expect(modLike(data, ['--------Item Class: Spears', 'Stack Size: 1/10'])).toEqual([]);
  });

  it('reads this page’s “or better”, a list with arrows, and two lines with a word left out (2026-12-27)', () => {
    expect(read('11% increased Rarity of Items found or better', 'Rings')).toEqual({ mods: ['ItemFoundRarityIncreasePrefix'], unread: [] });
    expect(read('+59 to maximum Energy Shield or better', 'Amulets')).toEqual({ mods: ['EnergyShield'], unread: [] });
    expect(read('+level of chaos skills -> more spell damage -> cast speed -> wither magnitude', 'Wands_chaos').unread).toEqual([]);
    expect(read('+# to level of all physical skills', 'Wands')).toEqual({ mods: ['GlobalIncreasePhysicalSpellSkillGemLevelWeapon'], unread: [] });
    // "All skills" is not all spells.
    expect(read('+3 to level of all skills', 'Wands').unread).toEqual(['+3 to level of all skills']);
    expect(read('20% of damage recouped as life', 'Amulets')).toEqual({ mods: ['DamageTakenGainedAsLife'], unread: [] });
  });

  it('reads a Time-Lost jewel’s 1.0 modifiers with their lead (2026-12-27)', () => {
    expect(read('Small Passive Skills in Radius also grant 2% increased Damage with Swords', 'Jewels_timelost_ruby')).toEqual({ mods: ['JewelRadiusSwordDamage'], unread: [] });
    expect(read('Notable Passive Skills in Radius also grant 4% increased Sand Disk Travel Distance', 'Jewels_timelost_emerald')).toEqual({ mods: ['JewelRadiusSanddiskTravelDistance'], unread: [] });
  });

  it('reads a modifier’s two lines pasted as one (2026-12-28)', () => {
    const hybrid = '+69 to Evasion Rating +23 to maximum Energy Shield';
    expect(read(hybrid, 'Body_Armours_dex_int')).toEqual(read(hybrid.replace(' +23', '\n+23'), 'Body_Armours_dex_int'));
    expect(read(hybrid, 'Body_Armours_dex_int')).toEqual({ mods: ['LocalBaseEvasionRatingAndEnergyShield'], unread: [] });
    // No ring modifier is both.
    expect(read(hybrid, 'Rings').unread).toEqual([hybrid]);
  });

  it('reads one line of an essence’s or a Bloodvial’s two, never one that is a modifier of its own (2026-12-28)', () => {
    expect(read('Gain 9% of Elemental Damage as Extra Cold Damage', 'Wands')).toEqual({ mods: ['PerfectEssence_IncreasedCastSpeed'], unread: [] });
    expect(read('Your Sand Disks are Vampiric', 'TwoHand_Swords')).toEqual({ mods: ['Blood_SwordVampiricSandDisks1'], unread: [] });
    // Half of a bow essence's too, but also a sword's own line and an amulet's modifier.
    expect(read('+10 to all Attributes', 'Bows').unread).toEqual(['+10 to all Attributes']);
  });

  it('knows Thrud’s Might’s line is a rune’s, and takes a glued “local” off (2026-12-28)', () => {
    const r = readAgainst(data, 'Can roll Destruction modifiers\n#% increased Attack Speedlocal', 'Bows', 82)!;
    expect(r).toMatchObject({ unresolved: [], skipped: [{ kind: 'rune', lines: ['Can roll Destruction modifiers'] }] });
    expect(r.rows.map((x) => x.assumed?.modId)).toEqual(['Bows/LocalIncreasedAttackSpeed']);
    // The rune still opens its pool to the lines beside it.
    expect(read('Can roll Destruction modifiers\n18% increased Explicit Fire Modifier magnitudes', 'Bows').unread).toEqual([]);
  });

  it('knows an increase and a speed are shares without their "%", and a damage type is enough beside "add" or "increased" (2026-12-29)', () => {
    expect(read('30 increase movement speed', 'Boots_dex')).toEqual({ mods: ['MovementVelocity'], unread: [] });
    expect(read('30 movement speed', 'Boots_dex')).toEqual({ mods: ['MovementVelocity'], unread: [] });
    expect(read('69 increase armour and evasion', 'Boots_str_dex')).toEqual({ mods: ['LocalArmourAndEvasion'], unread: [] });
    expect(read('# increase critical chance', 'Amulets')).toEqual({ mods: ['CriticalStrikeChance'], unread: [] });
    expect(read('add cold\nadd phys\nincreased phys', 'Bows')).toEqual({ mods: ['LocalColdDamage', 'LocalPhysicalDamage', 'LocalPhysicalDamagePercent'], unread: [] });
    expect(read('add phys', 'Rings')).toEqual({ mods: ['PhysicalDamage'], unread: [] });
    // Any type could be meant, and a number with no word for a share is a flat one still.
    expect(read('add damage\nincreased damage', 'Bows').unread).toEqual(['add damage', 'increased damage']);
    expect(read('30 evasion', 'Amulets').unread).toEqual(['30 evasion']);
  });

  it('reads leech, mana per kill and the attack level in a player’s words (2026-12-29)', () => {
    for (const l of ['# mana leech', 'leech 6% of physical damage as mana']) {
      expect(read(l, 'Rings'), l).toEqual({ mods: ['ManaLeechPermyriad'], unread: [] });
      expect(read(l, 'Bows'), l).toEqual({ mods: ['ManaLeechLocalPermyriad'], unread: [] });
    }
    expect(read('leech life on physical attack', 'Rings')).toEqual({ mods: ['LifeLeechPermyriad'], unread: [] });
    expect(read('mana per enemy killed', 'Bows')).toEqual({ mods: ['ManaGainedFromEnemyDeath'], unread: [] });
    expect(read('+ to level of all attack skills', 'Bows')).toEqual({ mods: ['PerfectEssence_IncreaseSocketedGemLevel'], unread: [] });
    // Life or mana: not said.
    expect(read('leech', 'Rings').unread).toEqual(['leech']);
  });

  it('reads a line whose first letters were not selected (2026-12-29)', () => {
    expect(read('rity of Items found', 'Rings')).toEqual({ mods: ['ItemFoundRarityIncreasePrefix'], unread: [] });
    // "rarity" or "dexterity": nothing says which.
    expect(read('rity', 'Rings').unread).toEqual(['rity']);
  });

  it('reads an advanced copy whose header ran on behind the line before it (2026-12-29)', () => {
    const body = (gap: string) => `{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical, Attack }${gap}178% increased Physical Damage${gap}{ Prefix Modifier "Mercenary's" (Tier: 5) — Damage, Physical, Attack }\n60% increased Physical Damage\n+100 to Accuracy Rating`;
    expect(copied('Bows', 'Gemini Bow', body(' '))).toEqual(copied('Bows', 'Gemini Bow', body('\n')));
    expect(copied('Bows', 'Gemini Bow', body(' '))).toMatchObject({ mods: ['LocalPhysicalDamagePercent', 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating'], unread: [] });
    expect(read(`178% increased Physical Damage { Prefix Modifier "Mercenary's" (Tier: 5) — Damage, Physical, Attack }`, 'Bows')).toEqual({ mods: ['LocalPhysicalDamagePercent'], unread: [] });
  });

  it('reads damage gained as extra, "global" critical lines and armour for elemental damage (2026-12-30)', () => {
    expect(read('damage as extra cold damage', 'Wands')).toEqual({ mods: ['DamageGainedAsCold'], unread: [] });
    // Elemental damage as extra cold is another modifier's line: never read as the one above.
    expect(read('elemental damage as extra cold damage', 'Wands').unread).toEqual(['elemental damage as extra cold damage']);
    expect(read('16% increased global critical strike chance\n+25% to global critical strike multiplier', 'Amulets')).toEqual({ mods: ['CriticalStrikeChance', 'CriticalStrikeMultiplier'], unread: [] });
    expect(read('+ 35 armour also applies to elemental damage', 'Body_Armours_str').unread).toEqual([]);
  });

  it('leaves out the game’s own explanation of a word, and takes two sentences apart (2026-12-30)', () => {
    expect(read('+100 to maximum Life\n(Recently refers to the past 4 seconds)', 'Rings')).toEqual({ mods: ['IncreasedLife'], unread: [] });
    expect(read('+3 level of spell skill. +70% spell damage', 'Wands')).toEqual({ mods: ['GlobalIncreaseSpellSkillGemLevelWeapon', 'WandMoreSpellDamage'], unread: [] });
  });

  it('reads a sceptre’s damage for allies from a list, "x to y" or "# to #" for its numbers (2026-12-31)', () => {
    const list = (n: string) => `3. Allies in your Presence deal ${n} added Attack Physical Damage\n4. Allies in your Presence deal ${n} added Attack Lightning Damage`;
    for (const n of ['# to #', 'x to y']) expect(read(list(n), 'Sceptres'), n).toEqual({ mods: ['AlliesInPresenceAddedPhysicalDamage', 'AlliesInPresenceAddedLightningDamage'], unread: [] });
    // A wand has none of them.
    expect(read('Allies in your Presence deal # to # added Attack Fire Damage', 'Wands').unread).toHaveLength(1);
  });

  it('reads "more spell" without its "%" or "damage", and "fractured" behind a line without its brackets (2026-12-31)', () => {
    for (const l of ['- 52 more spell damage', '57% more spell']) expect(read(l, 'Wands'), l).toEqual({ mods: ['WandMoreSpellDamage'], unread: [] });
    // Nothing says it is the damage.
    expect(read('57% spell', 'Wands').unread).toEqual(['57% spell']);
    expect(read('+61 to spirit fractured', 'Body_Armours_str')).toEqual(read('+61 to spirit (fractured)', 'Body_Armours_str'));
    expect(read('+61 to spirit fractured', 'Body_Armours_str')).toEqual({ mods: ['BaseSpirit'], unread: [] });
  });

  it('reads a guide’s remark on priority, "add level to", a list’s slowing potency and a line with the next item glued on (2027-01-01)', () => {
    expect(read('- attack speed (low priority)', 'Bows')).toEqual({ mods: ['LocalIncreasedAttackSpeed'], unread: [] });
    expect(read('add level to melee skills', 'Gloves_str')).toEqual(read('+ to level of all melee skills', 'Gloves_str'));
    expect(read('add level to melee skills', 'Gloves_str')).toEqual({ mods: ['GlobalIncreaseMeleeSkillGemLevel'], unread: [] });
    // Melee or attack: not said.
    expect(read('- + to level of melee / attack', 'Gloves_str').unread).toHaveLength(1);
    expect(read('6. #% increased slowing potency of debuffs on you', 'Boots_str')).toEqual(read('#% reduced slowing potency of debuffs on you', 'Boots_str'));
    expect(read('#% reduced slowing potency of debuffs on you', 'Boots_str').unread).toEqual([]);
    // With a number it says the opposite of what the modifier does.
    expect(read('20% increased slowing potency of debuffs on you', 'Boots_str').unread).toHaveLength(1);
    // Until 2027-01-02 this line was dropped without a word.
    expect(read('25% chance to gain onslaught on killiitem class: daggers', 'Daggers')).toEqual({ mods: ['PerfectEssence_Onslaught'], unread: [] });
  });

  it('reads a tier list’s "highest available", impales and mana cost efficiency said short (2027-01-02)', () => {
    expect(read('+2 to level of all attack skills highest available', 'Bows')).toEqual(read('+2 to level of all attack skills', 'Bows'));
    expect(read('+2 to level of all attack skills highest available', 'Bows').unread).toEqual([]);
    for (const l of ['+20–30 maximum impales', '+20–30 maximum impales highest available']) expect(read(l, 'Daggers').unread, l).toEqual([]);
    expect(read('18 mana cost efficiency', 'Foci')).toEqual(read('18% increased Mana Cost Efficiency', 'Foci'));
    expect(read('18 mana cost efficiency', 'Foci').unread).toEqual([]);
  });
});
