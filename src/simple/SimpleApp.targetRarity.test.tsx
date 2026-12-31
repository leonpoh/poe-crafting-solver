// The target's item box is drawn Magic or Rare by what the finished item has to hold. A Magic item holds at most one
// prefix and one suffix (the engine's Magic 1+1 rung, probability.ts `slotLimit`), so the box read the rarity off the
// number of target ROWS (more than two: Rare). Two wanted prefixes were drawn as a Magic item, which no item can be,
// and a group of interchangeable mods ("any 1 of these 3") counted every member, so one prefix and any one of three
// suffixes, an item Magic can hold, was drawn Rare.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { CRAFT_KEY, encodeCraft, type SharedCraft, type SharedTarget } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

const craftOf = (targets: SharedTarget[]): SharedCraft => ({
  startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets,
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
});

/** The rarity class the target's item box is drawn with. */
async function targetRarity(targets: SharedTarget[]): Promise<string> {
  localStorage.setItem(CRAFT_KEY, encodeCraft(craftOf(targets)));
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  const box = document.querySelector('.s-targetgrid figure.ic-goal');
  expect(box).not.toBeNull();
  return [...box!.classList].find((c) => /^ic-(normal|magic|rare)$/.test(c)) ?? '';
}

afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('the target item box’s rarity', () => {
  it('two wanted prefixes are a Rare item: a Magic one holds a single prefix', async () => {
    expect(await targetRarity([
      { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      { modId: 'Rings/IncreasedMana', tierDisplay: 1 },
    ])).toBe('ic-rare');
  }, 60_000);

  it('one prefix and any one of three suffixes fit a Magic item', async () => {
    expect(await targetRarity([
      { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      { modId: 'Rings/FireResistance', tierDisplay: 1, slot: 1, need: 1 },
      { modId: 'Rings/ColdResistance', tierDisplay: 1, slot: 1, need: 1 },
      { modId: 'Rings/LightningResistance', tierDisplay: 1, slot: 1, need: 1 },
    ])).toBe('ic-magic');
  }, 60_000);

  it('one prefix and one suffix stay Magic, and three mods are Rare', async () => {
    expect(await targetRarity([
      { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      { modId: 'Rings/FireResistance', tierDisplay: 1 },
    ])).toBe('ic-magic');
    cleanup(); localStorage.clear();
    expect(await targetRarity([
      { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      { modId: 'Rings/FireResistance', tierDisplay: 1 },
      { modId: 'Rings/ColdResistance', tierDisplay: 1 },
    ])).toBe('ic-rare');
  }, 60_000);
});
