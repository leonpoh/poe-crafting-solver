// A plan past the cap of cards (`LADDER_CARDS`), as the page draws it: the cards a player reached stay while the page draws again.
// The cap is one card here, so every card after the first is one added as the player reaches it (words.ts `Walk.add`).
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { answered, openSimple, settled, shippedEngine } from '../test/simplePage.tsx';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
vi.mock('./words.ts', async (orig) => ({ ...(await orig<typeof import('./words.ts')>()), LADDER_CARDS: 1 }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

const card = (part: number): HTMLElement => document.querySelectorAll<HTMLElement>('ol.lv')[part]!.querySelector<HTMLElement>('.lv-one')!;
const number = (part: number): string => card(part).querySelector('.lv-stepno')!.textContent;
const links = (part: number, name: RegExp): HTMLElement[] => [...card(part).querySelectorAll<HTMLElement>('.fl-next button')].filter((b) => name.test(b.textContent));

it('keeps the card a player reached in part 2 of the item part 1 left, when a price is typed (2026-12-30)', async () => {
  // Part 2 was made afresh on every draw of the page: it lost the cards added past the cap, and went back to its first one.
  const wire = { v: 1, m: 'w', b: 'Helmets_int', n: 'Ancestral Tiara', lv: 82, t: [['Helmets_int/LocalEnergyShieldPercent', 3], ['Helmets_int/IncreasedLife', 5], ['Helmets_int/ItemFoundRarityIncrease', 2]], bd: '1', sp: 1, o: 'p', fr: 0, wh: 0 };
  const user = await openSimple({ oneStep: true, url: `/simple.html?c=${btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` });
  await answered();
  await settled();
  // Part 1, by its likeliest way on, to a result that finishes it with other mods beside.
  const own = (): boolean => /starts from the item you finished part 1 with/.test(document.querySelectorAll('ol.lv')[1]!.closest('.s-result')!.textContent);
  const seen = new Set<string>();
  for (let i = 0; i < 60 && !own(); i++) {
    const done = links(0, /Go on to part 2/)[0];
    const on = done ?? links(0, /^\d+\.\d+$/).find((b) => !seen.has(b.textContent)) ?? links(0, /^\d+\.\d+$/)[0]!;
    seen.add(on.textContent);
    await user.click(on);
  }
  expect(own()).toBe(true);
  const first = number(1);
  await user.click(links(1, /^\d+\.\d+$/).find((b) => !first.endsWith(b.textContent))!);
  const at = number(1), holds = card(1).querySelector('.fl-from')!.textContent;
  expect(at).not.toBe(first);
  const price = await waitFor(() => { const box = document.querySelector<HTMLInputElement>('.bi input'); if (!box) throw new Error('no price box yet'); return box; }, { timeout: 30_000 });
  await user.type(price, '5');
  expect(number(1)).toBe(at);
  expect(card(1).querySelector('.fl-from')!.textContent).toBe(holds);
  // And the way back is still there.
  await user.click([...card(1).querySelectorAll<HTMLElement>('.lv-stepnav-top button')].find((b) => /Back/.test(b.textContent))!);
  expect(number(1)).toBe(first);
}, 300_000);
