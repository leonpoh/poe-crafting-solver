import { describe, expect, it } from 'vitest';
import { canMeet, type LockMoves } from './lockGroups.tsx';

// "This can also give a result of the first list. The chance there counts both." stood on a card whose Lock shows a
// suffix only and whose other orb adds a prefix only, and the group's own chance was left out (a scan, 2026-12-29).
const moves = (orb: string, other: string): LockMoves => ({ orb: { label: orb, use: orb }, other: { label: other, use: other } });

describe('canMeet: whether both moves behind the Lock can leave the same item', () => {
  it.each([
    ['Exalt (Dextral, Greater)', 'Exalt (Sinistral)'],
    ['Exalt (Sinistral)', 'Exalt (Dextral, Greater) + Omen of Catalysing Exaltation'],
    ['Chaos', 'Essence of the Abyss (Sinistral)'],
    ['Annul', 'Chaos'],
  ])('%s and %s never', (a, b) => expect(canMeet(moves(a, b))).toBe(false));
  it.each([
    ['Exalt (Dextral, Greater)', 'Exalt (Dextral)'],
    ['Exalt (Dextral, Greater)', 'Exalt'],
    ['Exalt', 'Exalt (Perfect)'],
    ['Exalt (Dextral, Greater)', 'Exalt (Perfect)'],
    ['Exalt + Omen of Greater Exaltation', 'Exalt (Greater) + Omen of Greater Exaltation'],
    ['Chaos', 'Perfect Essence'],
  ])('%s and %s can', (a, b) => expect(canMeet(moves(a, b))).toBe(true));
  // "It shows anything else: use the Chaos Orb instead. This can also give a result of the first list" under an Adaptive
  // Alloy, whose mod no Chaos Orb rolls (2026-12-29).
  it('a Chaos Orb never leaves the mod a Perfect Essence or an Alloy adds', () => {
    const item = (...essence: boolean[]) => ({ present: essence.map((e) => ({ text: 'x', type: 'suffix' as const, ...(e ? { essence: true as const } : {}) })) });
    expect(canMeet(moves('Perfect Essence', 'Chaos'), [item(false, true)], [item(false), item()])).toBe(false);
    expect(canMeet(moves('Chaos', 'Perfect Essence'), [item(false)], [item(true), item(true, false)])).toBe(false);
    // A liquid emotion marks its mod apart from the same one rolled.
    const made = { ...item(false), craftedTarget: { text: 'x', type: 'suffix' as const } };
    expect(canMeet(moves('Liquid Paranoia', 'Chaos'), [made], [item(false)])).toBe(false);
    expect(canMeet(moves('Exalt (Dextral)', 'Concentrated Liquid Fear'), [item(false)], [made])).toBe(false);
    // The mod can be rolled too (no crafted mark), or was on the item already: nothing tells the two apart.
    expect(canMeet(moves('Perfect Essence', 'Chaos'), [item(false)], [item(false)])).toBe(true);
    expect(canMeet(moves('Chaos', 'Perfect Essence'), [item(true)], [item(true)])).toBe(true);
  });
});
