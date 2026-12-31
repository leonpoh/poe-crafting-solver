import { describe, it, expect } from 'vitest';
import { GENESIS_ASSUMED_WEIGHT, applyGenesis, genesisFor } from './apply_genesis.mjs';

// The Genesis Tree ring builder on a hand-made RePoE: which mods the tree's tag adds to a ring.
const mod = (spawn, extra = {}) => ({
  domain: 'item', generation_type: 'prefix', type: 'SpellDamageRing', groups: ['SpellDamage'], name: 'Runic', required_level: 82,
  stats: [{ id: 'spell_damage_+%', min: 35, max: 39 }], text: '(35-39)% increased [Spell] Damage', implicit_tags: ['caster'],
  spawn_weights: spawn, ...extra,
});
const treeOnly = mod([{ tag: 'belt', weight: 0 }, { tag: 'genesis_tree_caster', weight: 1 }, { tag: 'default', weight: 0 }]);
const lowTier = mod(treeOnly.spawn_weights, { name: 'Apprentice\'s', required_level: 9, stats: [{ id: 'spell_damage_+%', min: 6, max: 9 }] });
const ringSaysNo = mod([{ tag: 'ring', weight: 0 }, { tag: 'genesis_tree_caster', weight: 1 }, { tag: 'default', weight: 0 }], { type: 'SpellCooldownRecovery' });
const everyRing = mod([{ tag: 'ring', weight: 1 }, { tag: 'genesis_tree_caster', weight: 1 }, { tag: 'default', weight: 0 }], { type: 'ManaRegeneration' });
const carved = { ...treeOnly, domain: 'desecrated' };
const repoe = { SpellDamageRing8: treeOnly, SpellDamageRing1: lowTier, SpellCooldownRecovery1: ringSaysNo, ManaRegeneration1: everyRing, Carved: carved };
const ringTags = new Set(['ring', 'default']);

describe('a Genesis Tree ring', () => {
  it('takes the mods that spawn only once the tree\'s tag is added, read first-tag-wins', () => {
    const { groups, removed } = genesisFor(repoe, ringTags, 'genesis_tree_caster');
    // Not a mod every ring rolls already, not one whose `ring` entry says no first, not a carved one.
    expect(groups.map((g) => g.map(([rid]) => rid).sort())).toEqual([['SpellDamageRing1', 'SpellDamageRing8']]);
    expect(removed).toEqual([]);
  });

  it('is the Rings row plus those mods, at the assumed weight, and owns no other row', () => {
    const rings = { id: 'Rings', name: 'Rings', category: 'Rings', bases: ['Unset Ring'], pools: {
      normal: { prefixes: ['Rings/IncreasedLife'], suffixes: ['Rings/ManaRegeneration'] }, desecrated: { prefixes: [], suffixes: ['Rings/D'] } } };
    const items = [rings, { id: 'Rings_genesis_caster', stale: true }, { id: 'Belts' }];
    const mods = [{ id: 'Rings_genesis_caster/Old' }, { id: 'Rings/IncreasedLife' }];
    const out = applyGenesis(items, mods, repoe, { r: { name: 'Unset Ring', tags: ['ring', 'default'] } });
    expect(out.items.map((b) => b.id)).toEqual(['Rings', 'Rings_genesis_caster', 'Belts']); // no minion mods here: no row
    const row = out.items[1];
    expect(row).toMatchObject({ genesis: 'caster', assumedWeights: true, bases: ['Unset Ring'], category: 'Rings' });
    expect(row.pools.normal.prefixes).toEqual(['Rings/IncreasedLife', 'Rings_genesis_caster/SpellDamageRing']);
    expect(row.pools.desecrated).toEqual(rings.pools.desecrated);
    expect(out.mods.map((m) => m.id)).toEqual(['Rings/IncreasedLife', 'Rings_genesis_caster/SpellDamageRing']);
    const added = out.mods[1];
    expect(added).toMatchObject({ source: 'normal', type: 'prefix', family: 'SpellDamage' });
    expect(added.tiers.map((t) => [t.ilvl, t.weight, t.weightSource])).toEqual([[9, GENESIS_ASSUMED_WEIGHT, 'default'], [82, GENESIS_ASSUMED_WEIGHT, 'default']]);
  });
});
