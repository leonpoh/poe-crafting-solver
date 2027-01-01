import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve } from '../lib/solve.ts';
import { readCards } from '../test/readCards.ts';

// A Bloodvial puts its mod on in place of a junk suffix, so it needs no free slot. An amulet with two junk suffixes said "Only one
// suffix slot left for two mods" above "Next: Bloodvial of Sevira on a junk suffix" (2027-01-01). Read off a real plan: what its
// cards lack comes from the solver (`slots`, realFinish.ts), which a made-up plan does not have.
const frozen = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'bloodmark:sevira': 3 } } };

describe('the slots left for a Bloodforged mod, on a real plan', () => {
  const m = runSolve(eng, {
    kind: 'lab', from: { baseId: 'Amulets', level: 82 }, runes: [], playOut: false, baseCost: 50, spare: { prefixes: 3, suffixes: 1 },
    targets: [{ modId: 'Amulets/Blood_AmuletOpeningStrikeLeech1', tierDisplay: 1 }, { modId: 'Amulets/CriticalStrikeChance', tierDisplay: 3 }],
  }).markov;
  const cards = [...readCards(eng, m, { prefixes: 3, suffixes: 3 }).values()];
  const why = cards.flatMap(({ spot, card }) => card.results.map((r) => ({ spot, to: r.item, why: card.roomWhy(r, true).trim() })));
  const vialNext = why.filter((x) => /Bloodvial/.test(x.to.action ?? ''));

  it('says no slot is short where a Bloodvial goes on next', () => {
    expect(vialNext.some((x) => x.to.junkSuffixes === 2)).toBe(true);
    expect(vialNext.filter((x) => x.why !== '')).toEqual([]);
  });

  it('still says so of the other mod, on a side with none left', () => {
    expect(why.filter((x) => /^No suffix slot left for .*Critical Hit Chance\.$/.test(x.why)).length).toBeGreaterThan(0);
    expect(why.filter((x) => /Opening Blows/.test(x.why))).toEqual([]);
  });
});
