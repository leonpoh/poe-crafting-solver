// Every "tell us" link on the site reaches a page a player can open (2026-12-17).
//
// The repository has been private since 2026-11-19, so a new GitHub issue on it is "Page not found" for every player:
// the report is lost. The footer's Report a bug button went to the site's Discord (#bug-reports) on 2026-12-17, but the
// library's "Suggest a recipe", a translated page's "Report a mistake" and the Glossary's "tell us" still opened
// github.com/leonpoh/POE-solver/issues/new.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { shippedEngine } from '../test/simplePage.tsx';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { BUG_REPORT_URL, SITE_DISCORD_URL } from './community.ts';
import de from '../../data/i18n/de.json';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** A link only the repository's owner can open: a new issue (or any page under issues) on the private repository. */
const PRIVATE = /github\.com\/leonpoh\/POE-solver\/issues/i;
const DE = de as Record<string, string>;

describe('the links that ask a player to tell us something', () => {
  it('on a translated page with the library open: Report a mistake and Suggest a recipe open the Discord', async () => {
    try { localStorage.clear(); } catch { /* none */ }
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    window.history.replaceState(null, '', '/simple.html#library');
    render(<I18nProvider initial="de" catalog={DE}><SimpleApp /></I18nProvider>);
    const suggest = await screen.findByRole('link', { name: DE['lib.suggest']! }, { timeout: 60_000 });
    // The footer's Report a bug button reads "Fehler melden" too, so the notice's own link is read from the notice (it
    // sits in the planner, kept mounted but hidden while the library is shown).
    const mistake = document.querySelector<HTMLElement>('.s-lang-note a')!;
    expect(mistake).toHaveTextContent(DE['lang.notice.report']!);
    expect(mistake).toHaveAttribute('href', BUG_REPORT_URL);
    expect(suggest).toHaveAttribute('href', SITE_DISCORD_URL);
    for (const a of [suggest, mistake]) expect(a).toHaveAttribute('target', '_blank');
    await waitFor(() => {
      const hrefs = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '');
      expect(hrefs.filter((h) => PRIVATE.test(h))).toEqual([]);
    });
  }, 300_000);

  it("the Glossary's \"tell us\" opens the Discord's #bug-reports", () => {
    const html = readFileSync('public/glossary/index.html', 'utf8');
    expect(html).not.toMatch(PRIVATE);
    expect(html).toContain(`<a href="${BUG_REPORT_URL}"`);
  });
});
