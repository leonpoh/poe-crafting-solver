import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LANGS } from './i18n.ts';

/** The modifier chance pages in list order (public/mods/, written by src/modChances/mods.test.ts). */
const MOD_PAGES = [...readFileSync('public/mods/index.html', 'utf8').matchAll(/"url":"https:\/\/poecraftingsolver\.com\/mods\/([a-z-]+)\/"/g)].map((m) => m[1]!);

// The link-preview tags in index.html and the file in public/ describe each other, and nothing else
// checks that they agree. Nothing here runs in the app, so the whole suite could stay green while the
// image every Discord, Slack and X post shows was the wrong size, or was one no reader would refetch.
//
// This exists because both failures happened on the same afternoon: og.jpg was replaced under its own
// URL (so every reader kept serving its cached copy of the old one), and the replacement was captured
// at 2x while the tags went on declaring 1200x630.

// Both pages carry the tags: simple.html is the home page (served at /), index.html the full planner (/planner).
const SITE = 'poecraftingsolver.com';
const PAGES = ['simple.html', 'index.html'] as const;

/** Read a meta tag's content by its `property=` or `name=`. */
function metaOf(html: string, page: string, key: string): string {
  const m = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html);
  expect(m, `${page} has no <meta ${key}>`).not.toBeNull();
  return m![1]!;
}

/**
 * A JPEG's real pixel size, from its first Start-Of-Frame marker.
 *
 * Parsed rather than pulled from a library because the point is to read the FILE, not to trust
 * whatever wrote it. Segments are `FF <marker> <2-byte length> ...`; SOF0/1/2/3 carry height then
 * width as big-endian 16-bit at offsets 5 and 7. Standalone markers (SOI/EOI/RSTn) have no length.
 */
function jpegSize(path: string): { width: number; height: number } {
  const d = readFileSync(path);
  let i = 2; // skip SOI
  while (i < d.length - 8) {
    if (d[i] !== 0xff) { i++; continue; }
    const marker = d[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: d.readUInt16BE(i + 5), width: d.readUInt16BE(i + 7) };
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    i += 2 + d.readUInt16BE(i + 2);
  }
  throw new Error(`no SOF marker in ${path}`);
}

describe.each(PAGES)('link-preview metadata in %s', (page) => {
  const html = readFileSync(page, 'utf8');
  const meta = (key: string): string => metaOf(html, page, key);
  const og = jpegSize('public/og.jpg');

  it('declares the dimensions the image actually has', () => {
    expect(Number(meta('og:image:width'))).toBe(og.width);
    expect(Number(meta('og:image:height'))).toBe(og.height);
  });

  // The spec ratio is 1200:630 — 1.9048, not the 1.91 it is usually rounded to, which is close enough
  // to trip a tolerance if you assert the rounded number. Drift far from it and Discord letterboxes
  // the card or drops to a small square thumbnail, which is the opposite of `summary_large_image`.
  it('keeps the aspect every reader lays the card out at', () => {
    expect(og.width / og.height).toBeCloseTo(1200 / 630, 3);
  });

  // Facebook's floor, and the reason the file is captured at 2x: Discord renders near 500 CSS px,
  // which is 1000 device px on a modern screen.
  it('is big enough for a high-resolution screen', () => {
    expect(og.width).toBeGreaterThanOrEqual(1200);
  });

  // THE one that matters when the image changes. Discord, Slack, X and Facebook cache a preview
  // against the image URL and hold it a long time, so re-rendering the file under the same URL leaves
  // everyone who has already seen the old card still seeing it — including in messages already posted.
  // The query string is the only cache key any of them expose.
  it('versions the image URL so a re-render is actually refetched', () => {
    expect(meta('og:image')).toMatch(/\/og\.jpg\?v=\d+$/);
    expect(meta('twitter:image')).toBe(meta('og:image'));
  });

  it('points every absolute URL at one host', () => {
    const host = (u: string): string => new URL(u).host;
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)![1]!;
    for (const [what, url] of [
      ['og:url', meta('og:url')], ['twitter:url', meta('twitter:url')],
      ['og:image', meta('og:image')], ['canonical', canonical],
    ] as const) {
      expect(host(url), `${what} disagrees with og:url's host`).toBe(host(meta('og:url')));
    }
    // ...and that host is this site. These tags once pointed at poe2htc.com, the engine's own site, which
    // told search engines this page was a copy of that one.
    expect(host(meta('og:url'))).toBe(SITE);
  });

  it('has a title and a description a search result can show', () => {
    expect(/<title>([^<]+)<\/title>/.exec(html)?.[1]).toMatch(/Path of Exile 2|PoE Crafting Solver/);
    expect(meta('description').length).toBeGreaterThan(50);
    expect(meta('description').length).toBeLessThanOrEqual(160)  // past ~160 characters Google cuts it off;
  });

  // `summary_large_image` is what asks X (and Discord, which reads the Twitter tags as a fallback) for
  // the wide card rather than a thumbnail beside the text.
  it('asks for the large card', () => {
    expect(meta('twitter:card')).toBe('summary_large_image');
  });
});

describe('search engine files', () => {
  it('the home page names itself canonical and carries structured data that parses', () => {
    const html = readFileSync('simple.html', 'utf8');
    expect(/<link rel="canonical" href="([^"]*)"/.exec(html)?.[1]).toBe(`https://${SITE}/`);
    const ld = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html);
    expect(ld).not.toBeNull();
    const data = JSON.parse(ld![1]!) as { '@type': string; url: string };
    expect(data['@type']).toBe('WebApplication');
    expect(data.url).toBe(`https://${SITE}/`);
  });

  // Google takes a result's site name from a WebSite block on the home page; without one it showed the bare domain.
  it('the home page names the site for search results', () => {
    const html = readFileSync('simple.html', 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)]
      .map((m) => JSON.parse(m[1]!) as { '@type': string; name: string; url: string; alternateName: string[] });
    const site = blocks.find((b) => b['@type'] === 'WebSite');
    expect(site?.name).toBe('PoE Crafting Solver');
    expect(site?.url).toBe(`https://${SITE}/`);
    expect(site?.alternateName).toContain('poecraftingsolver');
  });

  it('robots.txt and the sitemap point at this site', () => {
    const robots = readFileSync('public/robots.txt', 'utf8');
    expect(robots).toContain(`Sitemap: https://${SITE}/sitemap.xml`);
    const locs = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([`https://${SITE}/`, ...['de', 'ko', 'pt-BR', 'ru', 'zh-CN', 'fr', 'es', 'ja'].map((l) => `https://${SITE}/?lang=${l}`), `https://${SITE}/guide/`,
      `https://${SITE}/simulator/`, `https://${SITE}/guides/`, ...['crafting-basics', 'essences', 'desecration', 'omens', 'fracturing', 'hinekoras-lock', 'solver-vs-simulator'].map((g) => `https://${SITE}/guides/${g}/`),
      `https://${SITE}/mods/`, ...MOD_PAGES.map((m) => `https://${SITE}/mods/${m}/`),
      `https://${SITE}/glossary/`, `https://${SITE}/privacy/`, `https://${SITE}/crafting-changes/`, `https://${SITE}/crafting-changes/1-0/`,
      `https://${SITE}/best-items/`, ...['bow', 'crossbow', 'two-hand-sword', 'sceptre', 'helmet', 'gloves', 'boots', 'amulet', 'ring'].map((k) => `https://${SITE}/best-items/${k}/`)]);
  });

  it('the crafting simulator page has its own title, description, canonical and crawlable heading', () => {
    const html = readFileSync('simulator/index.html', 'utf8');
    expect(html).toMatch(/<title>PoE2 Crafting Simulator[^<]*<\/title>/);
    expect(html).toContain(`<link rel="canonical" href="https://${SITE}/simulator/" />`);
    expect(html).toMatch(/<meta name="description" content="[^"]{80,170}" \/>/);
    expect(html).toContain('<h1>PoE2 crafting simulator</h1>');
    expect(html).toContain('<a href="/simulator/" aria-current="page">Simulator</a>');
  });

  it('llms.txt names the site and links only to pages that exist on it', () => {
    const llms = readFileSync('public/llms.txt', 'utf8');
    expect(llms.startsWith('# PoE Crafting Solver\n')).toBe(true);
    const locs = new Set([...readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]));
    const links = [...llms.matchAll(/\]\((https:[^)]*)\)/g)].map((m) => m[1]!.replace(/#tools$/, ''));
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(locs, link).toContain(link);
  });

  // llms.txt still offered "a price check browser extension (Chrome and Firefox)" on the Tools page after it was taken
  // off the site (2026-12-18): players type the trade price on a plan's "Sell it?" card now.
  it('llms.txt offers no price check extension', () => {
    expect(readFileSync('public/llms.txt', 'utf8')).not.toMatch(/extension/i);
  });

  // Both said "English, Deutsch, 한국어, Português, Русский and 中文" for weeks after French, Spanish and Japanese
  // shipped (2026-12-11): the text a crawler or an AI assistant reads named six languages of nine, and llms.txt linked
  // none of the three new ones.
  it('the crawler text and llms.txt name every language the page is in, and llms.txt links each one', () => {
    const fallback = /<!--prerender-->([\s\S]*?)<\/main>/.exec(readFileSync('simple.html', 'utf8'))?.[1] ?? '';
    const llms = readFileSync('public/llms.txt', 'utf8');
    for (const { code, name } of LANGS) {
      // "Português (Brasil)" and "简体中文" as the picker names them; the short form is enough in a sentence.
      const word = name.replace(/ \(.*\)$/, '').replace(/^简体/, '');
      expect(fallback, `simple.html's crawler text leaves out ${name}`).toContain(word);
      expect(llms, `llms.txt leaves out ${name}`).toContain(word);
      if (code !== 'en') expect(llms, `llms.txt does not link ?lang=${code}`).toContain(`(https://${SITE}/?lang=${code})`);
    }
  });
});
