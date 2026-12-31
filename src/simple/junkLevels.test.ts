import { describe, expect, it } from 'vitest';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { FLAG_JUNK_PREFIX, FRAC_FLAGGED_JUNK, encodeState, withFlagLow, withFrac } from '../../packages/optimizer/src/markovState.ts';
import { levelNotes } from './junkLevels.ts';
import type { ItemLook } from './StateStrip.tsx';

const look: ItemLook = {
  base: 'Sinister Quarterstaff', wanted: (t) => [t],
  level: (t) => (/Cold/.test(t) ? 81 : /Lightning/.test(t) ? 81 : /Critical/.test(t) ? 73 : undefined),
};
const node = (extra: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [{ text: 'Adds # to # Cold Damage', type: 'prefix' }, { text: 'Adds 1 to # Lightning Damage', type: 'prefix' }],
  blocked: [], junkPrefixes: 1, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 0, expectedCost: 0, visitRate: 1, action: 'Annul',
  ...extra,
});
const lo = (under: { level: number; prefixes: number; suffixes: number }[]) => ({
  prefixes: under.reduce((a, u) => a + u.prefixes, 0), suffixes: under.reduce((a, u) => a + u.suffixes, 0), below: 73, under, lines: [73, 81],
});

describe('levelNotes', () => {
  // A player's report (2026-11-20): two look-alike items, one Whittled and one annulled, with nothing to say why.
  it('says junk under every wanted mod is what Whittling takes', () => {
    expect(levelNotes(node({ lowJunk: lo([{ level: 73, prefixes: 1, suffixes: 0 }]) }), 'prefix', look))
      .toEqual(['under modifier level 73: Whittling takes it before your mods']);
  });
  it('names the wanted mod Whittling could take instead of high junk', () => {
    expect(levelNotes(node({ lowJunk: lo([]) }), 'prefix', look))
      .toEqual(['modifier level 81+: Whittling could take your Cold Damage instead']);
  });
  it('never says junk above the plan\'s one line goes before a wanted mod that is higher still (2026-12-30)', () => {
    // An amulet asking for Cast Speed (level 66) and +3 Minion Skills (75), only the skills on it: junk of 66 and up can be level 79.
    expect(levelNotes(node({ lowJunk: { prefixes: 0, suffixes: 0, below: 66, under: [], lines: [66] } }), 'prefix', look))
      .toEqual(['modifier level 66+: Whittling could take your Cold Damage instead']);
  });
  it('says where the bone\'s junk mod sits, last, from the state\'s key; nothing for one a Fracturing Orb locked', () => {
    const at = (b: number) => encodeState(3, 0, 2, 0, FLAG_JUNK_PREFIX, 'rare', 0, withFlagLow(0, 2, b));
    const bone = (key: string, extra: Partial<EnginePolicyNode> = {}) => levelNotes(node({ key, junkPrefixes: 2, desecratedJunk: 'prefix', lowJunk: lo([]), ...extra }), 'prefix', look);
    const high = 'modifier level 81+: Whittling could take your Cold Damage instead';
    expect(bone(at(0))).toEqual([high, 'under modifier level 73: Whittling takes it before your mods']);
    expect(bone(at(1))).toEqual([high, 'modifier level 73+: Whittling takes it before your mods']);
    expect(bone(at(-1))).toEqual([high, high]);
    expect(bone(withFrac(at(-1), FRAC_FLAGGED_JUNK), { fracturedJunk: 'prefix' })).toEqual([high]);
  });
  it('says nothing without a Whittling solve', () => {
    expect(levelNotes(node({}), 'prefix', look)).toEqual([]);
  });
});
