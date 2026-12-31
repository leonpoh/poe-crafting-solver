// Writes and guards the "What changed for crafting" pages (public/crafting-changes/). `WRITE_CHANGES=1 npx vitest run
// src/craftingChanges` writes them; a plain run fails while a committed page differs from what src/craftingChanges/
// draws, so a game data refresh can't leave stale numbers on the page.
import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { KINDS, changesFor, countOf } from './diff.ts';
import { hubPage, patch10Page, tableRows, SITE, UPDATED } from './page.ts';

const pages: readonly (readonly [string, string])[] = [
  ['public/crafting-changes/index.html', hubPage()],
  ['public/crafting-changes/1-0/index.html', patch10Page()],
];

if (process.env.WRITE_CHANGES === '1') {
  for (const [file, html] of pages) {
    mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    writeFileSync(file, html);
  }
}

const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const llms = readFileSync('public/llms.txt', 'utf8');

describe('the crafting changes pages', () => {
  it.each(pages.map(([f]) => f))('%s is what src/craftingChanges/ draws (WRITE_CHANGES=1 rewrites it)', (file) => {
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(pages.find(([f]) => f === file)![1]);
  });

  it.each(['/crafting-changes/', '/crafting-changes/1-0/'])('%s is canonical, in the sitemap with this lastmod, and in llms.txt', (path) => {
    const html = pages.find(([f]) => f === `public${path}index.html`)![1];
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}" />`);
    expect(sitemap).toContain(`<loc>${SITE}${path}</loc>\n    <lastmod>${UPDATED}</lastmod>`);
    expect(llms).toContain(`${SITE}${path}`);
  });

  it('has one h1, its own title and description, and loads only its own script and art the CSP allows', () => {
    const titles = pages.map(([, h]) => /<title>([^<]+)<\/title>/.exec(h)![1]);
    expect(new Set(titles).size).toBe(pages.length);
    for (const [, h] of pages) {
      expect(h.match(/<h1[ >]/g)).toHaveLength(1);
      for (const m of h.matchAll(/<img [^>]*src="([^"]+)"/g)) expect(m[1]).toMatch(/^(\/|https:\/\/repoe-fork\.github\.io\/)/);
      for (const m of h.matchAll(/<script([^>]*)>/g)) expect(m[1]).toMatch(/application\/ld\+json|src="\/crafting-changes\/changes\.js/);
    }
  });

  it('opens every item tile on the list it names, and every list has a tile', () => {
    const html = pages[1]![1];
    for (const k of KINDS) {
      expect(html).toContain(`href="#item-${k.slug}"`);
      expect(html).toContain(`id="item-${k.slug}"`);
    }
    const hub = pages[0]![1];
    for (const m of hub.matchAll(/href="\/crafting-changes\/1-0\/#([a-z0-9-]+)"/g)) expect(html).toContain(`id="${m[1]}"`);
  });

  it('reads each item’s changes from both exports: a spell level that moved to a prefix shows what it was', () => {
    const wand = changesFor(KINDS.find((k) => k.slug === 'wand')!);
    expect(wand.lower).toContainEqual({ side: 'prefix', text: '+3 to Level of all Spell Skills', was: 'Suffix, +4 to Level of all Spell Skills' });
    const body = changesFor(KINDS.find((k) => k.slug === 'body')!);
    expect(body.higher).toContainEqual({ side: 'prefix', text: '+(225–250) to maximum Life', was: '+(200–214) to maximum Life' });
    // Every attribute split of body armour shares the line: it is listed once.
    expect(body.higher.filter((l) => l.text === '+(225–250) to maximum Life')).toHaveLength(1);
    for (const k of KINDS) expect(countOf(changesFor(k))).toBeGreaterThan(0);
  });

  it('computes the before / now table from the data', () => {
    const rows = new Map(tableRows().map((r) => [r.name, r]));
    expect(rows.get('Spell levels on staves')).toMatchObject({ before: 'Suffix, up to +6 (+7 for one type)', now: 'Prefix, up to +4 (+5 for one type)', dir: 'dn' });
    expect(rows.get('Life on body armour')).toMatchObject({ before: 'Up to +214', now: 'Up to +250', dir: 'up' });
    expect(rows.get('Spell damage on amulets')).toMatchObject({ before: 'Up to 30%', now: 'Up to 48%', dir: 'up' });
  });
});
