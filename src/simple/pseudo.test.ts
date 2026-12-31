import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listDesecrated, listMods } from '../lib/engine.ts';
import { gives, maxOf, membersOf, pseudoTargets, tierReaching } from './pseudo.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const modsOf = (base: string) => {
  const m = listMods(data, base);
  return [...m.prefixes, ...m.suffixes, ...listDesecrated(data, base)];
};

describe('pseudo resistances', () => {
  it('finds every mod that gives some fire resistance on a ring', () => {
    const ids = membersOf(modsOf('Rings'), 'Fire').map((m) => m.id).sort();
    expect(ids).toEqual(['Rings/AllResistances', 'Rings/Desecrated_FireAndChaosDamageResistance', 'Rings/FireResistance']);
  });

  it('leaves out all-elemental for chaos, and the essence twins (they join when solving)', () => {
    const chaos = membersOf(modsOf('Rings'), 'Chaos').map((m) => m.id);
    expect(chaos).not.toContain('Rings/AllResistances');
    expect(chaos).toContain('Rings/Desecrated_ColdAndChaosDamageResistance');
    expect(chaos.some((id) => id.includes('Essence'))).toBe(false);
  });

  it('asks each member at the tiers that reach the number on their own', () => {
    const members = membersOf(modsOf('Rings'), 'Fire');
    // 15%: all res 15–16 (T1), plain fire 16–20 or better; the 13–17 hybrid can't promise 15.
    expect(pseudoTargets(members, 15)).toEqual([
      { modId: 'Rings/AllResistances', tierDisplay: 1 },
      { modId: 'Rings/FireResistance', tierDisplay: 6 },
    ]);
    expect(pseudoTargets(members, 13).map((t) => t.modId)).toContain('Rings/Desecrated_FireAndChaosDamageResistance');
    expect(maxOf(members)).toBe(41);
    const fire = members.find((m) => m.id === 'Rings/FireResistance')!;
    expect(tierReaching(fire, 42)).toBeUndefined();
  });

  it('reads the hybrid wording both ways round', () => {
    const hybrid = modsOf('Rings').find((m) => m.id === 'Rings/Desecrated_LightningAndChaosDamageResistance')!;
    expect(gives(hybrid, 'Lightning')).toBe(true);
    expect(gives(hybrid, 'Chaos')).toBe(true);
    expect(gives(hybrid, 'Fire')).toBe(false);
  });
});
