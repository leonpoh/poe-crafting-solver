import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { poolTotalWeight } from '../../engine/src/pool.ts';
import { reachableFloors } from './markovActions.ts';
import { createPoolMemo } from './markovPoolMemo.ts';
import { occupiedFamilies, type McTarget } from './markovState.ts';

/**
 * The lattice build's pool totals are remembered by which positions the item holds, not worked out again
 * per state. A speed-up may not move any cost by a single bit, so the remembered total must be the very
 * number the plain call returns, for every pool, floor and set of taken positions, however the lookups
 * are ordered (a key that left out the floor, or read only `present`, would hand one state another's).
 */
const real = loadShippedPatch('data/patches/0.5.0');

const listFor = (ids: readonly string[]): McTarget[] => ids.map((id) => {
  const mod = real.mods.get(id)!;
  return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
});

const BOOTS = ['Boots_dex_int/MovementVelocity', 'Boots_dex_int/IncreasedLife', 'Boots_dex_int/FireResistance',
  'Boots_dex_int/LightningResistance'];

describe('the remembered pool totals are the plain ones, bit for bit', () => {
  it('every pool, floor and present/blocked split of the 4-mod Boots', () => {
    const base = real.bases.get('Boots_dex_int')!;
    const list = listFor(BOOTS);
    expect(list.every((t) => t.mods[0]!.mod !== undefined)).toBe(true);
    const pools = [base.pools.normal.prefixes, base.pools.normal.suffixes,
      base.pools.desecrated.prefixes, base.pools.desecrated.suffixes];
    const level = 82;
    const memo = createPoolMemo(real, level, list);
    const n = list.length;
    let checked = 0;
    const distinct = new Set<number>();
    // Two passes, the second in reverse: a value cached under the wrong key shows up as a mismatch.
    for (const pass of [0, 1]) {
      const masks = [...Array(1 << n).keys()];
      if (pass === 1) masks.reverse();
      for (const present of masks) {
        for (let blocked = 0; blocked < 1 << n; blocked++) {
          if ((present & blocked) !== 0) continue;
          const occ = occupiedFamilies(present, blocked, list);
          expect([...memo.occupied(present, blocked)]).toEqual([...occ]);
          for (const ids of pools) {
            for (const floor of reachableFloors(level)) {
              const want = poolTotalWeight(real, ids, floor, level, occ);
              expect(Object.is(memo.poolWeight(ids, floor, present, blocked), want)).toBe(true);
              distinct.add(want);
              checked++;
            }
          }
        }
      }
    }
    // The fixture must actually tell keys apart: totals differ across masks and floors.
    expect(distinct.size).toBeGreaterThan(20);
    expect(checked).toBeGreaterThan(1000);
  });
});
