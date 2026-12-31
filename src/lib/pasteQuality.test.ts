// A ring's or amulet's catalyst quality is in the numbers it prints, and comes off before a tier is read (raisedRoll.ts).
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { readPastedItem } from './pasteItem.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const copy = (base: string, quality: string, lines: string): string =>
  `Item Class: ${/Amulet/.test(base) ? 'Amulets' : 'Rings'}\nRarity: Rare\nDoom Loop\n${base}\n--------\n${quality}Item Level: 82\n--------\n${lines}`;
const q = (type: string, percent = 20): string => `Quality (${type} Modifiers): +${percent}% (augmented)\n--------\n`;
/** The tier of the mod whose id ends in `mod`, or the tiers it could be. */
const tiers = (text: string, mod: string): number[] | undefined =>
  readPastedItem(data, text)!.rows.find((r) => (r.assumed?.modId ?? '').endsWith(mod))?.tiers.map((t) => t.display);

describe('catalyst quality on a pasted ring or amulet', () => {
  // Printed lines and the rolls behind them, as poe.ninja serves both (read 2026-12-18).
  it.each([
    ['Gold Ring', 'Life', '+117 to maximum Life', '/IncreasedLife', '+98 to maximum Life'],
    ['Gold Ring', 'Fire', '+43% to Fire Resistance', '/FireResistance', '+36% to Fire Resistance'],
    ['Topaz Ring', 'Lightning', '+40% to Lightning Resistance', '/LightningResistance', '+34% to Lightning Resistance'],
    ['Gold Amulet', 'Life', '+106 to maximum Life', '/IncreasedLife', '+89 to maximum Life'],
  ])('%s with 20%% %s quality: %s is read at the tier of its roll', (base, type, printed, mod, roll) => {
    const real = tiers(copy(base, '', roll), mod);
    expect(real).toHaveLength(1);
    expect(tiers(copy(base, q(type), printed), mod)).toEqual(real);
    // The same line with no quality is a better roll: the case the fix must not touch.
    expect(tiers(copy(base, '', printed), mod)).not.toEqual(real);
  });

  it('leaves a modifier of another type as printed', () => {
    const line = '+117 to maximum Life';
    expect(tiers(copy('Gold Ring', q('Fire'), line), '/IncreasedLife')).toEqual(tiers(copy('Gold Ring', '', line), '/IncreasedLife'));
  });

  it('reads a number that quality can never print as the plain roll', () => {
    // No whole roll raised by 20% prints 119, so the text gives rolls, not raised numbers.
    const line = '+119 to maximum Life';
    expect(tiers(copy('Gold Ring', q('Life'), line), '/IncreasedLife')).toEqual(tiers(copy('Gold Ring', '', line), '/IncreasedLife'));
  });

  it('no longer calls a raised top roll Sanctified', () => {
    const r = readPastedItem(data, copy('Gold Ring', q('Life'), '+158 to maximum Life'))!; // 132 rolled
    expect(r.rows[0]).toMatchObject({ sanctified: false, tierDisplay: 1 });
  });

  it('keeps the tier a Ctrl+Alt+C copy names', () => {
    const line = '{ Prefix Modifier "Robust" (Tier: 3) — Life }\n+117(80-99) to maximum Life';
    expect(tiers(copy('Gold Ring', q('Life'), line), '/IncreasedLife')).toEqual([3]);
  });
});
