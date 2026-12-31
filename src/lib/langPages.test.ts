import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LANGS, type Catalog } from './i18n.ts';
import { langPage, langUrl, PAGE_LANGS } from './langPages.ts';

// The language copies of the home page (src/lib/langPages.ts): what search reads for /?lang=<code>.
const html = readFileSync('simple.html', 'utf8');
const catalog = (code: string): Catalog => JSON.parse(readFileSync(`data/i18n/${code}.json`, 'utf8')) as Catalog;
const EN = catalog('en');

describe('the home page in each language', () => {
  it('lists every language, and itself, as an alternate address in simple.html', () => {
    for (const { code } of LANGS) expect(html).toContain(`<link rel="alternate" hreflang="${code}" href="${langUrl(code)}" />`);
    expect(html).toContain('<link rel="alternate" hreflang="x-default" href="https://poecraftingsolver.com/" />');
  });

  it('lists every language copy in the sitemap', () => {
    const sitemap = readFileSync('public/sitemap.xml', 'utf8');
    for (const code of PAGE_LANGS) expect(sitemap).toContain(`<loc>${langUrl(code)}</loc>`);
  });

  describe.each(PAGE_LANGS)('%s', (code) => {
    const cat = catalog(code);
    const page = langPage(html, code, cat, EN);
    const tag = (re: RegExp): string => re.exec(page)?.[1] ?? '';

    it('names its own address and language', () => {
      expect(page).toContain(`<html lang="${code}">`);
      expect(tag(/<link rel="canonical" href="([^"]*)"/)).toBe(langUrl(code));
      expect(tag(/<meta property="og:url" content="([^"]*)"/)).toBe(langUrl(code));
    });

    it('has its head and first text in that language, not English', () => {
      expect(tag(/<title>([^<]*)<\/title>/)).toContain(cat['head.title']!.replace(/&/g, '&amp;'));
      // (The structured data keeps its English description: it describes the app, and names every language.)
      expect(tag(/<meta name="description" content="([^"]*)"/)).not.toContain('Free Path of Exile 2 crafting solver');
      expect(tag(/<meta property="og:description" content="([^"]*)"/)).not.toContain('Pick a base and the modifiers you want');
      expect(page).not.toContain('Pick the item base and the modifiers you want');
      expect(page.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1]).toBe(cat['head.title']);
    });

    it('keeps the links to the other pages and the alternate addresses', () => {
      for (const href of ['/guide/', '/glossary/', '/crafting-changes/', '/privacy/']) expect(page).toContain(`<a href="${href}"`);
      expect(page.match(/hreflang=/g)).toHaveLength(LANGS.length + 1);
    });
  });

  it('fails the build when the page loses a part it rewrites', () => {
    expect(() => langPage(html.replace('<!--prerender-->', ''), 'de', catalog('de'), EN)).toThrow(/prerender/);
  });
});
