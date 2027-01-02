// The in-game overlay on a fracture-first plan (the scan of 2026-12-29). Rolling its one mod ended Part 0 for the strip: it said
// "Done", Part 0 drew no card at all, and part 1's card opened on an item nobody had fractured yet. The plan
// is a saved one (`savedFracturePlan`): no new plan fractures from a white base.
import { it, expect, vi, afterEach } from 'vitest';
import { waitFor, cleanup, act } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, savedFracturePlan, pageErrors } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const shoes = (...m: string[]): string => ['Item Class: Boots', 'Rarity: Rare', 'Doom Track', 'Bladed Shoes', '--------', 'Item Level: 82', '--------', ...m].join('\n');
const fractured = (m: string): string => m.replace('{ ', '{ Fractured ');
const FIRE = '{ Suffix Modifier "of the Furnace" (Tier: 4) }\n+28% to Fire Resistance';
const SPEED = '{ Prefix Modifier "Stallion\'s" (Tier: 4) }\n20% increased Movement Speed';
const LIFE = '{ Prefix Modifier "Rotund" (Tier: 3) }\n+105 to maximum Life';
const MANA = '{ Prefix Modifier "Gentian" (Tier: 2) }\n+95 to maximum Mana';
const DEXTERITY = '{ Suffix Modifier "of the Leopard" (Tier: 3) }\n+25 to Dexterity';

const strip = () => document.querySelector('.ov-strip')?.textContent ?? '';
const ladder = (i: number) => document.querySelectorAll('ol.lv')[i]!.querySelector('.lv-one');
const title = () => ladder(0)?.querySelector('.lv-title')?.textContent;
const copy = (text: string): void => { act(() => { window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text })); }); };
/** The mods on the item the card in front of the player is about. */
const holds = () => ladder(0)!.querySelectorAll('.fl-from ul.mc-mods > li.mc-want, .fl-from ul.mc-mods > li.mc-junk').length;

it('the overlay takes a rolled item through the lock-in, and only then on to part 1', async () => {
  const errors = pageErrors();
  const old = savedFracturePlan();
  // Whether it is the overlay is read from the address as the page's code loads.
  const url = `${old.url}&overlay=1`;
  window.history.replaceState(null, '', url);
  vi.resetModules();
  const { openPage } = await import('../test/simplePage.tsx');
  await openPage(url, { oneStep: true, routes: old.routes });
  await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBeGreaterThan(1), { timeout: 60_000, interval: 200 });
  const part1 = () => ladder(1)?.querySelector('.ov-num')?.textContent;
  const opened = part1();

  // Rolled: the lock-in's first card, holding this very item, and part 1 stays where it was.
  // Copied again until the overlay listens. Not inside `waitFor`: each copy redraws the page, which runs it again at once, for ever.
  for (let i = 0; i < 40 && title() !== 'Top it up to four mods'; i++) {
    copy(shoes(FIRE, DEXTERITY));
    await new Promise((r) => { setTimeout(r, 250); });
  }
  expect(title()).toBe('Top it up to four mods');
  expect(strip()).toMatch(/^Your item is on this card\./);
  expect(holds()).toBe(2);
  expect(part1()).toBe(opened);
  // Four mods: the Fracturing Orb.
  copy(shoes(LIFE, MANA, FIRE, DEXTERITY));
  expect(title()).toMatch(/^Lock in .*Fire Resistance/);
  expect(part1()).toBe(opened);
  // The mod locked: annul the others, one at a time.
  copy(shoes(fractured(FIRE), LIFE, MANA, DEXTERITY));
  expect(title()).toBe('Annul the other mods');
  expect(ladder(0)).toHaveTextContent('3 Orbs of Annulment');
  copy(shoes(fractured(FIRE), MANA, DEXTERITY));
  expect(title()).toBe('Annul the other mods');
  expect(ladder(0)).toHaveTextContent('2 Orbs of Annulment');
  // Only the locked mod left: part 1 starts.
  copy(shoes(fractured(FIRE)));
  expect(strip()).toMatch(/^Your item is on this card\./);
  expect(ladder(1)!.querySelector('.ov-num')).toBeInTheDocument();
  // Part 1 is done, so it is off its first one when the next lock goes wrong.
  copy(shoes(SPEED, fractured(FIRE)));
  expect(part1()).not.toBe(opened);
  // Another mod locked: a new white base, and Part 0's first card.
  copy(shoes(LIFE, MANA, FIRE, DEXTERITY));
  copy(shoes(FIRE, fractured(LIFE), MANA, DEXTERITY));
  expect(strip()).toMatch(/^Another mod got locked\. The plan starts over from here\. Set this item aside and take a new white .*Shoes\./);
  expect(ladder(0)!.querySelector('.ov-num')).toHaveTextContent(/\.1$/);
  // …and part 1 is back on its first card too. It stayed on the item set aside until the next copy (2026-12-30).
  expect(part1()).toBe(opened);
  expect(errors).toEqual([]);
}, 300_000);
