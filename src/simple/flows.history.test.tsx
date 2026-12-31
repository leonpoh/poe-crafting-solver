// Forward to a craft, or a refresh of it (2026-12-29): the page takes a craft's link out of the address bar once it has
// read it, so coming back to it brought the form and no plan. Its history entry keeps the link (historyEntry.ts).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { EN } from '../lib/i18n.ts';
import { shippedEngine, openPage } from '../test/simplePage.tsx';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft } from './share.ts';
import { openedHere } from './historyEntry.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const craft = encodeCraft({
  startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto',
  fracture: false, whittle: false, targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }],
});
const planned = () => waitFor(() => {
  expect(document.querySelector('#plan-result')).not.toBeNull();
  expect(document.querySelector('.s-progress')).toBeNull();
}, { timeout: 240_000 });

describe('a craft opened from the library, come back to', () => {
  it('is worked out again on Forward or a refresh, until the player changes it', async () => {
    const user = await openPage(`/simple.html?c=${craft}&from=library`);
    // The note at the top says it is being worked out while it is, and leads to it.
    const note = (await screen.findByText(/Opened from the craft library/, {}, { timeout: 20_000 })).closest('p')!;
    // (Both read at once: a quick solve can end between two looks.)
    await waitFor(() => {
      expect(note).toHaveTextContent(EN['held.calc']!);
      expect(note).toHaveTextContent(EN['open.goTo']!);
    }, { interval: 5 });
    await planned();
    expect(note).not.toHaveTextContent(EN['open.goTo']!);
    expect(window.location.search).toBe('');
    expect(openedHere()).toEqual({ c: craft, from: 'library' });
    // The same history entry, its page loaded again.
    cleanup();
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    expect(await screen.findByText(/Opened from the craft library/, {}, { timeout: 20_000 })).toBeInTheDocument();
    await planned();
    // Changed by hand: what they made of it is what comes back, as a form.
    await user.type(screen.getByRole('textbox', { name: EN['s3.budget'] }), '20');
    await waitFor(() => expect(openedHere()).toBeNull());
  }, 300_000);
});
