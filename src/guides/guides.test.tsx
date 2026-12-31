// Writes and guards the crafting guide pages (public/guides/). `WRITE_GUIDES=1 npx vitest run src/guides` writes them;
// a plain run fails while a committed page differs from what src/guides/ draws, so a data or wording change can't
// leave a stale page behind.
import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { GUIDES } from './index.ts';
import { guidePage, listPage, SITE, UPDATED } from './page.ts';
import { mod } from './kit.tsx';

const pages: readonly (readonly [string, string])[] = [
  ['public/guides/index.html', listPage(GUIDES)],
  ...GUIDES.map((g) => [`public/guides/${g.slug}/index.html`, guidePage(g, GUIDES)] as const),
];

if (process.env.WRITE_GUIDES === '1') {
  for (const [file, html] of pages) {
    mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    writeFileSync(file, html);
  }
}

const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const llms = readFileSync('public/llms.txt', 'utf8');

describe('the crafting guide pages', () => {
  it.each(pages.map(([f]) => f))('%s is what src/guides/ draws (WRITE_GUIDES=1 rewrites it)', (file) => {
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(pages.find(([f]) => f === file)![1]);
  });

  it.each(['/guides/', ...GUIDES.map((g) => `/guides/${g.slug}/`)])('%s is canonical, in the sitemap with this lastmod, and in llms.txt', (path) => {
    const html = pages.find(([f]) => f === `public${path}index.html`)![1];
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}" />`);
    expect(sitemap).toContain(`<loc>${SITE}${path}</loc>\n    <lastmod>${UPDATED}</lastmod>`);
    expect(llms).toContain(`${SITE}${path}`);
  });

  it('gives every page its own title and description, and one h1', () => {
    const titles = pages.map(([, h]) => /<title>([^<]+)<\/title>/.exec(h)![1]);
    const descs = pages.map(([, h]) => /<meta name="description" content="([^"]+)"/.exec(h)![1]!);
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descs).size).toBe(pages.length);
    for (const d of descs) expect(d.length).toBeLessThanOrEqual(300);
    for (const [, h] of pages) expect(h.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it('links each guide from the list page and from the one before it', () => {
    const list = pages[0]![1];
    GUIDES.forEach((g, i) => {
      expect(list).toContain(`href="/guides/${g.slug}/"`);
      const prev = GUIDES[(i - 1 + GUIDES.length) % GUIDES.length]!;
      expect(guidePage(prev, GUIDES)).toContain(`<nav class="next" aria-label="Next guide"><a href="/guides/${g.slug}/">`);
    });
  });

  it('loads game art only from the host the CSP allows, and no script but its own', () => {
    for (const [, h] of pages) {
      for (const m of h.matchAll(/<img [^>]*src="([^"]+)"/g)) expect(m[1]).toMatch(/^(\/|https:\/\/repoe-fork\.github\.io\/)/);
      for (const m of h.matchAll(/<script([^>]*)>/g)) expect(m[1]).toMatch(/application\/ld\+json|src="\/guides\/guides\.js/);
    }
  });

  it('reads mod lines from the game data, and refuses one it does not have', () => {
    expect(mod('Amulets/ColdResistance', 4).lines).toEqual(['+(26–30)% to Cold Resistance']);
    expect(mod('Amulets/ColdResistance', 4, [28]).lines).toEqual(['+28% to Cold Resistance']);
    expect(() => mod('Amulets/ColdResistance', 4, [31])).toThrow();
    expect(() => mod('Amulets/NoSuchMod', 1)).toThrow();
  });
});
