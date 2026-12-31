// The in-game overlay's view of a plan, once part of a browser test (e2e/scenarios.spec.ts S29), now drawn in jsdom.
// The overlay app loads a plan's link with ?overlay=1 (read once, as SimpleApp.tsx loads: `OVERLAY`) and hands the page
// each item the game copies (overlayEvents.ts). So the address is set before the page's modules load.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { shippedEngine, pageErrors } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';
import { EN } from '../lib/i18n.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Movement Speed on Daggerfoot Shoes: S29's quick craft, as its copied link carries it. */
const craft: SharedCraft = {
  startMode: 'white', baseId: 'Boots_dex_int', level: 82, startText: '', targets: [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 4 }],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
};

describe('the overlay view (?overlay=1)', () => {
  it('S29 — the in-game overlay page follows a copied item onto its card', async () => {
    const errors = pageErrors();
    try { localStorage.clear(); localStorage.setItem('simple-plan-view2', 'cards'); } catch { /* none */ }
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    window.history.replaceState(null, '', `/simple.html?${SHARE_PARAM}=${encodeCraft(craft)}&overlay=1`);
    vi.resetModules();
    const [{ SimpleApp }, { I18nProvider }] = await Promise.all([import('./SimpleApp.tsx'), import('./I18n.tsx')]);
    const user = userEvent.setup();
    const copy = (text: string): void => { act(() => { window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text })); }); };
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    // An item copied while the plan still loads is read once the strip shows (the app sends the same copy only once).
    // Another item is ignored; a white base is the plan's first card.
    copy('Item Class: Rings\nRarity: Rare\nDoom Loop\nSapphire Ring\n--------\nItem Level: 82\n--------\n+105 to maximum Life');
    const strip = () => document.querySelector<HTMLElement>('.ov-strip');
    await waitFor(() => expect(strip()?.textContent ?? '').toMatch(/That isn.t your/), { timeout: 240_000, interval: 200 });
    // Only the step cards show: the page is marked as the overlay's, which hides the form (overlay.css), and no overlay
    // download is offered.
    expect(document.querySelector('.s-page')).toHaveClass('s-overlay');
    expect(document.querySelector('.s-alttab')).toBeNull();
    // The overlay draws each card small (OverlayStep.tsx): the player clicks the result they got, Back undoes it.
    const results = () => screen.getByRole('region', { name: 'Your crafting path' });
    const now = () => results().querySelector('.ov-step .ov-num')!.textContent;
    expect(now()).toBe('Step 1.1');
    const got = () => within(results().querySelector<HTMLElement>('.ov-step')!).getAllByRole('button', { name: /^Got this: / })[0]!;
    await user.click(got());
    await waitFor(() => expect(now()).not.toBe('Step 1.1'));
    await user.click(within(results()).getAllByRole('button', { name: '← Back' })[0]!);
    await waitFor(() => expect(now()).toBe('Step 1.1'));
    await user.click(got());
    await waitFor(() => expect(now()).not.toBe('Step 1.1'));
    copy('Item Class: Boots\nRarity: Normal\nCharmed Shoes\n--------\nItem Level: 82\n--------');
    await waitFor(() => expect(strip()).toHaveTextContent('Your item is on this card.'));
    expect(now()).toBe('Step 1.1');
    expect(errors).toEqual([]);
  }, 300_000);
});
