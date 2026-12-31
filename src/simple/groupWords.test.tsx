// "Any 1 of" crafts, as the cards name the mod that landed (a scan of every card, 2026-12-29).
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { openPage, results, shippedEngine } from '../test/simplePage.tsx';
import { encodeCraft, type SharedCraft } from './share.ts';

const engine = shippedEngine();
const shipped = engine.prices;
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); engine.prices = shipped; });

const craft = (over: Partial<SharedCraft> & Pick<SharedCraft, 'baseId' | 'targets'>): string => `/simple.html?c=${encodeCraft({ startMode: 'white', level: 82, startText: '', runes: [], baseDiv: '1',
  budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false, ...over })}`;
const cards = async (): Promise<string> => { await waitFor(() => expect(document.querySelectorAll('ol.lv li.fl-out').length).toBeGreaterThan(0), { timeout: 200_000 }); return results().textContent ?? ''; };

// Two mods an item can hold only one of are one mod to the solver, "A or B": no mod asked for had those words, so they kept their "X".
it('two mods of one family say their numbers', async () => {
  await openPage(craft({ baseId: 'Belts', targets: [{ modId: 'Belts/BeltFlaskLifeRecoveryRate', tierDisplay: 5, slot: 1, need: 1 }, { modId: 'Belts/BeltFlaskManaRecoveryRate', tierDisplay: 5, slot: 1, need: 1 }] }));
  const text = await cards();
  expect(text).toMatch(/\(\d+–\d+\)% increased Flask Life Recovery rate or \(\d+–\d+\)% increased Flask Mana Recovery rate/);
  expect(text).not.toMatch(/X% (increased )?Flask/);
}, 240_000);

// The solver keeps a group's essence mods as one, under the first one's name.
it('an essence\'s card names the mod that essence makes', async () => {
  const currency = { ...engine.prices.currency };
  for (const k of Object.keys(currency)) if (/^essence:.*Rings\/Essence_(Cold|Lightning)Resistance$/.test(k)) currency[k] = /Lightning/.test(k) ? 0.01 : 500;
  engine.prices = { ...engine.prices, currency };
  await openPage(craft({ baseId: 'Rings', baseName: 'Amethyst Ring', targets: [{ modId: 'Rings/ColdResistance', tierDisplay: 4, slot: 1, need: 1 }, { modId: 'Rings/LightningResistance', tierDisplay: 4, slot: 1, need: 1 }] }));
  await cards();
  const essence = await waitFor(() => {
    const c = [...document.querySelectorAll('ol.lv .fl-step')].find((x) => /Essence of Grounding/.test(x.querySelector('.fl-orb b')?.textContent ?? ''));
    if (!c) document.querySelector<HTMLElement>('ol.lv li.fl-out button.sc-link')?.click();
    expect(c).toBeDefined();
    return c!;
  }, { timeout: 20_000 });
  expect(essence.closest('.lv-one')!.querySelector('.lv-title')!.textContent).toMatch(/^Aims for \S+% to Lightning Resistance$/);
  const made = [...essence.querySelectorAll('li.fl-out .mc-added')].map((x) => x.textContent);
  expect(made.length).toBeGreaterThan(0);
  for (const t of made) expect(t).toMatch(/Lightning Resistance \(essence\)/);
}, 240_000);
