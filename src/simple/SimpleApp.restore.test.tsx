// The base price box after a reload or a shared link: it reads what the player left in it. A craft is only ever
// written with the box as it stood, and the box starts at the 1 divine placeholder, so a craft whose box is empty
// is one whose player emptied it (a base they already own). Before 2026-11-22 an emptied box came back as the
// placeholder, which put 1 divine back into every cost the page drew.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { CRAFT_KEY, SHARE_PARAM, encodeCraft, type SharedCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

const craft = (baseDiv: string): SharedCraft => ({
  startMode: 'white', baseId: 'Boots_dex_int', level: 82, startText: '', targets: [],
  runes: [], baseDiv, budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
});

async function baseBox(): Promise<HTMLInputElement> {
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  return screen.getByLabelText<HTMLInputElement>(EN['s3.baseCost']!);
}

afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('the base price box on opening the page', () => {
  it('starts at the placeholder on a first visit', async () => {
    localStorage.clear();
    expect((await baseBox()).value).toBe('1');
  }, 60_000);

  it('keeps a price the player typed, after a reload', async () => {
    localStorage.setItem(CRAFT_KEY, encodeCraft(craft('3')));
    expect((await baseBox()).value).toBe('3');
  }, 60_000);

  it('stays empty after a reload when the player emptied it', async () => {
    localStorage.setItem(CRAFT_KEY, encodeCraft(craft('')));
    expect((await baseBox()).value).toBe('');
  }, 60_000);

  it('stays empty when a shared link was made with it empty', async () => {
    localStorage.clear();
    window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(craft(''))}`);
    expect((await baseBox()).value).toBe('');
  }, 60_000);
});
