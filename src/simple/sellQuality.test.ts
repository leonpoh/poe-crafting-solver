// "Sell it?" looks a ring or an amulet up by its mods as they read with its quality on (sellQuality.ts).
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadGearTrade } from '../lib/gearTrade.ts';
import { searchOfUrl } from '../lib/tradeLink.ts';
import { cleanSpec, specOf, specText } from '../lib/sellPrice.ts';
import { sellSearch } from './sellSearch.ts';
import { craftSpec } from './sellQuality.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const trade = await loadGearTrade();
const L = 'Fate of the Vaal';
const life = [{ modId: 'Rings/IncreasedLife', tierDisplay: 1 }, { modId: 'Rings/FireResistance', tierDisplay: 1 }];
const lowest = (id: string): number => data.mods.get(id)!.tiers.at(-1)!.ranges[0]![0]!;
/** Each filter's minimum, by its stat. */
const mins = (spec: ReturnType<typeof specOf>): number[] => {
  const q = searchOfUrl(sellSearch(trade, data, spec)!.url)!.query as unknown as { query: { stats: { filters: { value?: { min: number } }[] }[] } };
  return [...new Set(q.query.stats.flatMap((g) => g.filters.map((f) => f.value?.min ?? 0)))].sort((a, b) => a - b);
};

describe('a finished ring’s trade search', () => {
  it('asks for the Life its quality makes it read, and leaves the resistance as it is', () => {
    const fire = lowest('Rings/FireResistance');
    expect(lowest('Rings/IncreasedLife')).toBe(120);
    expect(mins(craftSpec(data, 'Rings', L, life, 'Breach Ring'))).toEqual([fire, 168]); // 40%, its usual one
    expect(mins(craftSpec(data, 'Rings', L, life, 'Breach Ring', 60))).toEqual([fire, 192]);
    expect(mins(craftSpec(data, 'Rings', L, life, 'Gold Ring'))).toEqual([fire, 144]);
    expect(mins(craftSpec(data, 'Rings', L, life, 'Breach Ring', 0))).toEqual([fire, 120]);
  });

  it('leaves a belt, which takes no catalyst, at its plain rolls', () => {
    const belt = [...data.mods.keys()].find((k) => k === 'Belts/IncreasedLife')!;
    expect(mins(craftSpec(data, 'Belts', L, [{ modId: belt, tierDisplay: 1 }], undefined, 20))).toEqual([lowest(belt)]);
  });
});

describe('the key its price is shared under', () => {
  it('is the old one at the usual quality, and another at any other', () => {
    const plain = specOf('Rings', L, life, 'Breach Ring');
    expect(specText(craftSpec(data, 'Rings', L, life, 'Breach Ring', 40))).toBe(specText(plain));
    expect(specText(plain)).toBe(JSON.stringify(['Rings', L, plain.mods, 'Breach Ring']));
    const sixty = craftSpec(data, 'Rings', L, life, 'Breach Ring', 60);
    expect(specText(sixty)).not.toBe(specText(plain));
    expect(specText(cleanSpec(JSON.parse(JSON.stringify(sixty)))!)).toBe(specText(sixty));
    expect(cleanSpec({ ...sixty, quality: 'x' })).toBeNull();
  });
});
