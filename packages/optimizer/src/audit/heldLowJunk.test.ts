import { afterEach, describe, it, expect } from 'vitest';
import { whiteItem, type ItemState } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import type { TierTarget } from '../optimize.ts';
import { setRustShadow, shadowFailures } from '../rustSpace.ts';
import { decodeState, type StateKey } from '../markovState.ts';
import { auditCraft } from './auditCraft.ts';
import { PROJECT_RULES } from './gameEmulator.ts';

// A held item's cost is read from its own state. With the Omen of Whittling in the plan that state says how many of the
// item's unwanted mods sit under the omen's level line, and the start left it out: the cost was that of an item whose
// unwanted mods are all too high for the omen to be sure of taking (2026-12-30: 1,561 ex stated, 918 played out).

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
// Cheap orbs and omens, so the plan whittles.
const capped = (m: Readonly<Record<string, number>>): Record<string, number> => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.min(v, 20)]));
const prices = { ...frozen, currency: capped(frozen.currency), omens: capped(frozen.omens) };
const id = (m: string): string => `Sceptres/${m}`;
const mods = (list: readonly (readonly [string, string])[]) => list.map(([m, tierName]) => ({ modId: id(m), tierName }));
const held: ItemState = {
  ...whiteItem(data.bases.get('Sceptres')!, 30),
  rarity: 'rare',
  prefixes: mods([['AlliesInPresenceAddedLightningDamage', 'Buzzing'], ['AlliesInPresenceAddedFireDamage', 'Smoking'], ['LocalIncreasedSpiritPercent', "Lord's"]]),
  suffixes: mods([['Strength', 'of the Brute'], ['LocalAttributeRequirements', 'of the Worthy'], ['AlliesInPresenceIncreasedAttackSpeed', 'of Skill']]),
};
const wants: TierTarget[] = [
  { modId: id('AlliesInPresenceAddedFireDamage'), minTierIndex: 1 },
  { modId: id('PresenceRadius'), minTierIndex: 0 },
  { modId: id('AlliesInPresenceAddedLightningDamage'), minTierIndex: 1 },
];

afterEach(() => { setRustShadow(false); });

describe('a held item with low-level unwanted mods, whittled', () => {
  it('is priced as the item it is: the cost shown is what the craft costs played out', () => {
    shadowFailures.length = 0;
    setRustShadow(true); // the Rust moves beside the TypeScript ones, to the last bit
    const a = auditCraft(data, prices, held, wants, { runs: 2000, seed: 7, minSamples: 300, rules: PROJECT_RULES });
    expect(shadowFailures).toEqual([]);
    expect(a.refused).toBeUndefined();
    expect(a.bound).toBe('exact');
    const t = a.result.routes!;
    expect(t.actions.some((x) => x.currency === 'chaos' && x.whittle)).toBe(true);
    // The start says which mods sit under the line, and the page's first card draws that item.
    const start = a.result.nodes.find((n) => n.isStart)!;
    expect(decodeState(start.key as StateKey).lo ?? 0).toBeGreaterThan(0);
    expect(start.key).toBe(t.keys[t.restartIdx]);
    // The solver may read a little high (it never knows WHICH mods are left), never by the ~70% it did.
    expect(a.V / a.mean).toBeGreaterThan(0.94);
    expect(a.V / a.mean).toBeLessThan(1.1);
  }, 300_000);
});
