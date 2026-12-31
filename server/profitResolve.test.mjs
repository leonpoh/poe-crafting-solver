import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { craftableIds, itemResolver, usableItems } from './profitResolve.mjs';
import { loadPatch } from '../packages/engine/src/loadPatch.ts';

const ok = () => ({ baseId: 'B', baseName: 'b', slot: 'Ring', level: 80, mods: [{ modId: 'a', tierDisplay: 1 }, { modId: 'c', tierDisplay: 2 }], unresolved: [], familyConflict: [], corrupted: false, runes: [] });

const profile = JSON.parse(readFileSync('packages/engine/src/__fixtures__/profile-fubgun.json', 'utf8'));
const items = profile.items.map((x) => x.itemData ?? x);

describe('itemResolver', () => {
  it('works out the rare items of a poe.ninja character against the full game data', () => {
    const out = itemResolver('data/patches/0.5.0')(items);
    expect(out.length).toBeGreaterThan(3);
    for (const it of out) {
      expect(it.mods.length).toBeGreaterThanOrEqual(2);
      expect(Object.keys(it).sort()).toEqual(['baseId', 'baseName', 'level', 'mods', 'slot']);
      for (const m of it.mods) expect(Object.keys(m).sort()).toEqual(['modId', 'tierDisplay']);
    }
  });
  it('gives nothing for junk', () => {
    const r = itemResolver('data/patches/0.5.0');
    expect(r('nope')).toEqual([]);
    expect(r([{ nonsense: true }])).toEqual([]);
  });
});

describe('usableItems', () => {
  it('leaves out corrupted, partly read, clashing and one-mod items', () => {
    const o = ok();
    expect(usableItems([o])).toHaveLength(1);
    expect(usableItems([{ ...o, corrupted: true }, { ...o, unresolved: ['x'] }, { ...o, familyConflict: ['a'] }, { ...o, mods: o.mods.slice(0, 1) }])).toEqual([]);
  });
});

describe('craftableIds', () => {
  it('keeps rolled, desecrated and Perfect Essence mods (a finished item is grouped whole), leaves out what the page refuses', async () => {
    const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
    const data = loadPatch('data/patches/0.5.0');
    const ids = craftableIds(data, 'Amulets');
    expect(ids.has('Amulets/IncreasedLife')).toBe(true);
    expect(ids.has('Amulets/Desecrated_GlobalSkillGemQuality')).toBe(true);
    // The top build's finished Absent Amulet holds this one (2026-12-07): leaving it out dropped the item that pays.
    expect(ids.has('Amulets/PerfectEssence_AllDefences')).toBe(true);
    expect(ids.has('Amulets/Altered_FireSpellBaseCriticalChance')).toBe(false);
    const out = usableItems([{ ...ok(), baseId: 'Amulets', mods: [{ modId: 'Amulets/IncreasedLife', tierDisplay: 1 }, { modId: 'Amulets/Altered_FireSpellBaseCriticalChance', tierDisplay: 1 }, { modId: 'Amulets/FireResistance', tierDisplay: 2 }] }], (b) => craftableIds(data, b));
    expect(out[0].mods.map((m) => m.modId)).toEqual(['Amulets/IncreasedLife', 'Amulets/FireResistance']);
  });
});

// +2 to Level of all Projectile Skills on gloves is a Kolr's Hunt (Marksman) mod, and a player keeps it after the rune
// is swapped out. Before 2026-12-07 the line was unresolved and the whole pair of gloves was dropped from Profit crafts.
describe("Kolr's Hunt gloves", () => {
  const gloves = {
    name: 'Kolr Grip', baseType: 'Knightly Mitts', ilvl: 82, rarity: 'Rare', corrupted: false, inventoryId: 'Gloves',
    mods: { explicit: [
      { id: 'MarksmanInfluenceProjectileSkills2', stats: { 'projectile_skill_gem_level_+': 2 } },
      { id: 'IncreasedLife8', stats: { base_maximum_life: 110 } },
      { id: 'ColdResist7', stats: { 'base_cold_damage_resistance_%': 40 } },
    ] },
  };
  it('reads the +2 Projectile Skills line, with no rune in the socket, as its best tier', () => {
    const [it] = itemResolver('data/patches/0.5.0')([gloves]);
    expect(it?.mods.map((m) => m.modId)).toContain('Gloves_str/Rune_marksman_IncreaseSocketedGemLevel_projectile_skill_gem_level');
    expect(it?.mods.find((m) => m.modId.includes('projectile_skill_gem_level'))?.tierDisplay).toBe(1);
  });
  it('lets a craft aim for the Marksman mods', () => {
    const ok = craftableIds(loadPatch('data/patches/0.5.0'), 'Gloves_str');
    expect(ok.has('Gloves_str/Rune_marksman_IncreaseSocketedGemLevel_projectile_skill_gem_level')).toBe(true);
    expect(ok.has('Gloves_str/Rune_marksman_IncreaseSocketedGemLevel')).toBe(true);
  });
});
