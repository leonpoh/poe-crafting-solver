// "Blocks yours" is said of a low roll that keeps out a mod still missing. Asked for Fire and Cold, a low Fire Resistance beside
// the Cold lost those words, as if it were in nobody's way (a scan of the cards, 2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------',
  '+105 to maximum Life', '+12% to Fire Resistance', '+33% to Cold Resistance'].join('\n');

describe('a low resistance beside another resistance', () => {
  it('still blocks the one asked for that is missing', async () => {
    // No base price: with one, the ring is set aside at once for a new base an Essence works on, and is never drawn.
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'paste', baseId: 'Rings', level: 82, startText: RING,
      targets: [{ modId: 'Rings/FireResistance', tierDisplay: 3 }, { modId: 'Rings/ColdResistance', tierDisplay: 3 }],
      runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
    await findIt(user);
    await answered();
    await settled();
    const from = [...results().querySelectorAll('ol.lv .fl-from .mc-mods > li')].map((l) => l.textContent ?? '');
    expect(from.filter((t) => /low Fire Resistance/.test(t))).toEqual([expect.stringContaining('low Fire Resistance (blocks yours)')]);
  }, 600_000);
});
