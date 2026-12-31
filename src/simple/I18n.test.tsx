// The language picker, the provider and the translated page's notice (I18N-3, I18N-7, I18N-10, I18N-11).
import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nProvider, LanguagePicker, TranslationNotice, useI18n } from './I18n.tsx';
import { EN, LANG_KEY, type Catalog } from '../lib/i18n.ts';
import { SAME, setCurrentText } from '../lib/gameText.ts';
import koJson from '../../data/i18n/ko.json';
import deJson from '../../data/i18n/de.json';

const ko: Catalog = koJson;
const de: Catalog = deJson;

const loaders = {
  ko: () => Promise.resolve({ default: ko }),
  de: () => Promise.resolve({ default: de }),
  // A catalog with a key missing: the page falls back to English for that one string.
  ru: () => Promise.resolve({ default: { 'lang.label': 'Язык' } }),
};

/** A stand-in page: one translated heading, and a count it keeps across a language change. */
function Page() {
  const { t } = useI18n();
  const [n, setN] = useState(0);
  return (
    <>
      <h1>{t('head.title')}</h1>
      <button onClick={() => setN(n + 1)}>clicks {n}</button>
      <LanguagePicker />
      <TranslationNotice reportUrl="https://example.test/report?lang=x" />
    </>
  );
}

beforeEach(() => { document.documentElement.lang = 'en'; });

describe('the language picker (I18N-3)', () => {
  it('is a select labelled "Language", its accessible name holding the visible label, every language named in itself', () => {
    render(<I18nProvider initial="en" loaders={loaders}><Page /></I18nProvider>);
    const picker = screen.getByRole('combobox', { name: 'Language' });
    expect(picker.tagName).toBe('SELECT');
    expect(screen.getByText('Language')).toBeVisible();
    expect([...picker.querySelectorAll('option')].map((o) => o.textContent))
      .toEqual(['English', '한국어', 'Русский', 'Português (Brasil)', 'Deutsch', '简体中文', 'Français', 'Español', '日本語']);
  });

  it('in Korean its label is Korean, and still names the control', () => {
    render(<I18nProvider initial="ko" catalog={ko}><Page /></I18nProvider>);
    expect(screen.getByRole('combobox', { name: ko['lang.label']! })).toBeInTheDocument();
  });
});

describe('changing language (I18N-7)', () => {
  it('changes the visible words and <html lang> without a reload, keeping the page\'s state and the focus', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initial="en" loaders={loaders}><Page /></I18nProvider>);
    expect(screen.getByRole('heading')).toHaveTextContent(EN['head.title']!);
    await user.click(screen.getByRole('button', { name: /clicks/ }));
    const picker = screen.getByRole('combobox', { name: 'Language' });
    await user.selectOptions(picker, 'ko');
    await waitFor(() => expect(screen.getByRole('heading')).toHaveTextContent(ko['head.title']!));
    expect(document.documentElement.lang).toBe('ko');
    expect(screen.getByRole('button', { name: /clicks/ })).toHaveTextContent('clicks 1');
    expect(screen.getByRole('combobox', { name: ko['lang.label']! })).toHaveFocus();
    await user.selectOptions(screen.getByRole('combobox'), 'de');
    await waitFor(() => expect(document.documentElement.lang).toBe('de'));
    expect(screen.getByRole('heading')).toHaveTextContent(de['head.title']!);
  });

  it('remembers the choice on this device', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initial="en" loaders={loaders}><Page /></I18nProvider>);
    await user.selectOptions(screen.getByRole('combobox'), 'de');
    await waitFor(() => expect(localStorage.getItem(LANG_KEY)).toBe('de'));
  });

  it('a key a catalog lacks is shown in English', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initial="en" loaders={loaders}><Page /></I18nProvider>);
    await user.selectOptions(screen.getByRole('combobox'), 'ru');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Язык' })).toBeInTheDocument());
    expect(screen.getByRole('heading')).toHaveTextContent(EN['head.title']!);
    expect(document.documentElement.lang).toBe('ru');
  });

  it('a catalog that fails to load leaves the page in English, and says so', async () => {
    const user = userEvent.setup();
    const broken = { ...loaders, ko: () => Promise.reject(new Error('Failed to fetch dynamically imported module')) };
    render(<I18nProvider initial="en" loaders={broken}><Page /></I18nProvider>);
    await user.selectOptions(screen.getByRole('combobox'), 'ko');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(EN['lang.failed']!));
    expect(screen.getByRole('heading')).toHaveTextContent(EN['head.title']!);
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('the translated page\'s notice (I18N-10, I18N-11)', () => {
  it('is absent in English', () => {
    render(<I18nProvider initial="en"><Page /></I18nProvider>);
    expect(screen.queryByRole('note')).toBeNull();
  });

  for (const [code, cat] of [['ko', ko], ['de', de]] as const) {
    it(`in ${code}: says it is machine-translated, links to the report flow, and that pasted items must be English`, () => {
      render(<I18nProvider initial={code} catalog={cat}><Page /></I18nProvider>);
      const note = screen.getByRole('note');
      expect(note).toHaveTextContent(cat['lang.notice.ai']!);
      expect(note).toHaveTextContent(cat['lang.notice.paste']!);
      const link = screen.getByRole('link', { name: cat['lang.notice.report']! });
      expect(link).toHaveAttribute('href', 'https://example.test/report?lang=x');
    });
  }
});

// The catalog lands first and the game's words after it: a sentence with a modifier inside is said again then (2026-12-29).
describe('a sentence with a modifier inside', () => {
  const Box = () => { const { t, game } = useI18n(); return <input aria-label={t('fb.priceOf', { mod: 'Life' })} title={game('Life')} />; };
  it('says the modifier once the game\'s words are loaded, and in English again without them', () => {
    try {
      render(<I18nProvider initial="de" catalog={{ 'fb.priceOf': 'Preis mit {mod}' }}><Box /></I18nProvider>);
      expect(screen.getByLabelText('Preis mit Life')).toBeTruthy();
      act(() => setCurrentText({ ...SAME, say: (s) => s.replace('Life', 'Leben') }));
      expect(screen.getByLabelText('Preis mit Leben').title).toBe('Leben');
      act(() => setCurrentText(SAME));
      expect(screen.getByLabelText('Preis mit Life')).toBeTruthy();
    } finally { setCurrentText(SAME); }
  });
});
