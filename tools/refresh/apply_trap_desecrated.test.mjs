import { describe, it, expect } from 'vitest';
import { trapDesecrated } from './apply_trap_desecrated.mjs';

// A desecrated mod reaching a trap through its `weapon` tag is copied from a weapon class's row; one the trap rolls
// through `trap` (poe2db's 12, already shipped) and one that never spawns on a trap are left alone.
describe('apply_trap_desecrated', () => {
  const repoeBases = { t: { item_class: 'TrapTool', tags: ['trap', 'two_hand_weapon', 'weapon', 'default'] } };
  const repoeMods = {
    gen: { domain: 'desecrated', text: '[Hit|Hits] with this Weapon Penetrate (15-25)% Fire Resistance', spawn_weights: [{ tag: 'weapon', weight: 1 }, { tag: 'default', weight: 0 }] },
    own: { domain: 'desecrated', text: 'Skills which Throw [Trap|Traps] have +1 Cooldown Use', spawn_weights: [{ tag: 'trap', weight: 1 }, { tag: 'default', weight: 0 }] },
    ring: { domain: 'desecrated', text: '+(5-10) to Spirit', spawn_weights: [{ tag: 'ring', weight: 1 }, { tag: 'default', weight: 0 }] },
  };
  const fresh = () => ({
    mods: { mods: [
      { id: 'Daggers/Desecrated_FireResistancePenetration', type: 'prefix', text: 'Hits with this Weapon Penetrate #% Fire Resistance' },
      { id: 'Traps/Desecrated_TrapAdditionalCooldown', type: 'prefix', text: 'Skills which Throw Traps have +# Cooldown Use' },
    ] },
    bases: { items: [
      { id: 'Daggers', pools: { desecrated: { prefixes: ['Daggers/Desecrated_FireResistancePenetration'], suffixes: [] } } },
      { id: 'Traps', pools: { desecrated: { prefixes: ['Traps/Desecrated_TrapAdditionalCooldown'], suffixes: [] } } },
    ] },
    trade: { mods: { 'Daggers/Desecrated_FireResistancePenetration': [[7, 0, 1]] } },
  });

  it('copies the weapon-tag mod, its trade entry too, once', () => {
    const f = fresh();
    expect(trapDesecrated(f.mods, f.bases, repoeMods, repoeBases, f.trade)).toEqual(['Traps/Desecrated_FireResistancePenetration']);
    expect(f.bases.items[1].pools.desecrated.prefixes).toEqual(['Traps/Desecrated_TrapAdditionalCooldown', 'Traps/Desecrated_FireResistancePenetration']);
    expect(f.mods.mods.find((m) => m.id === 'Traps/Desecrated_FireResistancePenetration')?.text).toContain('Penetrate');
    expect(f.trade.mods['Traps/Desecrated_FireResistancePenetration']).toEqual([[7, 0, 1]]);
    expect(trapDesecrated(f.mods, f.bases, repoeMods, repoeBases, f.trade)).toEqual([]);
  });
});
