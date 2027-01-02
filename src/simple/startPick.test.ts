// A picked item is planned from the text it is written as (startPick.ts), so every mod a base can have must come back as itself.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { runesFor } from '../../packages/engine/src/runes.ts';
import { readAgainst } from './readAgainst.ts';
import { offeredMods } from './keepMods.ts';
import { pickable } from './useModSearch.ts';
import { listBases } from '../lib/engine.ts';
import { canBeMagic, fracturedOn, noRoom, pickBase, pickLimits, pickOf, pickText, rarityOf, tiersAt, withMod, type PickedMod, type StartPick } from './startPick.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const SWORD = 'TwoHand_Swords';
const mod = (base: string, text: string, type?: string) => { const { prefixes, suffixes } = offeredMods(data, base, []); return [...prefixes, ...suffixes].find((m) => m.text === text && (!type || m.type === type))!; };

describe('a picked item, written out and read back', () => {
  // Every mod of every base at its best and its worst tier: one base of each kind here, all of them with PICK_SCAN=1.
  const seen = new Set<string>();
  const bases = listBases(data).map((b) => data.bases.get(b.id)!).filter((b) => b.genesis === undefined && (process.env.PICK_SCAN === '1' || (!seen.has(b.category) && seen.add(b.category))));
  it.each(bases.map((b) => b.id))('%s: every mod comes back as itself, at its tier', (id) => {
    const base = data.bases.get(id)!;
    const runes = runesFor(base).map((r) => r.id);
    const { prefixes, suffixes } = offeredMods(data, id, runes);
    const wrong: string[] = [];
    for (const m of pickable([...prefixes, ...suffixes])) {
      for (const t of new Set([1, m.tiers.length])) {
        const pick: StartPick = { mods: withMod(data, [], m.id, t), rare: true };
        const text = pickText(data, id, base.bases![0]!, 100, pick);
        const back = pickOf(data, id, 100, text, readAgainst(data, text, id, 100, runes))?.mods;
        // Two of a mace's desecrated mods say the same words with the same numbers: either is the mod picked.
        const same = back?.length === 1 && data.mods.get(back[0]!.modId)!.text === m.text && back[0]!.tierDisplay === t && back[0]!.fractured === pick.mods[0]!.fractured;
        if (!same) wrong.push(`${m.id} tier ${t}: ${JSON.stringify(back)}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('a whole item: its level, rarity, order and fractured mod', () => {
    const phys = mod(SWORD, '#% increased Physical Damage'), str = mod(SWORD, '+# to Strength');
    const pick: StartPick = { mods: fracturedOn(withMod(data, withMod(data, [], phys.id, 1), str.id, 5), phys.id, true), rare: false };
    const text = pickText(data, SWORD, 'Greatsword', 79, pick);
    expect(text).toContain('Rarity: Rare');
    const read = readAgainst(data, text, SWORD, 82);
    expect([read?.baseName, read?.level, read?.rarity]).toEqual(['Greatsword', 79, 'rare']);
    expect(pickOf(data, SWORD, 82, text, read)).toEqual({ ...pick, rare: true });
    // A copy from the game is no pick: its numbers are its own.
    const game = text.replace('175%', '171%');
    expect(game).not.toBe(text);
    expect(pickOf(data, SWORD, 82, game, readAgainst(data, game, SWORD, 82))).toBeUndefined();
  });
});

describe('what an item can hold', () => {
  const pre = offeredMods(data, SWORD, []).prefixes.filter((m) => m.source === 'normal');
  const suf = offeredMods(data, SWORD, []).suffixes.filter((m) => m.source === 'normal');
  const fill = (from: typeof pre, n: number): PickedMod[] => from.reduce<PickedMod[]>((all, m) => (all.length < n && !noRoom(data, SWORD, [], all, m.id) ? withMod(data, all, m.id, m.tiers.length) : all), []);

  it('three mods a side, none of them of one kind', () => {
    const full = fill(pre, 9);
    expect(full).toHaveLength(3);
    const other = pre.find((m) => noRoom(data, SWORD, [], full, m.id)?.k === 'full')!;
    expect(noRoom(data, SWORD, [], full, other.id)).toEqual({ k: 'full', side: 'prefix', most: 3 });
    expect(noRoom(data, SWORD, [], full, suf[0]!.id)).toBeUndefined();
    expect(noRoom(data, SWORD, [], full, full[0]!.modId)).toEqual({ k: 'kind', other: full[0]!.modId });
  });
  it('a Magic item: one a side, and nothing fractured', () => {
    const two = [...fill(pre, 1), ...fill(suf, 1)];
    expect(canBeMagic(data, SWORD, two)).toBe(true);
    expect(rarityOf(data, SWORD, { mods: two, rare: false })).toBe('magic');
    expect(rarityOf(data, SWORD, { mods: two, rare: true })).toBe('rare');
    expect(canBeMagic(data, SWORD, fill(pre, 2))).toBe(false);
    expect(canBeMagic(data, SWORD, fracturedOn(two, two[0]!.modId, true))).toBe(false);
  });
  it('Fractured moves from one mod to the other, and sticks to a mod that always is', () => {
    const two = fill(pre, 2);
    const first = fracturedOn(two, two[0]!.modId, true);
    expect(fracturedOn(first, two[1]!.modId, true).map((m) => m.fractured)).toEqual([undefined, true]);
    const blood = offeredMods(data, 'Rings', []).suffixes.find((m) => m.source === 'bloodforged')!;
    expect(withMod(data, [], blood.id, 1)[0]!.fractured).toBe(true);
  });
  it('a Genesis Tree row is its plain one, a low item level has fewer tiers, and a rune can make room', () => {
    expect(pickBase('Rings_genesis_caster')).toBe('Rings');
    const phys = mod(SWORD, '#% increased Physical Damage');
    expect(tiersAt(phys, 100)).toHaveLength(phys.tiers.length);
    expect(tiersAt(phys, 1).every((t) => t.ilvl <= 1)).toBe(true);
    expect(tiersAt(phys, 1, 1)[0]!.display).toBe(1);
    expect(pickLimits(data, SWORD, [], []).suffixes).toBe(3);
  });
});
