// Part 2 puts a Bloodvial on the item part 1 makes, and none goes on an item with a desecrated mod (`markedMid`). Part 1 told the
// player to Desecrate, then part 2 said the item it finished with was only good to set aside (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { withPrices, openSimple, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = withPrices({ 'bloodmark:komaki': 200, fracturing: 1300, bloodstone: 160 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a Bloodvial in part 2', () => {
  it('part 1 spends no bone: its item could not take the vial', async () => {
    await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Spears', baseName: 'Winged Spear', level: 82, startText: '',
      targets: [{ modId: 'Spears/LocalPhysicalDamagePercent', tierDisplay: 3 }, { modId: 'Spears/Blood_SpearCorruptedBlood1', tierDisplay: 1 }],
      runes: [], baseDiv: '0.05', budgetDiv: '', spare: true, split: 'prefixes', fracture: false, whittle: false })}` });
    await answered(500_000);
    await settled();
    const text = results().textContent ?? '';
    expect(text).toMatch(/Part 2 · Then the suffixes/);
    expect(text).toMatch(/Bloodvial of Komaki/);
    expect(text).not.toMatch(/Desecrat/);
    expect(text).not.toMatch(/Collarbone|Jawbone|Rib/);
  }, 600_000);
});
