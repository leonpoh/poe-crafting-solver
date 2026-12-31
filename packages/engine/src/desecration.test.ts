import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ItemState, PatchData } from './index.ts';
import { desecrationBossProbability, loadPatch } from './index.ts';

const data: PatchData = loadPatch('data/patches/0.5');
const rare = (baseId: string): ItemState =>
  ({ base: data.bases.get(baseId)!, level: 100, rarity: 'rare', prefixes: [], suffixes: [] });

// --- hand-computed on the 0.5 baseline (Amulets has all three boss pools on both slots) ---------
describe('desecration boss omen — hand-computed', () => {
  const amulet = rare('Amulets');

  it('a boss omen picks uniformly among that boss\'s desecrated mods of the slot', () => {
    // Amulets amanamu prefixes = 4 → 1/4; amanamu suffixes = 6 → 1/6 (from the pool tag counts).
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';       // amanamu-tagged prefix
    const amanamuSuffix = 'Amulets/DESECRATED_INCREASED_MINION_DAMAGE_IF_YOU_HIT_ENEMY'; // amanamu suffix
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 4, 12);
    expect(desecrationBossProbability(data, amulet, amanamuSuffix, { omen: 'liege' })).toBeCloseTo(1 / 6, 12);
  });

  it('0 when the mod does not carry the omen\'s boss tag', () => {
    // An amanamu mod queried under the Kurgal (blackblooded) / Ulaman (sovereign) omens → 0.
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'blackblooded' })).toBe(0);
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'sovereign' })).toBe(0);
  });

  it('0 for an unknown mod id', () => {
    expect(desecrationBossProbability(data, amulet, 'NOPE', { omen: 'liege' })).toBe(0);
  });
});

// --- differential vs Java (DesecrationProbe) — the only desecration path Java models --------------
type BossVals = { blackblooded: number; liege: number; sovereign: number };
interface Fixture { patch: string; bases: Record<string, Record<string, BossVals>>; }
const fixture = JSON.parse(
  readFileSync('packages/engine/src/__fixtures__/desecration-java.json', 'utf8'),
) as Fixture;

describe('desecration boss omen — TS vs Java differential', () => {
  for (const [baseId, mods] of Object.entries(fixture.bases)) {
    describe(baseId, () => {
      const item = rare(baseId);
      for (const [modId, v] of Object.entries(mods)) {
        it(`add ${modId} (blackblooded/liege/sovereign)`, () => {
          expect(desecrationBossProbability(data, item, modId, { omen: 'blackblooded' })).toBeCloseTo(v.blackblooded, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'liege' })).toBeCloseTo(v.liege, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'sovereign' })).toBeCloseTo(v.sovereign, 12);
        });
      }
    });
  }
});
