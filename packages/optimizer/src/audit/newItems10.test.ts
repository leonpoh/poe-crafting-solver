import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import { bossOmenAllowed, desecrationBoneFor } from '../../../engine/src/probability.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import type { TierTarget } from '../optimize.ts';
import { auditCraft } from './auditCraft.ts';
import { PROJECT_RULES } from './gameEmulator.ts';

// THE ITEM CLASSES PATH OF EXILE 2 1.0 ADDS (2026-12-11): one-hand and two-hand swords, daggers and traps
// (tools/refresh/refresh.mjs EXTRA_BASES). Nobody publishes a sword's or a trap's spawn weights yet, so every tier of theirs is
// estimated (apply_weights.mjs 'other-weapon') and the base says so. poe2db published the daggers' (read 2026-12-30).
// Each class gets one craft from white, solved and then played out by the game emulator, which is written
// apart from the solver: no move the game refuses, no outcome priced at no chance, odds within the dice.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const NEW = ['OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Traps'] as const;

function target(id: string, n: number): TierTarget {
  const len = data.mods.get(id)!.tiers.length;
  return { modId: id, minTierIndex: Math.max(0, len - Math.min(n, len)) };
}

describe('the 1.0 item classes', () => {
  it('each is one row answering to its real bases, every weight published or estimated, and said so', () => {
    for (const id of NEW) {
      const b = data.bases.get(id);
      expect(b, id).toBeDefined();
      expect(b!.assumedWeights, id).toBe(id === 'Daggers' ? undefined : true);
      expect((b!.bases ?? []).length, id).toBeGreaterThan(10);
      const ids = [...b!.pools.normal.prefixes, ...b!.pools.normal.suffixes];
      expect(b!.pools.normal.prefixes.length, id).toBeGreaterThan(5);
      expect(b!.pools.normal.suffixes.length, id).toBeGreaterThan(10);
      for (const m of ids) {
        const mod = data.mods.get(m)!;
        expect(mod.text, m).toBeTruthy();
        for (const t of mod.tiers) {
          // Never poe2db's placeholder 1, which would make the tier ~1000x rarer than its neighbours.
          expect(t.weight, m).toBeGreaterThan(1);
          if (id === 'Daggers') expect(t.weightSource, m).toBeUndefined(); else expect(t.weightSource, m).toBeDefined();
        }
      }
    }
    expect(data.bases.get('OneHand_Swords')!.bases).toContain('Broadsword');
    expect(data.bases.get('Daggers')!.bases).toContain('Cinquedea'); // 1.0 dropped the Kris Knife
    expect(data.bases.get('Traps')!.bases).toContain('Clay Trap');
  });

  it('swords and daggers take the Jawbone and the boss omens; so does a trap', () => {
    for (const id of ['OneHand_Swords', 'TwoHand_Swords', 'Daggers']) {
      expect(desecrationBoneFor(id)).toBe('jawbone');
      expect(bossOmenAllowed(id)).toBe(true);
      const b = data.bases.get(id)!;
      // 18 since poe2db's 1.0 pages (6 while they were read off the older weapons' pages).
      expect(b.pools.desecrated.prefixes.length + b.pools.desecrated.suffixes.length, id).toBe(18);
      expect(b.pools.essence.prefixes.length + b.pools.essence.suffixes.length, id).toBeGreaterThan(10);
    }
    // A 1.0 trap base carries `two_hand_weapon, weapon` (RePoE-fork, read 2026-12-17), so a Jawbone ("Desecrates a
    // Rare Weapon or Quiver") takes it, boss omens too ("Weapon or Jewellery").
    expect(desecrationBoneFor('Traps')).toBe('jawbone');
    expect(bossOmenAllowed('Traps')).toBe(true);
    const trap = data.bases.get('Traps')!;
    // poe2db's trap page lists 12; the 6 general weapon ones spawn on its `weapon` tag too (apply_trap_desecrated.mjs).
    expect(trap.pools.desecrated.prefixes.length + trap.pools.desecrated.suffixes.length).toBe(18);
    expect(trap.pools.desecrated.prefixes).toContain('Traps/Desecrated_FireResistancePenetration');
  });

  const CASES: readonly { readonly name: string; readonly base: string; readonly targets: readonly TierTarget[] }[] = [
    { name: 'one-hand sword: physical damage, attack speed', base: 'OneHand_Swords',
      targets: [target('OneHand_Swords/LocalPhysicalDamagePercent', 4), target('OneHand_Swords/LocalIncreasedAttackSpeed', 4)] },
    { name: 'two-hand sword: physical damage, critical damage', base: 'TwoHand_Swords',
      targets: [target('TwoHand_Swords/LocalPhysicalDamagePercent', 4), target('TwoHand_Swords/LocalCriticalStrikeMultiplier', 4)] },
    { name: 'dagger: critical chance, attack speed', base: 'Daggers',
      targets: [target('Daggers/LocalCriticalStrikeChance', 4), target('Daggers/LocalIncreasedAttackSpeed', 4)] },
    { name: 'trap: physical damage, trap skill levels', base: 'Traps',
      targets: [target('Traps/LocalPhysicalDamagePercent', 4), target('Traps/GlobalIncreaseTrapSkillGemLevelWeapon', 2)] },
  ];
  for (const c of CASES) {
    it(`a craft from white, played out against the game: ${c.name}`, () => {
      const a = auditCraft(data, frozen, whiteItem(data.bases.get(c.base)!, 82), c.targets, {
        runs: 2000, seed: 7, minSamples: 300, rules: PROJECT_RULES,
      });
      expect(a.refused).toBeUndefined();
      expect(a.bound).toBe('exact');
      expect(a.checked.pairs).toBeGreaterThan(0);
      expect(a.odds.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to}`))).toEqual([]);
      const weighted = (o: { readonly action: string }): boolean => o.action.includes('"desecrate"') && !o.action.includes('"boss"');
      const off = a.odds.filter((o) => !o.action.includes('"whittle":true') && o.maxZ > 6 && o.tv > (weighted(o) ? 0.08 : 0.03));
      expect(off.map((o) => `${o.state} ${o.action} z=${o.maxZ.toFixed(1)}`)).toEqual([]);
      expect(a.z).toBeLessThan(4);
    }, 300_000);
  }
});
