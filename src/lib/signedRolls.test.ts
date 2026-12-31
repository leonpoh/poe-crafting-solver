import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { resolveMods } from '../../packages/engine/src/resolveMods.ts';
import { tierFit } from '../../packages/engine/src/tierFit.ts';
import { signedPlaces } from '../../packages/engine/src/signWords.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import { modTextAtTier, rollLabel, toEngineMod } from './engineMap.ts';
import { modAtTierOrBetter } from '../simple/libraryRanges.ts';

// Katla's Gloom lets gloves roll "Leech Life #% faster" at 15 to 25 on one tier and -25 to -15 on the other, which the
// game prints "slower". Both tiers were shown as "15–25% faster", and a pair printing "slower" could not be read.
const data = loadShippedPatch('data/patches/0.5.0');
const LEECH = 'Gloves_str/Rune_decay_LifeLeech';
const leech = data.mods.get(LEECH)!;
const gloves = withRunes(data.bases.get('Gloves_str')!, ['katlas-gloom']);
const read = (second: string, sanctified = false) => {
  const r = resolveMods(data, gloves, ['Leech 10% of Physical Attack Damage as Life', second], { level: 82, sanctified });
  return { row: r.resolved.find((x) => x.modId === LEECH), unread: r.unresolved.length };
};

describe('a modifier that rolls above and below zero', () => {
  it('says "slower" at the tier whose roll is below zero, and "faster" at the other', () => {
    const mod = toEngineMod(data, LEECH, 'suffix')!;
    expect(modTextAtTier(mod, 1)).toBe('Leech 8–12% of Physical Attack Damage as Life\nLeech Life 15–25% slower');
    expect(modTextAtTier(mod, 2)).toBe('Leech 8–12% of Physical Attack Damage as Life\nLeech Life 15–25% faster');
  });

  it('reads each wording as its own tier', () => {
    expect(read('Leech Life 20% slower')).toMatchObject({ unread: 0, row: { tierNames: ['of Decay II'], values: [10, -20] } });
    expect(read('Leech Life 20% faster')).toMatchObject({ unread: 0, row: { tierNames: ['of Decay I'], values: [10, 20] } });
    expect(read('Leech Life 20% slower', true).row?.tierNames).toEqual(['of Decay II']);
    expect(read('Leech Life 27% faster', true).row?.tierNames).toEqual(['of Decay I']);
  });

  it('reads a signed stat (a profile) as its own tier, sanctified or not', () => {
    expect(tierFit(leech, [10, 20], 82)).toEqual({ names: ['of Decay I'], sanctified: false });
    expect(tierFit(leech, [10, -20], 82)).toEqual({ names: ['of Decay II'], sanctified: false });
    expect(tierFit(leech, [10, 27], 82)).toEqual({ names: ['of Decay I'], sanctified: true });
    expect(tierFit(leech, [10, -27], 82)).toEqual({ names: ['of Decay II'], sanctified: true });
  });

  it('a library card says what the tiers asked for can roll', () => {
    expect(modAtTierOrBetter(data, LEECH, 1)).toBe('Leech (8–12)% of Physical Attack Damage as Life, Leech Life (15–25)% slower');
    expect(modAtTierOrBetter(data, LEECH, 2)).toBe('Leech (8–12)% of Physical Attack Damage as Life, Leech Life (-25–25)% faster');
  });

  it('keeps the sign of a range that spans zero, and reads both of its wordings', () => {
    expect(rollLabel([-30, 50])).toBe('-30–50');
    const helmet = [...data.bases.values()].find((b) => Object.values(b.pools.bloodforged ?? {})
      .some((p) => p.suffixes.includes('Helmets/Blood_HelmetReducedCurseDuration1')))!;
    for (const [word, v] of [['increased', 12], ['reduced', -12]] as const) {
      const r = resolveMods(data, helmet, [`Curse Skills have 12% ${word} Skill Effect Duration`], { level: 82 });
      expect(r.resolved[0]).toMatchObject({ modId: 'Helmets/Blood_HelmetReducedCurseDuration1', values: [v] });
    }
  });

  it('leaves every other shipped modifier in its own words', () => {
    const signed = [...data.mods.values()].filter((m) => signedPlaces(m).length > 0).map((m) => m.id.replace(/^Gloves_\w+\//, 'Gloves/'));
    expect([...new Set(signed)].sort()).toEqual(['Gloves/Rune_decay_LifeLeech', 'Helmets/Blood_HelmetReducedCurseDuration1']);
  });
});
