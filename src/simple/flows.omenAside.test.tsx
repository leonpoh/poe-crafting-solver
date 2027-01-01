// A pasted ring with catalyst quality of its own that the plan sets aside at once, on a plan with the Omen of Catalysing
// Exaltation: the first card raises the new WHITE base, which has none of the ring's quality. Until 2026-12-30 it drew the white
// base with the ring's +10% (about 6 catalysts where it takes 12), and at +20% there was no card at all; and the ring counted as
// a base that used its catalysts, so the bases thrown away before the omen cost none.
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, answered, settled, results } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, 'catalyst:flesh': 8 }, omens: { ...frozen.omens, OmenofCatalysingExaltation: 33 } } };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const craft = { v: 1, b: 'Rings', n: 'Amethyst Ring', lv: 82, t: [['Rings/IncreasedLife', 1]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.5' };
const ring = (quality: number, dexterity: string): string => ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Amethyst Ring', '--------', `Quality (Life Modifiers): +${quality}% (augmented)`, '--------',
  'Item Level: 82', '--------', '+90 to maximum Mana', '+80 to Accuracy Rating', '+12 to Evasion Rating', '+20 to Strength', dexterity, '+20 to Intelligence'].join('\n');
/** The first card's words, and the catalysts it buys: the part's own, and the cost card's for the quality. */
async function read(more: object): Promise<{ card: string; buys: number }> {
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ ...craft, ...more })).toString('base64url')}` });
  await answered();
  await settled();
  const card = screen.getByTestId('quality-first').textContent ?? '';
  const row = [...results().querySelectorAll('.s-shop li')].find((li) => /Flesh Catalyst/.test(li.textContent ?? ''));
  const extra = [...screen.getByTestId('cost-rows').children].find((x) => /× Flesh Catalyst/.test(x.textContent));
  const besides = Number(/about ([\d.]+) × Flesh Catalyst/.exec(extra?.textContent ?? '')?.[1] ?? 0) * (/−/.test(extra?.textContent ?? '') ? -1 : 1);
  const out = { card, buys: Number(row!.querySelector('.s-times')!.textContent) + besides };
  cleanup();
  return out;
}

it('raises the new white base from nothing, and counts it as the same craft from a white base does', async () => {
  const white = await read({ m: 'w' });
  expect(white.card).toMatch(/Omen of Catalysing Exaltation/);
  // A fractured mod in the way: the plan sets the ring aside as it stands.
  for (const st of [ring(20, '+20 to Dexterity (fractured)'), ring(10, '+20 to Dexterity (fractured)')]) {
    const aside = await read({ m: 'p', st });
    expect(aside.card).toMatch(/raise the base to 20% quality/);
    expect(aside.card).toMatch(/about 12 × Flesh Catalyst/);
    expect(aside.card).not.toMatch(/Modifiers\): \+10%/);
    expect(Math.abs(aside.buys - white.buys)).toBeLessThanOrEqual(1);
  }
}, 400_000);
