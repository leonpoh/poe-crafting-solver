import { describe, expect, it } from 'vitest';
import { laterSide } from './laterSide.ts';

const side = (id: string) => (id.startsWith('p') ? 'prefix' as const : id.startsWith('s') ? 'suffix' as const : undefined);

describe('the side a later step works on', () => {
  it('is the other side when this step aims for one side and the craft wants mods on the other', () => {
    expect(laterSide(['p1', 'p2'], ['p1', 'p2', 's1'], side)).toBe('suffix');
    expect(laterSide(['s1'], ['p1', 's1'], side)).toBe('prefix');
  });
  it('is none when this step aims at both sides, or nothing is wanted on the other side', () => {
    expect(laterSide(['p1', 's1'], ['p1', 's1'], side)).toBeUndefined();
    expect(laterSide(['p1', 'p2'], ['p1', 'p2'], side)).toBeUndefined();
    expect(laterSide([], ['p1'], side)).toBeUndefined();
  });
  it('leaves out a mod the step starts with fractured: fracture first, part 1 (2026-12-29)', () => {
    expect(laterSide(['p1', 's1'], ['p1', 'p2', 's1'], side, ['p1'])).toBe('prefix');
    // The lock is the only mod wanted on its side: no part 2, so what lands there is junk.
    expect(laterSide(['p1', 's1'], ['p1', 's1'], side, ['p1'])).toBeUndefined();
    // Part 2 finishes the locked side with part 1's mods on: nothing is left for later.
    expect(laterSide(['p1', 'p2', 's1'], ['p1', 'p2', 's1'], side, ['p1'])).toBeUndefined();
  });
});
