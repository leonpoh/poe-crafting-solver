import { describe, expect, it } from 'vitest';
import { isRow, positionsOf, tier1Positions, withoutTarget } from './positions.ts';

describe('positionsOf', () => {
  it('counts a lone mod once and a group as many as it needs', () => {
    expect(positionsOf([{ modId: 'a' }, { modId: 'b', slot: 1, need: 2 }, { modId: 'c', slot: 1, need: 2 }, { modId: 'd', slot: 1, need: 2 }])).toBe(3);
  });

  it('never counts a group for more positions than it has members', () => {
    // "All 3 of" a group, then one member removed: the group asks for 3 but only 2 are left. Counting 3 took a
    // free slot away from the craft (spare = limit - positions), which makes it dearer than it is.
    expect(positionsOf([{ modId: 'b', slot: 1, need: 3 }, { modId: 'c', slot: 1, need: 3 }])).toBe(2);
    // A shared link can say any number (the decoder clamps it to 24 only).
    expect(positionsOf([{ modId: 'a' }, { modId: 'b', slot: 4, need: 24 }, { modId: 'c', slot: 4, need: 24 }])).toBe(3);
  });

  it('reads a group without a need as needing one', () => {
    expect(positionsOf([{ modId: 'b', slot: 2 }, { modId: 'c', slot: 2 }])).toBe(1);
  });
});

describe('tier1Positions', () => {
  // The popup before a solve ("With N tier 1 mods, working it out takes…", and from six a big craft that always asks)
  // counted the craft form's rows: three lone tier 1 prefixes, one lone tier 1 suffix and "any 1 of" three tier 1
  // resistances read 7, "30 minutes to an hour", though the item holds five of them, as the plan's heading says.
  const lone = ['life', 'mana', 'evasion', 'cast'].map((modId) => ({ modId, tierDisplay: 1 }));
  const res = (need: number, tiers = [1, 1, 1]) => ['fire', 'cold', 'lightning'].map((modId, i) => ({ modId, tierDisplay: tiers[i]!, slot: 1, need }));

  it('counts a group of tier 1 mods by how many of them the item needs', () => {
    expect(tier1Positions([...lone, ...res(1)])).toBe(5);
    expect(tier1Positions([...lone, ...res(2)])).toBe(6);
    expect(tier1Positions([...lone, ...res(3)])).toBe(7);
  });

  it('counts only the tier 1 members a group can need, and no mod below tier 1', () => {
    expect(tier1Positions([...lone, ...res(2, [1, 3, 3])])).toBe(5);
    expect(tier1Positions([...lone, ...res(1, [2, 3, 4])])).toBe(4);
    expect(tier1Positions([{ modId: 'life', tierDisplay: 2 }, ...res(2, [1, 1, 5])])).toBe(2);
  });
});

describe('withoutTarget', () => {
  it('never leaves a group needing more members than it has', () => {
    // "All 3 of" a group, then one removed: the group kept asking for 3 of the 2 left, so the target card read
    // "any 3 of 2", and a link or a reload carried the 3.
    const group = [{ modId: 'a' }, { modId: 'b', slot: 1, need: 3 }, { modId: 'c', slot: 1, need: 3 }, { modId: 'd', slot: 1, need: 3 }];
    expect(withoutTarget(group, 'd')).toEqual([{ modId: 'a' }, { modId: 'b', slot: 1, need: 2 }, { modId: 'c', slot: 1, need: 2 }]);
  });

  it('keeps a need the group still has room for, and other groups untouched', () => {
    const list = [{ modId: 'b', slot: 1, need: 1 }, { modId: 'c', slot: 1, need: 1 }, { modId: 'd', slot: 1, need: 1 },
      { modId: 'e', slot: 2, need: 2 }, { modId: 'f', slot: 2, need: 2 }];
    expect(withoutTarget(list, 'b')).toEqual(list.slice(1));
  });

  it('ungroups a group left with one member', () => {
    expect(withoutTarget([{ modId: 'a', tierDisplay: 2 }, { modId: 'b', tierDisplay: 1, slot: 1, need: 2 }, { modId: 'c', tierDisplay: 3, slot: 1, need: 2 }], 'b'))
      .toEqual([{ modId: 'a', tierDisplay: 2 }, { modId: 'c', tierDisplay: 3 }]);
  });
});

describe('a mod wanted alone and inside a pseudo resistance', () => {
  // A Ring's all-resistance mod alone at Tier 1, and as one way to "at least 12% Fire Resistance" at Tier 2.
  const pseudo = { el: 'Fire', min: 12 };
  const list = [{ modId: 'all', tierDisplay: 1 }, { modId: 'fire', tierDisplay: 6, slot: 1, need: 1, pseudo },
    { modId: 'all', tierDisplay: 2, slot: 1, need: 1, pseudo }, { modId: 'hybrid', tierDisplay: 1, slot: 1, need: 1, pseudo }];

  it('removes only the row asked, never the pseudo member', () => {
    expect(withoutTarget(list, 'all', { slot: undefined })).toEqual(list.slice(1));
    expect(withoutTarget(list, 'all', { slot: 1 })).toEqual([list[0], list[1], list[3]]);
  });

  it('tells the lone row from the pseudo member', () => {
    expect(list.filter((x) => isRow(x, { modId: 'all' }))).toEqual([list[0]]);
    expect(list.filter((x) => isRow(x, { modId: 'all', slot: 1 }))).toEqual([list[2]]);
  });
});
