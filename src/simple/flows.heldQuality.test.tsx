// A pasted item whose plan goes through new white bases, each raised with catalysts: it never costs more than the same craft
// from a white base (it read 2.1 div until 2026-12-29, and 1.2 from a white base), and the solver counts each new base's
// catalysts (1.8 div both ways until 2026-12-30, 0.8 since).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { withPrices, openSimple, answered, settled, results } from '../test/simplePage.tsx';

// A dear catalyst for Life, and a base worth next to nothing: throwing bases away looked free to the solver.
// And dear ones for Cold and Lightning, for the white ring below.
const engine = withPrices({ 'catalyst:flesh': 20, 'catalyst:tuls': 65, 'catalyst:eshs': 53 });
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Amethyst Ring', '--------', 'Item Level: 82', '--------',
  '+90 to maximum Life', '+50 to maximum Mana', '+80 to Accuracy Rating', '+20 to Strength', '+20 to Dexterity (fractured)', '+20 to Intelligence'].join('\n');
const craft = { v: 1, b: 'Rings', lv: 82, t: [['Rings/IncreasedLife', 4], ['Rings/ChaosResistance', 4]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.01' };

async function costOf(more: object, keepStorage = false): Promise<number> {
  await openSimple({ oneStep: true, keepStorage, url: `/simple.html?c=${Buffer.from(JSON.stringify({ ...craft, ...more })).toString('base64url')}` });
  // The link starts the search by itself.
  await answered();
  await settled();
  const read = /about ([\d.,]+) (ex|div)/.exec(results().querySelector('.s-headline-cost')?.textContent ?? '')!;
  return Number(read[1]!.replace(/,/g, '')) * (read[2] === 'div' ? engine.prices.currency['divine']! : 1);
}

describe('a pasted item beside cheap bases and dear catalysts', () => {
  it('never costs more than the same craft from a white base, and sets the item aside', async () => {
    const pasted = await costOf({ m: 'p', st: RING });
    expect(results()).toHaveTextContent(/the plan sets your item aside/);
    expect(results()).toHaveTextContent(/this is what it costs from new white bases/);
    expect(results().querySelector('ol.lv .fl-from')).toHaveTextContent(/White/);
    // The base it starts on is what gets the catalysts, never the item.
    expect(results()).toHaveTextContent(/raise the (white )?base to 20% quality/);
    await waitFor(() => expect(screen.queryByText(/raise your item to/)).toBeNull());
    cleanup();
    const white = await costOf({ m: 'w' });
    expect(pasted).toBeLessThanOrEqual(white * 1.001);
    // 1,188 ex before the solver counted the catalysts of the bases it throws away.
    expect(white).toBeLessThan(800);
  }, 600_000);
});

// The same quality counted in a white base's own choice: this ring read 7.7 div, 7.0 of it catalysts for bases thrown away;
// 4.8 once the page weighed a part 2 that never starts over, and 4.2 since the solver counts them (2026-12-30); 4.6 on 2026-12-31, when a bone's offers changed.
describe('a white ring beside cheap bases and dear catalysts', () => {
  it('throws away no more bases than their quality is worth', async () => {
    const cost = await costOf({ m: 'w', t: [['Rings/ColdDamage', 5], ['Rings/LightningResistance', 5]], bd: '0.02' });
    expect(results()).toHaveTextContent(/Part 2/);
    expect(cost / engine.prices.currency['divine']!).toBeLessThan(4.7);
  }, 600_000);
});
