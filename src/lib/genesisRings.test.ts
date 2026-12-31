// The rings the Genesis Tree grows (tools/refresh/apply_genesis.mjs): "% increased Spell Damage" and the other
// caster mods are ordinary prefixes and suffixes on them, but only the tree's tag lets a ring roll them.
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { baseNameIndex } from '../../packages/engine/src/baseLookup.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { optimize } from './engine.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const eng = { data, prices: loadPrices('data/patches/0.5.0') };
const SPELL = 'Rings_genesis_caster/SpellDamage';

describe('Genesis Tree rings', () => {
  it('offers Spell Damage on the caster ring only, with estimated weights', () => {
    const caster = data.bases.get('Rings_genesis_caster')!;
    expect(caster.genesis).toBe('caster');
    expect(caster.assumedWeights).toBe(true);
    expect(caster.pools.normal.prefixes).toContain(SPELL);
    expect(data.bases.get('Rings')!.pools.normal.prefixes.some((id) => /Spell/.test(id))).toBe(false);
    expect(data.bases.get('Rings_genesis_minion')!.pools.normal.prefixes).toContain('Rings_genesis_minion/MinionDamage');
    expect(data.mods.get(SPELL)!.tiers.every((t) => t.weightSource === 'default')).toBe(true);
  });

  it('keeps every plain ring mod on the tree rows', () => {
    const plain = data.bases.get('Rings')!.pools;
    for (const id of ['Rings_genesis_caster', 'Rings_genesis_minion']) {
      const row = data.bases.get(id)!.pools;
      expect(row.normal.prefixes.slice(0, plain.normal.prefixes.length)).toEqual(plain.normal.prefixes);
      expect(row.normal.suffixes.slice(0, plain.normal.suffixes.length)).toEqual(plain.normal.suffixes);
      expect(row.desecrated).toEqual(plain.desecrated);
    }
  });

  it('never reads a pasted ring as a tree ring: nothing on the item says the tree grew it', () => {
    expect(baseNameIndex(data).get('unset ring')).toEqual(['Rings']);
  });

  it('plans Spell Damage on the caster ring, and says the odds are an estimate', () => {
    const r = optimize(eng, 'Rings_genesis_caster', 82, [{ modId: SPELL, tierDisplay: 99 }]);
    expect(r.frontier.length).toBeGreaterThan(0);
    expect(r.assumedOdds).toBe(true);
  }, 300_000);
});

describe('Genesis Tree belts (2026-12-18)', () => {
  const LEVEL = 'Belts_genesis_minion/GlobalIncreaseMinionSpellSkillGemLevel';
  it('offers +# to Level of all Minion Skills on the minion belt only, with estimated weights', () => {
    const minion = data.bases.get('Belts_genesis_minion')!;
    expect(minion).toMatchObject({ genesis: 'minion', assumedWeights: true, category: 'Belts' });
    expect(minion.pools.normal.suffixes).toContain(LEVEL);
    expect(data.bases.get('Belts')!.pools.normal.suffixes.some((id) => /Minion/.test(id))).toBe(false);
    expect(data.bases.get('Belts_genesis_caster')!.pools.normal.prefixes).toContain('Belts_genesis_caster/SpellDamageDuringManaFlaskEffect');
    expect(data.mods.get(LEVEL)!.tiers.every((t) => t.weightSource === 'default')).toBe(true);
  });

  it('keeps every plain belt mod on the tree rows, and a pasted belt reads as a plain one', () => {
    const plain = data.bases.get('Belts')!.pools;
    for (const id of ['Belts_genesis_caster', 'Belts_genesis_minion']) {
      const row = data.bases.get(id)!.pools;
      expect(row.normal.prefixes.slice(0, plain.normal.prefixes.length)).toEqual(plain.normal.prefixes);
      expect(row.normal.suffixes.slice(0, plain.normal.suffixes.length)).toEqual(plain.normal.suffixes);
    }
    expect(baseNameIndex(data).get('long belt')).toEqual(['Belts']);
  });
});
