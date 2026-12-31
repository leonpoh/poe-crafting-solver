import { describe, it, expect } from 'vitest';
import { lockCards } from './LockIn.tsx';
import type { MiniLine } from './MiniCard.tsx';

const lock: MiniLine = { t: 'Deflection', k: 'want', side: 'suffix', tier: 1 };
const junk = (side: 'prefix' | 'suffix'): MiniLine => ({ t: `Junk ${side}`, k: 'junk', side });
const isLock = (l: MiniLine) => l.t === 'Deflection';

describe('fracture first\'s lock-in cards (lockCards)', () => {
  it('tops a Magic item up with Augment, Regal and Exalt, then fractures and annuls three', () => {
    const cards = lockCards({ rarity: 'magic', lines: [lock] }, isLock);
    expect(cards.map((c) => c.kind)).toEqual(['fill', 'fracture', 'annul']);
    expect(cards[0]!.orbs).toEqual(['Orb of Augmentation', 'Regal Orb', 'Exalted Orb']);
    expect(cards[0]!.outs[0]!.item.lines.filter((l) => l.t === 'Any mod')).toHaveLength(3);
    const [hit, miss] = cards[1]!.outs;
    expect(hit!.p).toBeCloseTo(0.25, 12);
    expect(hit!.item.lines.filter((l) => l.fractured).map((l) => l.t)).toEqual(['Deflection']);
    expect(miss!.fail).toBe(true);
    expect(miss!.p).toBeCloseTo(0.75, 12);
    expect(miss!.item.lines.find((l) => l.fractured)?.t).not.toBe('Deflection');
    expect(cards[2]!.orbs).toHaveLength(3);
    expect(cards[2]!.outs[0]!.item.lines.filter((l) => !l.removed)).toEqual([{ ...lock, fractured: true }]);
  });

  it('skips the top-up on an item that already holds four mods, the tier tag kept', () => {
    const cards = lockCards({ rarity: 'rare', lines: [junk('prefix'), junk('prefix'), lock, junk('suffix')] }, isLock);
    expect(cards.map((c) => c.kind)).toEqual(['fracture', 'annul']);
    expect(cards[0]!.from.lines.find(isLock)?.tier).toBe(1);
  });
});

describe('the lock-in\'s first card, reached from more than one item (2026-12-29)', () => {
  const rare = { rarity: 'rare' as const, lines: [junk('prefix'), lock] };
  it('names the fewest and the most Exalted Orbs when the roll ends on items of different sizes', () => {
    expect(lockCards(rare, isLock, [{ rarity: 'rare', mods: 2 }, { rarity: 'rare', mods: 3 }])[0]!.many).toEqual([1, 2]);
  });
  it('keeps one count when every end needs the same, and when the player has said which item it is', () => {
    expect(lockCards(rare, isLock, [{ rarity: 'rare', mods: 2 }])[0]!.many).toBeUndefined();
    expect(lockCards(rare, isLock)[0]).toMatchObject({ kind: 'fill', orbs: ['Exalted Orb', 'Exalted Orb'] });
  });
});
