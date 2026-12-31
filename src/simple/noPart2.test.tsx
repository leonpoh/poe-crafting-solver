// A part with no plan (its mod comes only from a currency with no price, like a Bloodvial's) has no card to open: the
// part before it said "Go on to part 2" and pressing it did nothing, and the page called the craft "too big to work out
// in time", which it is not (a scan, 2026-12-29).
import { expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/react';
import { openPage, results, shippedEngine } from '../test/simplePage.tsx';
import { encodeCraft } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));

it('"Go on to part 2" goes to part 2\'s box where that part has no plan, and it is not called too big', async () => {
  const currency = { ...engine.prices.currency };
  for (const k of Object.keys(currency)) if (k.startsWith('bloodmark:')) delete currency[k];
  engine.prices = { ...engine.prices, currency };
  const c = encodeCraft({ startMode: 'white', baseId: 'Rings', baseName: 'Ruby Ring', level: 82, startText: '', runes: [], baseDiv: '0.01', budgetDiv: '', spare: false, split: 'auto', fracture: false, whittle: false,
    targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 8 }, { modId: 'Rings/Blood_MarakethRingWindSkillLevel1', tierDisplay: 1 }] });
  await openPage(`/simple.html?c=${c}`, { oneStep: true });
  await waitFor(() => expect(results().textContent).toMatch(/only a Bloodvial makes it/), { timeout: 200_000 });
  await waitFor(() => expect(results().textContent).toMatch(/Which order is cheaper/), { timeout: 60_000 });
  expect(results().textContent).not.toMatch(/too big to work out/);
  const at: Element[] = [];
  Element.prototype.scrollIntoView = function (this: Element) { at.push(this); };
  const go = await waitFor(() => {
    const cards = () => [...document.querySelectorAll('ol.lv button.sc-link')];
    const b = cards().find((x) => /^Go on to part 2$/.test(x.textContent ?? ''));
    if (!b) { const next = cards().find((x) => /^\d+\.\d+$/.test(x.textContent ?? '')); if (next) fireEvent.click(next); }
    expect(b).toBeDefined();
    return b!;
  }, { timeout: 20_000 });
  at.length = 0;
  fireEvent.click(go);
  await waitFor(() => expect(at.some((el) => /only a Bloodvial makes it/.test(el.textContent ?? '') && !el.querySelector('ol.lv'))).toBe(true));
}, 300_000);
