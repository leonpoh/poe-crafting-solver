import { describe, expect, it } from 'vitest';
import type { SolveRequest } from '../lib/solve.ts';
import { handOverProblems, landsForNext, partsFit, type Part } from './handOver.ts';

const t = (modId: string) => ({ modId, tierDisplay: 1 });
const item = (prefixes: readonly { modId: string; fractured?: boolean }[]) => ({ baseId: 'Rings', level: 80, rarity: 'rare', suffixes: [], prefixes: prefixes.map((m) => ({ ...m, tierDisplay: 1 })) });
const part = (title: string, from: object, wants: readonly string[], over: Partial<Part> = {}): Part =>
  ({ title, req: { ...from, targets: wants.map(t), runes: [], effort: {} } as unknown as SolveRequest, ...over });
const white = { kind: 'lab', from: { baseId: 'Rings', level: 80 } };
const two = part('two', { kind: 'item', item: item([{ modId: 'life' }]) }, ['life', 'cold']);

describe('what one part hands the next', () => {
  it('fits where the next part starts from what this one makes', () => {
    expect(handOverProblems(part('one', white, ['life']), two)).toEqual([]);
    expect(partsFit([part('one', white, ['life']), two])).toBe(true);
  });
  it('does not where the next needs a mod this one does not leave', () => {
    expect(handOverProblems(part('one', white, ['mana']), two)).toEqual(['needs life, which "one" does not leave']);
    expect(() => partsFit([part('one', white, ['mana']), two])).toThrow(/Parts do not fit: "two" needs life/);
  });
  // A ring with Strength fractured on it, set aside at once, had part 2 drawn with that Strength on the new white ring (2026-12-30).
  it('does not where the lock is on an item this one throws away', () => {
    const held = { kind: 'lab', from: { item: item([{ modId: 'strength', fractured: true }]) } };
    const next = part('two', { kind: 'item', item: item([{ modId: 'strength', fractured: true }, { modId: 'life' }]) }, ['life', 'cold']);
    expect(handOverProblems(part('one', held, ['life']), next)).toEqual([]);
    expect(handOverProblems(part('one', held, ['life'], { tossed: true }), next)).toEqual(['needs strength, which "one" does not leave']);
    expect(handOverProblems(part('one', held, ['life', 'strength'], { tossed: true }), next)).toEqual(['needs strength locked, and "one" throws the locked item away']);
  });
  it('names the mods a part may land for the next', () => {
    expect([...landsForNext(part('one', white, ['life']).req, two.req)]).toEqual(['cold']);
    expect([...landsForNext(two.req, undefined)]).toEqual([]);
  });
});
