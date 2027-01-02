// A pasted bow at 20% quality already: the plan asks for none at the end, and none of the new bases it may go through is raised
// (2027-01-02, until when every one of them was, before its mods, in the cost and on a card).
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

it('raises nothing where the pasted item has its quality already, and counts none for the new bases', async () => {
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
  await answered();
  await settled();
  expect(results()).toHaveTextContent(/Starting from your own item/);
  expect(screen.queryByTestId('quality-fill')).toBeNull();
  expect(results()).not.toHaveTextContent(/Whetstone/);
}, 300_000);
