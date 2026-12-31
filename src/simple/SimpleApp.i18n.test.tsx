// The whole simple page in every language (I18N-8, I18N-9): no English chrome left in a translated page, and the
// words that must stay English (mod text, the base's name) the same in every language.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN, LANGS, type Catalog, type Lang } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import ko from '../../data/i18n/ko.json';
import ru from '../../data/i18n/ru.json';
import ptBR from '../../data/i18n/pt-BR.json';
import de from '../../data/i18n/de.json';
import zhCN from '../../data/i18n/zh-CN.json';
import fr from '../../data/i18n/fr.json';
import es from '../../data/i18n/es.json';
import ja from '../../data/i18n/ja.json';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

const CATALOGS: Record<Lang, Catalog> = { en: EN, ko, ru, 'pt-BR': ptBR, de, 'zh-CN': zhCN, fr, es, ja };

/**
 * English strings a translated page may still show: the same words in that language, or English text that is
 * also game data. Kept short on purpose; a string lands here only with its reason.
 */
const ALLOWED = new Set<string>([
  // The library's "Kind of mod" chip; the same words are in game mod lines ("+# to maximum Energy Shield"), which stay English.
  'Energy Shield',
]);

interface Seen { body: string; mod: string; base: string }

/** Render the page in `lang`, add one wanted mod from the search, and read what it shows. */
async function visit(lang: Lang): Promise<Seen> {
  localStorage.clear();
  const cat = CATALOGS[lang];
  const view = render(<I18nProvider initial={lang} catalog={cat}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: cat['head.title'] }, { timeout: 20_000 });
  const user = userEvent.setup();
  const search = view.container.querySelector<HTMLInputElement>('input.s-search')!;
  await user.type(search, 'movement speed');
  await user.click(view.container.querySelector<HTMLButtonElement>('.s-pick button')!);
  await waitFor(() => expect(view.container.querySelector('table.s-targets')).not.toBeNull());
  const seen: Seen = {
    body: document.body.textContent ?? '',
    mod: view.container.querySelector('table.s-targets td')!.childNodes[1]?.textContent ?? '',
    base: view.container.querySelector('.s-targetgrid .ic-base')?.textContent ?? '',
  };
  cleanup();
  return seen;
}

describe('the simple page in every language', () => {
  let english: Seen;
  beforeAll(async () => { english = await visit('en'); }, 60_000);

  it('English shows the wanted mod and its base', () => {
    expect(english.mod).toMatch(/Movement Speed/);
    expect(english.base).not.toBe('');
  });

  for (const { code } of LANGS.filter((l) => l.code !== 'en')) {
    it(`${code}: no English chrome string is left (I18N-8), and game words stay English (I18N-9)`, async () => {
      const seen = await visit(code);
      const cat = CATALOGS[code];
      // English sentences and labels of two words or more, translated differently in this language.
      const leftover = Object.entries(EN).filter(([k, v]) => !v.includes('{') && /\s/.test(v.trim()) && cat[k] !== v
        && !ALLOWED.has(v) && seen.body.includes(v)).map(([k]) => k);
      expect(leftover).toEqual([]);
      expect(seen.mod).toBe(english.mod);
      expect(seen.base).toBe(english.base);
    }, 60_000);
  }
});
