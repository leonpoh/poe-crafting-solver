// The in-game overlay on the plan of an item the player owns, once they go on with a new white base instead (2026-12-29).
// The address is set before the page's modules load, as in simple/flows.overlay.test.tsx.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, cleanup, act, fireEvent, screen } from '@testing-library/react';
import { shippedEngine, pageErrors } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from '../simple/share.ts';
import { EN } from '../lib/i18n.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ring = (rarity: 'Normal' | 'Magic' | 'Rare', ...mods: string[]): string =>
  [`Item Class: Rings\nRarity: ${rarity}`, ...(rarity === 'Rare' ? ['Doom Loop'] : []), 'Sapphire Ring', '--------', 'Item Level: 82', '--------', ...mods].join('\n');
const LIFE = '+105 to maximum Life';
const craft: SharedCraft = {
  startMode: 'paste', baseId: 'Rings', level: 82, startText: ring('Rare', LIFE, '+30 to Strength'), runes: [], baseDiv: '0.01', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
  targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }, { modId: 'Rings/FireResistance', tierDisplay: 5 }],
};
const strip = () => document.querySelector('.ov-strip')?.textContent ?? '';
const cardItem = () => document.querySelector('.ov-step .ov-from')?.textContent ?? '';
const copy = (text: string): void => { act(() => { window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text })); }); };

describe('the overlay on an owned item', () => {
  it('goes from a copied white base to that base’s own plan, and follows it there', async () => {
    const errors = pageErrors();
    localStorage.clear(); localStorage.setItem('simple-plan-view2', 'cards');
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    window.history.replaceState(null, '', `/simple.html?${SHARE_PARAM}=${encodeCraft(craft)}&overlay=1`);
    vi.resetModules();
    const [{ SimpleApp }, { I18nProvider }] = await Promise.all([import('../simple/SimpleApp.tsx'), import('../simple/I18n.tsx')]);
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await waitFor(() => { copy(ring('Rare', LIFE, '+30 to Strength')); expect(strip()).toMatch(/^Your item is on this card\./); }, { timeout: 200_000, interval: 500 });
    expect(cardItem()).toMatch(/Life/);

    copy(ring('Normal'));
    expect(strip()).toMatch(/^This plan is for your own item\. A new white Sapphire Ring has another plan\./);
    fireEvent.click(screen.getByRole('button', { name: 'Start over on a new base' }));
    // Its plan opens on the white base, and copies are read against it.
    await waitFor(() => expect(cardItem()).toMatch(/White Sapphire Ring.*No mods/), { timeout: 200_000, interval: 200 });
    await waitFor(() => { copy(ring('Normal')); expect(strip()).toMatch(/^Your item is on this card\./); }, { timeout: 30_000, interval: 500 });
    expect(document.querySelector('.ov-num')?.textContent).toBe('Step 1.1');
    expect(errors).toEqual([]);
  }, 300_000);
});
