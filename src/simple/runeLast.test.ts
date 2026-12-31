import { describe, it, expect } from 'vitest';
import { pickLast, runeLastApplies, suffixRuneOf } from './runeLast.ts';

describe('socketing the suffix rune last', () => {
  it('finds Serle’s Triumph among the socketed runes, and no other rune', () => {
    expect(suffixRuneOf(['astrids-creativity', 'serles-triumph'])).toBe('serles-triumph');
    expect(suffixRuneOf(['astrids-creativity', 'thruds-might'])).toBeUndefined();
    expect(suffixRuneOf([])).toBeUndefined();
  });

  const base = { fromWhite: true, rune: 'serles-triumph', prefixPositions: 3, suffixPositions: 4, limitsWithout: { prefixes: 3, suffixes: 3 }, candidates: 4 };
  it('applies only from a white base, with prefixes wanted, where the suffixes need the rune’s slot', () => {
    expect(runeLastApplies(base)).toBe(true);
    expect(runeLastApplies({ ...base, fromWhite: false })).toBe(false);
    expect(runeLastApplies({ ...base, rune: undefined })).toBe(false);
    expect(runeLastApplies({ ...base, prefixPositions: 0 })).toBe(false);
    // Three suffixes fit without the rune: socketing it last changes nothing.
    expect(runeLastApplies({ ...base, suffixPositions: 3 })).toBe(false);
    expect(runeLastApplies({ ...base, candidates: 0 })).toBe(false);
  });

  it('leaves for last the wanted suffix most likely to land', () => {
    const p: Record<string, number | undefined> = { melee: 0.01, crit: 0.03, speed: 0.025, odd: undefined };
    expect(pickLast(['melee', 'crit', 'speed', 'odd'], (k) => p[k])).toBe('crit');
    expect(pickLast(['odd'], (k) => p[k])).toBeUndefined();
    expect(pickLast(['speed', 'crit2'], (k) => (k === 'crit2' ? 0.025 : p[k]))).toBe('speed');
  });
});
