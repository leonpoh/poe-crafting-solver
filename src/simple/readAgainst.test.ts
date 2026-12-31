// Bare mod lines pasted into "the item you want" are read against the base the player picked.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readAgainst } from './readAgainst.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('reading bare mod lines against the picked base', () => {
  it('keeps a Genesis Tree ring and reads its tree mods', () => {
    // A Genesis Tree ring shares the plain Rings row's names (apply_genesis.mjs), and the name index leaves it out
    // (`baseNameIndex`): bare lines pasted on it were read on plain Rings, so "% increased Spell Damage" went unread
    // and the page moved the picked base to Rings (2026-12-17).
    for (const id of ['Rings_genesis_caster', 'Rings_genesis_minion']) {
      const text = id.endsWith('caster') ? '+30 to maximum Life\n36% increased Spell Damage' : '+30 to maximum Life';
      const r = readAgainst(data, text, id, 82)!;
      expect(r.baseId).toBe(id);
      expect(r.unresolved).toEqual([]);
      if (id.endsWith('caster')) expect(r.rows.map((row) => row.assumed?.modId)).toContain('Rings_genesis_caster/SpellDamage');
    }
  });

  it('still reads a plain ring on the plain Rings row', () => {
    const r = readAgainst(data, '+30 to maximum Life', 'Rings', 82)!;
    expect(r.baseId).toBe('Rings');
    expect(r.rows.map((row) => row.assumed?.modId).filter(Boolean)).toHaveLength(1);
  });

  it('reads a whole item copy by the base it names, whatever was picked', () => {
    // A copy with its own header names its base; nothing on a ring says the tree grew it, so it reads as a plain ring.
    const copy = 'Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 82\n--------\n+30 to maximum Life';
    expect(readAgainst(data, copy, 'Rings_genesis_caster', 82)!.baseId).toBe('Rings');
    expect(readAgainst(data, copy, 'Amulets', 82)!.baseId).toBe('Rings');
  });

  // A rune's own mods are in no pool of the bare base. Ticked on the page, they were read by neither paste box (2026-12-29).
  it('reads the mods of a rune ticked on the page, in bare lines and on a whole item', () => {
    const lines = '100% increased Physical Damage\n20% increased Explicit Fire Modifier magnitudes';
    const copy = `Item Class: Spears\nRarity: Rare\nDoom Loop\nBarbed Spear\n--------\nItem Level: 82\n--------\n${lines}`;
    for (const text of [lines, copy]) {
      expect(readAgainst(data, text, 'Spears', 82)!.unresolved).toEqual(['20% increased Explicit Fire Modifier magnitudes']);
      const r = readAgainst(data, text, 'Spears', 82, ['thruds-might'])!;
      expect(r.unresolved).toEqual([]);
      expect(r.rows.map((row) => row.assumed?.modId)).toContain('Spears/Rune_destruction_ElementalModifierEffect');
    }
  });
});
