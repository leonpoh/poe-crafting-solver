// A pasted item that already has every mod asked for (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { openSimple, answered, settled, results, shippedEngine } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const open = (b: string, st: string, t: unknown[]) => openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ v: 1, m: 'p', b, lv: 82, st, t,
  sp: 1, o: 'a', fr: 0, wh: 0, bd: '1' })).toString('base64url')}` });

describe('a held item with no step left to craft', () => {
  // Only "The whole craft: about 0.0 ex on average" and a Start crafting button that led nowhere (2026-12-30).
  it('says so where it has every mod asked for, with nothing to start', async () => {
    const belt = ['Item Class: Belts', 'Rarity: Rare', 'Doom Buckle', 'Heavy Belt', '--------', 'Item Level: 82', '--------', '+109 to maximum Life', '+28% to Fire Resistance'].join('\n');
    await open('Belts', belt, [['Belts/IncreasedLife', 4], ['Belts/FireResistance', 5]]);
    await answered();
    await settled();
    expect(results()).toHaveTextContent('Your item already has every mod you asked for.');
    expect(screen.queryByRole('button', { name: 'Start crafting' })).toBeNull();
  }, 300_000);
});
