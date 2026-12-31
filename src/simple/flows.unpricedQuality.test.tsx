// A pasted body armour that has every mod asked for and lacks only quality, whose Scraps have no price: the page said the whole
// craft costs "about 0.0 ex" (2026-12-30).
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { shippedEngine, openSimple, answered, settled, results } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

it('an item that lacks only quality with no price says so, not "0.0 ex"', async () => {
  const st = ['Item Class: Body Armours', 'Rarity: Rare', 'Doom Shell', 'Soldier Cuirass', '--------', 'Item Level: 82', '--------', '+105 to maximum Life', '+38% to Fire Resistance'].join('\n');
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ v: 1, m: 'p', b: 'Body_Armours_str', lv: 82, st, q: 20,
    t: [['Body_Armours_str/IncreasedLife', 9], ['Body_Armours_str/FireResistance', 4]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '1' })).toString('base64url')}` });
  await answered();
  await settled();
  expect(results().querySelector('.s-quality')).toHaveTextContent('no price yet');
  expect(document.body).toHaveTextContent("Armourer's Scrap on one item (no price yet, so not in the cost yet)");
  expect(results().querySelector('.s-headline-cost')).toHaveTextContent(/^no price yet for what is left to use$/);
}, 300_000);
