import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { pricesForBase, type Prices } from './cost.ts';

// `pricesForBase` keeps its answer per sheet, base and item level (cost.ts `SHEETS`): a solve asks it ~150 times for
// one item. A kept answer must be the one a fresh build gives: the same prices to the last bit, in the same key order
// (a planner that walks the sheet's keys walks them in that order), and never another sheet's, base's or level's.
const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
/** The same sheet as a new object: `pricesForBase` builds its answer afresh for it. */
const copy = (p: Prices): Prices => ({ ...p, currency: { ...p.currency }, ...(p.bones ? { bones: { ...p.bones } } : {}) });
const bitsOf = (p: Prices): string[] => Object.entries(p.currency).map(([k, v]) => {
  const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, v); return `${k}=${b.getBigUint64(0).toString(16)}`;
});

describe('pricesForBase kept per sheet, base and item level', () => {
  const boots = data.bases.get('Boots_dex_int')!;
  const amulets = data.bases.get('Amulets')!;
  const sheet: Prices = { ...frozen, bones: { ...frozen.bones, rib_gnawed: 0.5, collarbone_gnawed: 0.5 } };

  it('hands back the same answer again, equal to a fresh build to the last bit and in the same key order', () => {
    for (const base of [boots, amulets]) {
      for (const level of [undefined, 60, 82]) {
        const first = pricesForBase(sheet, base, level);
        expect(pricesForBase(sheet, base, level)).toBe(first);
        const fresh = pricesForBase(copy(sheet), base, level);
        expect(fresh).not.toBe(first);
        expect(bitsOf(first)).toEqual(bitsOf(fresh));
        expect(first).toEqual(fresh);
      }
    }
  });

  it('keeps each item level apart (a Gnawed bone is sold for item level 64 or lower only)', () => {
    expect(pricesForBase(sheet, amulets, 64).currency['desecrate_gnawed']).toBe(0.5);
    expect(pricesForBase(sheet, amulets, 65).currency['desecrate_gnawed']).toBeUndefined();
    expect(pricesForBase(sheet, amulets, 64).currency['desecrate_gnawed']).toBe(0.5);
  });

  it('keeps each base and each sheet apart', () => {
    expect(pricesForBase(sheet, boots, 82).currency['desecrate']).toBe(frozen.bones!['rib']);
    expect(pricesForBase(sheet, amulets, 82).currency['desecrate']).toBe(frozen.bones!['collarbone']);
    const dear: Prices = { ...sheet, currency: { ...sheet.currency, exalt: 12_345 } };
    expect(pricesForBase(sheet, boots, 82).currency['exalt']).toBe(frozen.currency['exalt']);
    expect(pricesForBase(dear, boots, 82).currency['exalt']).toBe(12_345);
  });

  it('freezes what it built, so a write into a kept answer throws rather than reach the next caller', () => {
    const p = pricesForBase(sheet, boots, 82);
    expect(p).not.toBe(sheet);
    expect(() => { p.currency['exalt'] = 0; }).toThrow(TypeError);
    expect(pricesForBase(sheet, boots, 82).currency['exalt']).toBe(frozen.currency['exalt']);
    // The caller's own sheet is never frozen.
    expect(Object.isFrozen(sheet)).toBe(false);
    expect(Object.isFrozen(sheet.currency)).toBe(false);
  });
});
