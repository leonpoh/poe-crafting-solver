import { describe, it, expect } from 'vitest';
import { loadPatch } from './loadPatch.ts';
import { resolveProfileItems, type SourceItem } from './profileItems.ts';

/**
 * Lines the reader missed on 240 top poe.ninja characters (2026-12-18, the popular-items pipeline), each
 * shaped from a real item of that read. They need what ships — Genesis Tree rows, rune pools, 1.0 tiers —
 * so they read the shipped data, not the frozen copy.
 */
const data = loadPatch('data/patches/0.5.0');
const rare = (baseType: string, mods: NonNullable<SourceItem['mods']>, desecratedMods?: string[]): SourceItem => ({
  name: 'Test', baseType, rarity: 'Rare', ilvl: 81, inventoryId: 'Ring', mods,
  ...(desecratedMods ? { desecratedMods } : {}),
});
const one = (item: SourceItem) => resolveProfileItems(data, [item]).items[0]!;

describe('a fractured essence modifier', () => {
  // A Fracturing Orb can lock an Essence of the Breach's "+20% to Maximum Quality"; poe.ninja then files the
  // essence's id under fractured, with a stat no rolled mod carries.
  it('reads from the game id when the stats place nothing', () => {
    const item = one(rare('Solar Amulet', { fractured: [{ id: 'EssenceBreach', stats: { 'local_maximum_quality_+': 20 } }] }));
    expect(item.unresolved).toEqual([]);
    expect(item.mods).toHaveLength(1);
    expect(item.mods[0]!.fractured).toBe(true);
  });

  // A fractured ORDINARY mod shares its id with an essence twin; the id is a fallback only.
  it('keeps a fractured ordinary modifier the ordinary one', () => {
    const item = one(rare('Gold Ring', { fractured: [{ id: 'ChaosResist1', stats: { 'base_chaos_damage_resistance_%': 5 } }] }));
    expect(item.mods.map((m) => m.modId)).toEqual(['Rings/ChaosResistance']);
  });
});

describe('a ring the Breach Genesis Tree grew', () => {
  // Nothing on the item says the tree grew it; only its minion mods do. The plain Rings row can't read them.
  it('is read on the tree row that rolls its minion mods', () => {
    const item = one(rare('Prismatic Ring', { explicit: [
      { id: 'MinionDamage6', stats: { 'minion_damage_+%': 24 } },
      { id: 'MinionAttackSpeedAndCastSpeed2', stats: { 'minion_attack_and_cast_speed_+%': 6 } },
      { id: 'IncreasedLife7', stats: { base_maximum_life: 107 } },
    ] }));
    expect(item.unresolved).toEqual([]);
    expect(item.baseId).not.toBe('Rings');
    expect(data.bases.get(item.baseId)?.genesis).toBeDefined();
  });

  it('stays on the plain row when the plain row reads everything', () => {
    const item = one(rare('Prismatic Ring', { explicit: [{ id: 'IncreasedLife7', stats: { base_maximum_life: 107 } }] }));
    expect(item.baseId).toBe('Rings');
  });
});

describe('a desecrated line the text leaves open', () => {
  // "15% increased Rarity of Items found" prints alike for the prefix and the suffix; the id settles it.
  it('is settled by the structured entry', () => {
    const item = one(rare('Amethyst Ring',
      { desecrated: [{ id: 'ItemFoundRarityIncreasePrefix2', stats: { 'base_item_found_rarity_+%': 15 } }] },
      ['15% increased [ItemRarity|Rarity of Items] found']));
    expect(item.unresolved).toEqual([]);
    expect(item.mods).toHaveLength(1);
    expect(data.mods.get(item.mods[0]!.modId)?.type).toBe('prefix');
  });
});

describe('a rune modifier filed as desecrated', () => {
  // Kolr's Hunt's "Can roll Marksman modifiers": poe.ninja lists the rolled mod among the desecrated ones.
  it('is read from the base’s rune pools', () => {
    const item = one(rare('Barbed Bracers',
      { desecrated: [{ id: 'MarksmanInfluenceSurpassingChanceAdditionalProjectiles1', stats: { 'chance_to_fire_1_additional_projectile_%_with_rollover': 33 } }] },
      ['+33% [Surpassing] chance to fire an additional [Projectile]']));
    expect(item.unresolved).toEqual([]);
    expect(item.mods.map((m) => data.mods.get(m.modId)?.rune)).toEqual(['kolrs-hunt']);
    expect(item.mods[0]!.desecrated).toBe(false);
  });
});

describe('a desecrated mod on an item below level 65', () => {
  // Real (2026-12-18): an ilvl 52 Gold Ring with Amanamu's Fire and Chaos Resistances. The data gates every
  // desecrated mod at 65; the reader reads what the item holds.
  const ring = (ilvl: number): SourceItem => ({ ...rare('Gold Ring',
    { desecrated: [{ id: 'AbyssModArmourJewelleryAmanamuSuffixFireChaosResistance', stats: { 'fire_and_chaos_damage_resistance_%': 14 } }] },
    ['+14% to Fire and Chaos Resistances']), ilvl });

  it('is read anyway', () => {
    const item = one(ring(52));
    expect(item.unresolved).toEqual([]);
    expect(item.mods.map((m) => [m.modId, m.desecrated])).toEqual([['Rings/Desecrated_FireAndChaosDamageResistance', true]]);
  });

  it('reads the same at level 82', () => {
    expect(one(ring(82)).mods.map((m) => m.modId)).toEqual(['Rings/Desecrated_FireAndChaosDamageResistance']);
  });
});

describe('a hybrid Alloy craft', () => {
  // Celestial Alloy prints its fixed "+1 to Level of all Spell Skills" inline; Transcendent Alloy's two rolls
  // come in the other order from RePoE's. apply_codes.mjs now joins both (2026-12-18).
  it('reads Celestial Alloy on a wand', () => {
    const item = one(rare('Searing Wand', { crafted: [{ id: 'AlloySpellLevelManaHybrid1', stats: { base_maximum_mana: 174, 'spell_skill_gem_level_+': 1 } }] }));
    expect(item.unresolved).toEqual([]);
    expect(item.mods.map((m) => m.modId)).toEqual([expect.stringMatching(/\/PerfectEssence_IncreasedMana$/)]);
  });

  it('reads Transcendent Alloy on a focus', () => {
    const item = one(rare('Tasalian Focus', { crafted: [{ id: 'AlloyCastSpeedDamageAsExtraColdHybridOneHand1', stats: { 'base_cast_speed_+%': 31, 'non_skill_base_elemental_damage_%_to_gain_as_cold': 7 } }] }));
    expect(item.unresolved).toEqual([]);
    expect(item.mods.map((m) => m.modId)).toEqual(['Foci/PerfectEssence_IncreasedCastSpeed']);
  });
});

describe('a belt the Breach Genesis Tree grew', () => {
  // Real (2026-12-18): minion belts on top minion builds, "Minions have #% increased maximum Life".
  it('is read on the tree belt row', () => {
    const item = one(rare('Long Belt', { explicit: [{ id: 'MinionLifeRing4', stats: { 'minion_maximum_life_+%': 25 } }] }));
    expect(item.unresolved).toEqual([]);
    expect(item.baseId).toBe('Belts_genesis_minion');
  });
});
