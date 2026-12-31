// The first-visit walkthrough (Walkthrough.tsx): it walks the parts that are on the page, in order, is shown once per
// browser, and starts by itself only on a plain first visit, never over a shared plan.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { Walkthrough, markTourSeen, tourSeen, TOURS } from './Walkthrough.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { SHARE_PARAM, encodeCraft, type SharedCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

const title = (key: string): string => EN[`${key}.title`]!;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

function Page({ only }: { only: readonly string[] }) {
  return <div>{only.map((t) => <section key={t} data-tour={t}>{t}</section>)}</div>;
}

describe('the walkthrough', () => {
  it('walks the parts on the page in order, skips one that is not drawn, and is seen once done', async () => {
    const onClose = vi.fn();
    render(
      <I18nProvider initial="en" catalog={EN}>
        <Page only={['example', 'start', 'run']} />
        <Walkthrough name="intro" onClose={onClose} />
      </I18nProvider>,
    );
    // The example first: the way in for a player who isn't sure (2026-12-05).
    expect(screen.getByRole('dialog', { name: title('tour.example') })).toHaveTextContent('1 of 3');
    await userEvent.click(screen.getByRole('button', { name: EN['tour.next'] }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: title('tour.start') })).toBeInTheDocument());
    // "want" is not on this page, so the walk goes straight to the run button.
    await userEvent.click(screen.getByRole('button', { name: EN['tour.next'] }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: title('tour.run') })).toHaveTextContent('3 of 3'));
    await userEvent.click(screen.getByRole('button', { name: EN['tour.back'] }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: title('tour.start') })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: EN['tour.next'] }));
    await waitFor(() => expect(screen.getByRole('button', { name: EN['tour.done'] })).toBeInTheDocument());
    expect(tourSeen('intro')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: EN['tour.done'] }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(tourSeen('intro')).toBe(true);
  });

  it('is skipped by Escape, and counts as seen', async () => {
    const onClose = vi.fn();
    render(
      <I18nProvider initial="en" catalog={EN}>
        <Page only={['start-crafting', 'how']} />
        <Walkthrough name="follow" onClose={onClose} />
      </I18nProvider>,
    );
    expect(screen.getByRole('dialog', { name: title('tour.follow') })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(tourSeen('follow')).toBe(true);
  });

  it('says seen when storage is blocked, so it never shows on every visit', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(tourSeen('intro')).toBe(true);
    get.mockRestore();
    expect(tourSeen('intro')).toBe(false);
    markTourSeen('intro');
    expect(tourSeen('intro')).toBe(true);
  });

  it('has its words in the English catalog', () => {
    for (const s of [...TOURS.intro, ...TOURS.follow]) {
      expect(EN[`${s.key}.title`], s.key).toBeTruthy();
      expect(EN[`${s.key}.body`], s.key).toBeTruthy();
    }
  });
});

const craft: SharedCraft = {
  startMode: 'white', baseId: 'Boots_dex_int', level: 82, startText: '', targets: [],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
};

async function openPage(): Promise<void> {
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
}

describe('the walkthrough on the page', () => {
  it('starts by itself on a first visit, and not again once skipped', async () => {
    await openPage();
    expect(await screen.findByRole('dialog', { name: title('tour.example') })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: EN['tour.skip'] }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title('tour.example') })).toBeNull());
    cleanup();
    await openPage();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('dialog', { name: title('tour.example') })).toBeNull();
    // ...and the header's link plays it again.
    await userEvent.click(screen.getByRole('button', { name: EN['nav.help'] }));
    expect(await screen.findByRole('dialog', { name: title('tour.example') })).toBeInTheDocument();
  }, 90_000);

  // The Crafting tips page hides the planner as the library does: "How it works" pressed there waits until the player
  // is back on the planner, rather than lighting the hidden planner's parts (empty boxes over the tips) and counting
  // as seen.
  it('waits over the Crafting tips page, and plays once back on the planner', async () => {
    markTourSeen('intro');
    window.history.replaceState(null, '', '/#tips');
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    // The planner is drawn, hidden under the tips page (its title an h2 while hidden: one h1 per page, for search).
    await screen.findByRole('heading', { level: 2, name: EN['head.title'], hidden: true }, { timeout: 20_000 });
    await userEvent.click(screen.getByRole('button', { name: EN['nav.help'] }));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('dialog', { name: title('tour.example') })).toBeNull();
    await userEvent.click(screen.getAllByRole('link', { name: EN['nav.plan'] })[0]!);
    expect(await screen.findByRole('dialog', { name: title('tour.example') })).toBeInTheDocument();
  }, 60_000);

  it('does not start over a shared plan', async () => {
    window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(craft)}`);
    await openPage();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('dialog', { name: title('tour.example') })).toBeNull();
    expect(screen.getByRole('button', { name: EN['nav.help'] })).toBeInTheDocument();
  }, 60_000);
});

describe('where the note goes', () => {
  const view = { w: 1280, h: 860 };
  it('below a short part, above one near the bottom, beside one taller than the window', async () => {
    const { placeNote } = await import('./Walkthrough.tsx');
    expect(placeNote({ top: 100, left: 40, width: 300, height: 200 }, view)).toEqual({ top: 312, left: 40 });
    expect(placeNote({ top: 600, left: 40, width: 300, height: 200 }, view)).toEqual({ bottom: 272, left: 40 });
    expect(placeNote({ top: 90, left: 390, width: 500, height: 680 }, view)).toEqual({ top: 90, left: 902 });
    expect(placeNote({ top: 10, left: 0, width: 1280, height: 840 }, view)).toEqual({ bottom: 16, right: 16 });
  });
});
