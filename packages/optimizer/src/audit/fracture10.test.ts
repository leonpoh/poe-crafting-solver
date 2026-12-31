import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../../engine/src/types.ts';
import type { EmulatorEnv } from '../markovReplay.ts';
import { GameEmulator } from './gameEmulator.ts';

// THE 1.0 FRACTURING RULE, PLAYED IN THE GAME EMULATOR (patch notes 1.0.0: "Fracturing Orbs can now only be used on
// a Rare item with at least 4 Fracturable Modifiers"; "Desecrated Modifiers now state that they cannot be
// Fractured"). The planner's side of the same rule is markovFracture.test.ts: each fracturable mod locked with the
// same chance, the bone's mod and desecrated-pool mods never, and none of them counted toward the four.

const data = loadShippedPatch('data/patches/0.5.0');
const emu = new GameEmulator(data);
const wand = data.bases.get('Wands')!;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const placed = (id: string, desecrated = false): PlacedMod => {
  const mod = data.mods.get(id)!;
  return { modId: id, tierName: mod.tiers[0]!.name, ...(desecrated ? { desecrated: true } : {}) };
};
const desSuffix = [...data.mods.values()].find((m) => m.id.startsWith('Wands/') && m.source === 'desecrated' && m.type === 'suffix')!;
const rare = (prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({ ...whiteItem(wand, 82), rarity: 'rare', prefixes, suffixes });
const env = (start: ItemState, seed: number): EmulatorEnv => ({ rng: rng(seed), start, worth: () => 0 });
const P = ['Wands/WandMoreSpellDamage', 'Wands/IncreasedMana', 'Wands/GlobalIncreaseFireSpellSkillGemLevelWeapon'];
const S = ['Wands/IncreasedCastSpeed', 'Wands/Intelligence'];

describe('the 1.0 Fracturing Orb in the game emulator', () => {
  it('refuses an item with only three mods it can lock, whatever else it holds', () => {
    const it3 = rare([placed(P[0]!), placed(P[1]!)], [placed(S[0]!), placed(desSuffix.id)]);
    expect(emu.play({ currency: 'fracture' }, it3, env(it3, 1))).toHaveProperty('illegal');
    const bone = rare([placed(P[0]!), placed(P[1]!), placed(P[2]!, true)], [placed(S[0]!)]); // the bone placed an ordinary prefix
    expect(emu.play({ currency: 'fracture' }, bone, env(bone, 1))).toHaveProperty('illegal');
  });

  it('never locks a desecrated mod and locks each other mod with the same chance, as the planner prices it', () => {
    const item = rare([placed(P[0]!), placed(P[1]!), placed(P[2]!, true)], [placed(S[0]!), placed(S[1]!), placed(desSuffix.id)]);
    const runs = 20_000;
    const locked = new Map<string, number>();
    const e = env(item, 7);
    for (let r = 0; r < runs; r++) {
      const out = emu.play({ currency: 'fracture' }, item, e);
      expect(out).toHaveProperty('item');
      const f = [...(out as { item: ItemState }).item.prefixes, ...(out as { item: ItemState }).item.suffixes].filter((p) => p.fractured);
      expect(f).toHaveLength(1);
      locked.set(f[0]!.modId, (locked.get(f[0]!.modId) ?? 0) + 1);
    }
    expect(locked.has(P[2]!)).toBe(false); // the bone's mod
    expect(locked.has(desSuffix.id)).toBe(false); // a desecrated-pool mod
    for (const id of [P[0]!, P[1]!, S[0]!, S[1]!]) expect(Math.abs(locked.get(id)! / runs - 0.25)).toBeLessThan(0.015);
  });
});
