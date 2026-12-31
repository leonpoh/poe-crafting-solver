import { describe, expect, it } from 'vitest';
import { splitResults } from './LevelLadder.tsx';

const r = (p: number, kind = 'setback') => ({ p, kind });

describe('splitResults', () => {
  it('draws every result tied with the third: an Annulment on four mods has four 25% results', () => {
    const { shown, hidden } = splitResults([r(0.25, 'onward'), r(0.25, 'onward'), r(0.25), r(0.25)]);
    expect(shown).toHaveLength(4);
    expect(hidden).toHaveLength(0);
  });

  it('draws a tie with the third even when it is under 5%', () => {
    const { shown, hidden } = splitResults([r(0.5), r(0.4), r(0.03), r(0.03), r(0.02)]);
    expect(shown.map((x) => x.p)).toEqual([0.5, 0.4, 0.03, 0.03]);
    expect(hidden.map((x) => x.p)).toEqual([0.02]);
  });

  it('draws every result of 5% or more, and every result that lands a wanted mod', () => {
    const { shown, hidden } = splitResults([r(0.4), r(0.3), r(0.1), r(0.08), r(0.05), r(0.04), r(0.02, 'progress'), r(0.01)]);
    expect(shown.map((x) => x.p)).toEqual([0.4, 0.3, 0.1, 0.08, 0.05, 0.02]);
    expect(hidden.map((x) => x.p)).toEqual([0.04, 0.01]);
  });

  it('keeps the three likeliest however small', () => {
    const { shown, hidden } = splitResults([r(0.04), r(0.03), r(0.02), r(0.01)]);
    expect(shown).toHaveLength(3);
    expect(hidden).toHaveLength(1);
  });
});
