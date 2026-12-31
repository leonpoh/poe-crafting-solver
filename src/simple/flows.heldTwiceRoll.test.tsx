// A pasted item that holds a wanted mod twice, once under the tier asked for and once good enough (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openSimple, answered, settled, shippedEngine } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('the first card of a pasted item holding one mod twice', () => {
  // The crafted Life is the one that counts; it was drawn with the rolled one's number, "+97 to maximum Life (essence)".
  it("draws the good one with its own roll, not the low one's", async () => {
    const helmet = ['Item Class: Helmets', 'Rarity: Rare', 'Doom Thing', 'Kamasan Tiara', '--------', 'Item Level: 82', '--------', '+84 to maximum Mana (fractured)',
      '+97 to maximum Life', '+99 to maximum Life (crafted)'].join('\n');
    await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ v: 1, m: 'p', b: 'Helmets_int', lv: 82, st: helmet,
      t: [['Helmets_int/IncreasedLife', 4], ['Helmets_int/FireResistance', 5]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '8' })).toString('base64url')}` });
    await answered();
    await settled();
    const card = document.querySelector('ol.lv .lv-one')!;
    expect(card).toHaveTextContent('+99 to maximum Life (essence)');
    expect(card).toHaveTextContent('Junk: low maximum Life');
    expect(card).not.toHaveTextContent('+97 to maximum Life (essence)');
  }, 300_000);
});
