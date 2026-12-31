// Writes and guards the Best items pages (public/best-items/). `WRITE_BEST=1 npx vitest run src/best` writes them; a
// plain run fails while a committed page differs from what src/best/ draws, so a cost filled into the recipes or a
// data change can't leave a stale page behind.
import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PAGES, UPDATED, gradeHref } from './page.ts';
import { ITEMS, KINDS } from './data.ts';
import { SITE } from '../guides/page.ts';
import { recipeProblems } from '../simple/recipes.ts';
import { decodeCraft } from '../simple/share.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';

if (process.env.WRITE_BEST === '1') {
  for (const [file, html] of PAGES) {
    mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    writeFileSync(file, html);
  }
}

const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const llms = readFileSync('public/llms.txt', 'utf8');
const paths = ['/best-items/', ...KINDS.map((k) => `/best-items/${k[0]!.kind}/`)];

describe('the Best items pages', () => {
  it.each(PAGES.map(([f]) => f))('%s is what src/best/ draws (WRITE_BEST=1 rewrites it)', (file) => {
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(PAGES.find(([f]) => f === file)![1]);
  });

  it.each(paths)('%s is canonical, in the sitemap with this lastmod, and in llms.txt', (path) => {
    const html = PAGES.find(([f]) => f === `public${path}index.html`)![1];
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}" />`);
    expect(sitemap).toContain(`<loc>${SITE}${path}</loc>\n    <lastmod>${UPDATED}</lastmod>`);
    expect(llms).toContain(`${SITE}${path}`);
  });

  it('gives every page its own title and description, and one h1', () => {
    const titles = PAGES.map(([, h]) => /<title>([^<]+)<\/title>/.exec(h)![1]);
    const descs = PAGES.map(([, h]) => /<meta name="description" content="([^"]+)"/.exec(h)![1]!);
    expect(new Set(titles).size).toBe(PAGES.length);
    expect(new Set(descs).size).toBe(PAGES.length);
    for (const d of descs) expect(d.length).toBeLessThanOrEqual(300);
    for (const [, h] of PAGES) expect(h.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it('loads game art only from the host the CSP allows, and no script but its own', () => {
    for (const [, h] of PAGES) {
      for (const m of h.matchAll(/<img [^>]*src="([^"]+)"/g)) expect(m[1]).toMatch(/^(\/|https:\/\/repoe-fork\.github\.io\/)/);
      for (const m of h.matchAll(/<script([^>]*)>/g)) expect(m[1]).toMatch(/application\/ld\+json|src="\/best-items\/best\.js/);
    }
  });

  it('every item is a craft the game data allows, with six modifiers, three on each side', () => {
    const data = loadShippedPatch('data/patches/0.5.0');
    for (const b of ITEMS) {
      expect(recipeProblems(data, b.recipe)).toEqual([]);
      expect(b.recipe.mods).toHaveLength(6);
      expect(b.recipe.mods.filter((id) => data.mods.get(id)!.type === 'prefix')).toHaveLength(3);
      // The cheaper versions: their own recipes, the modifiers worn most of the six (data.ts checks they are a subset).
      expect(b.grades.map((g) => g.recipe.mods.length)).toEqual([6, 5, 3]);
      for (const g of b.grades) expect(recipeProblems(data, g.recipe)).toEqual([]);
      const share = (id: string): number => b.shares.find((s) => s.modId === id)!.share;
      for (const g of b.grades.slice(1)) {
        const left = b.recipe.mods.filter((id) => !g.recipe.mods.includes(id));
        expect(Math.max(...left.map(share))).toBeLessThanOrEqual(Math.min(...g.recipe.mods.map(share)));
      }
    }
  });

  it('a grade opens its saved plan when it has one, else the craft for the browser to work out', () => {
    for (const b of ITEMS) {
      for (const g of b.grades) {
        const href = gradeHref(g);
        if (g.recipe.grades[g.id]?.share) expect(href).toMatch(/^\/\?c=[A-Za-z0-9_-]+&p=[A-Za-z0-9_-]{22}&today=1&from=library$/);
        else expect(href).toMatch(/^\/\?c=[A-Za-z0-9_-]+$/);
      }
    }
  });

  it('opens a version not worked out yet as the form starts it: each new base paid for, the other slots free', () => {
    // An empty base price counts every new base as free, and "Must stay empty" throws away items the plan could keep.
    // Checked on every version, its saved plan set aside, so the rule holds once all of them are worked out too.
    const data = loadShippedPatch('data/patches/0.5.0');
    for (const b of ITEMS) {
      for (const g of b.grades) {
        const href = gradeHref({ ...g, recipe: { ...g.recipe, grades: {} } });
        const { craft, dropped } = decodeCraft(href.replace('/?c=', ''), data)!;
        expect(dropped).toBe(0);
        expect({ baseDiv: craft.baseDiv, spare: craft.spare }, `${g.recipe.id} ${g.name}`).toEqual({ baseDiv: '1', spare: true });
      }
    }
  });

  it('reads the steps of every version that has a saved plan (else run scripts/best-plans.mts), and keeps no others', () => {
    const plans = JSON.parse(readFileSync('data/best/plans.json', 'utf8')) as Record<string, unknown>;
    const shares = ITEMS.flatMap((b) => b.grades.map((g) => g.recipe.grades[g.id]?.share)).filter((x): x is string => !!x);
    for (const id of shares) expect(plans[id], `plan ${id}: run npx jiti scripts/best-plans.mts`).toBeDefined();
    expect(Object.keys(plans).filter((id) => !shares.includes(id))).toEqual([]);
    for (const b of ITEMS) for (const g of b.grades) expect(!!g.plan).toBe(!!g.recipe.grades[g.id]?.share);
  });

  it('reads its steps in the words the plan itself uses today (2026-12-30: run scripts/best-plans.mts --redo when they change)', () => {
    // The lists were read before the omens were named, and said "Sinistral omen", "at item level 46" of a mod, and
    // "Greater Regal Orb, and you are done" of an item two wanted mods short; the step cards are not numbered as the lists are.
    const wrong = /with (Sinistral|Dextral) omen|lands (under|at) item level|numbered as on|otherwise you are done/;
    for (const [file, html] of PAGES) expect(wrong.exec(html)?.[0], file).toBeUndefined();
  });

  it('never shows a cost for a grade that has none, and links every kind from the list', () => {
    const list = PAGES[0]![1];
    for (const k of KINDS) expect(list).toContain(`href="/best-items/${k[0]!.kind}/"`);
    const unsolved = ITEMS.filter((b) => !b.grades[0]!.cost).length;
    expect((list.match(/Cost not worked out yet/g) ?? []).length).toBe(KINDS.filter((k) => !k[0]!.grades[0]!.cost).length);
    expect(unsolved).toBeGreaterThanOrEqual(0);
  });
});
