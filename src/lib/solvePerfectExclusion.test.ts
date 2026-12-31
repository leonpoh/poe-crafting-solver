import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { listMods, type ExistingItem } from './engine.ts';
import { runSolve } from './solve.ts';
import { toExcludedKeys } from './currencyPrefs.ts';
import { policyFor } from '../../packages/optimizer/src/cost.ts';

// "Currency I don't have → Essences → Perfect" sends the key `perfect_essence` (currencyPrefs.ts). Every Perfect
// Essence a planner plays is priced, and so excluded, per essence (`essence:perfect:<modId>`), so until 2026-12-12
// that key excluded nothing: a player who said they own no Perfect Essences was still handed a plan built on one.
// Code the browser runs, on the shipped data and sheet; no cost is asserted, only which moves the plan may play.
const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const ALACRITY = 'Wands/PerfectEssence_ManaCostEfficiency';

describe('excluding Perfect Essences', () => {
  const p0 = listMods(eng.data, 'Wands').prefixes[0]!.id;
  // A Rare holding the wanted prefix: the one way to the wanted suffix is a Perfect Essence of Alacrity.
  const item: ExistingItem = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: p0, tierDisplay: 99 }], suffixes: [] };
  const targets = [{ modId: p0, tierDisplay: 99 }, { modId: ALACRITY, tierDisplay: 1 }];
  const playsPerfect = (excluded?: string[]) => {
    const got = runSolve(eng, { kind: 'item', item, targets, ...(excluded ? { excluded } : {}) });
    if (got.kind !== 'item') throw new Error('wrong kind');
    const routeUses = got.plan.frontier.some((p) => p.steps.some((s) => s.currency === 'perfect-essence'));
    const modelUses = got.markov.applicable && got.markov.feasible && got.markov.nodes.some((n) => n.action?.startsWith('Perfect Essence'));
    return { routeUses, modelUses };
  };

  it('plays one when it is allowed (the craft below needs it)', () => {
    const got = playsPerfect();
    expect(got.modelUses).toBe(true);
  });

  it('plays none once the player ticks Perfect under Essences', () => {
    const excluded = toExcludedKeys({ essence: { only: ['perfect'] } });
    expect(excluded).toEqual(['perfect_essence']);
    expect(playsPerfect(excluded)).toEqual({ routeUses: false, modelUses: false });
  });

  it('plays none under the "Greater and Perfect" shortcut either', () => {
    expect(playsPerfect(toExcludedKeys({ strengths: { only: ['perfect'] } }))).toEqual({ routeUses: false, modelUses: false });
  });
});

describe('policyFor: which keys "Perfect" widens to', () => {
  const keys = policyFor(eng.data.mods, ['perfect_essence'])!.excluded;
  const mods = [...eng.data.mods.values()];

  it('takes every Perfect Essence, by its own price key', () => {
    expect(keys.has(`essence:perfect:${ALACRITY}`)).toBe(true);
    expect(keys.has('essence:perfect:Wands/PerfectEssence_IncreaseSocketedGemLevel')).toBe(true);
  });

  // Both directions: a rule that widened to the whole pool would pass the test above.
  it('leaves the Alloys and the liquid emotions, other currencies in the same pool', () => {
    const alloy = mods.find((m) => m.alloy === true)!;
    const emotion = mods.find((m) => m.source === 'perfect_essence' && m.id.startsWith('Jewels/'))!;
    expect(keys.has(`essence:perfect:${alloy.id}`)).toBe(false);
    expect(keys.has(`essence:perfect:${emotion.id}`)).toBe(false);
  });

  it('adds nothing when Perfect is not ticked, and makes no policy when nothing is', () => {
    expect([...policyFor(eng.data.mods, ['annul'])!.excluded]).toEqual(['annul']);
    expect(policyFor(eng.data.mods, [])).toBeUndefined();
    expect(policyFor(eng.data.mods, undefined)).toBeUndefined();
  });
});
