// A pasted bow at 20% quality already, on a plan that starts over on new white bases: each of those is raised too, in the cost and
// on a card. Until 2026-12-30 the cost held them and no card said so, so the finished bow of a player who followed the page had none.
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, answered, settled, results } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, whetstone: 3 } } };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const BOW = ['Item Class: Bows', 'Rarity: Rare', 'Doom Horn', 'Gemini Bow', '--------', 'Quality: +20% (augmented)', '--------', 'Item Level: 82', '--------',
  '140% increased Physical Damage', '+20 to Dexterity'].join('\n');
const craft = { v: 1, m: 'p', b: 'Bows', lv: 82, st: BOW, t: [['Bows/LocalPhysicalDamagePercent', 3], ['Bows/LocalIncreasedAttackSpeed', 3]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.5' };

it('says to raise each new white base when the pasted item needs no quality itself', async () => {
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
  await answered();
  await settled();
  expect(results()).toHaveTextContent(/Starting from your own item/);
  expect(screen.queryByTestId('quality-first')).toBeNull();
  const card = screen.getByTestId('quality-new');
  expect(card).toHaveTextContent(/Each new base: raise it to 20% quality/);
  expect(card).toHaveTextContent(/about 12 × Blacksmith's Whetstone/);
  // It is all in the part's list, with the bases it goes on: the pasted bow needs none.
  const all = /([\d.,]+ (?:ex|div)) in all/.exec(card.textContent ?? '')![1]!;
  const line = [...document.querySelectorAll('.pc-items li')].find((x) => /Whetstone/.test(x.textContent))!;
  expect(parseFloat(line.querySelector('.pc-cost')!.textContent)).toBeCloseTo(parseFloat(all), 1);
  expect(results()).toHaveTextContent(`Includes the quality (${all})`);
}, 300_000);
