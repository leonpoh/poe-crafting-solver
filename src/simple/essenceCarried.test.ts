import { describe, it, expect } from 'vitest';
import { asMade, essenceMods } from './essenceCarried.ts';
import { lessTwins } from './partEnter.ts';
import type { MiniLine } from './MiniCard.tsx';

// AN ESSENCE'S MOD THE SOLVER KEEPS UNDER ANOTHER MOD'S WORDS (realFinish.ts `essences`): part 1 draws the Lightning the
// player holds, part 2's states say Cold, and the two are matched by those words (2026-12-29).
const cold = '+(26–30)% to Cold Resistance', lightning = '+(26–30)% to Lightning Resistance';
const want = (t: string, over: Partial<MiniLine> = {}): MiniLine => ({ t, ...(t.endsWith(' (essence)') ? { mark: ' (essence)' as const } : {}), k: 'want', side: 'suffix', ...over });
const made = want(`${lightning} (essence)`, { tier: 'essence', stands: cold });

describe('an essence\'s mod under another\'s words', () => {
  it('is drawn on part 2\'s cards in place of the mod its states name, once', () => {
    const mine = essenceMods([made]);
    expect(asMade([want(cold)], mine).map((l) => l.t)).toEqual([`${lightning} (essence)`]);
    expect(asMade([want(`${cold} or ${lightning}`)], mine).map((l) => l.t)).toEqual([`${lightning} (essence)`]);
    expect(asMade([want(`${cold} or ${lightning}`), want(`${cold} or ${lightning}`)], mine).filter((l) => l.tier === 'essence')).toHaveLength(1);
  });

  it('is a second copy beside a rolled one the solver can\'t tell from it', () => {
    const own = want(`${cold} (essence)`, { tier: 'essence' });
    expect(lessTwins([want(`${cold} or ${lightning}`), own], [want(cold)]).map((l) => l.k)).toEqual(['want', 'junk']);
    // The solver tells this rolled Lightning from what it calls Cold: two mods.
    expect(lessTwins([want(lightning), made], [want(cold)]).map((l) => l.k)).toEqual(['want', 'want']);
  });
});
