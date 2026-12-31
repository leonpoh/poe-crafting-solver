// Writes and guards the modifier chance pages (public/mods/). `WRITE_MODS=1 npx vitest run src/modChances` writes them;
// a plain run fails while a committed page differs from what src/modChances/ draws, so a game data or weight change
// can't leave a stale page behind (re-run with WRITE_MODS=1 after a data refresh).
import { PROFIT_CRAFTS_URL } from '../simple/community.ts';
import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { desecrationOfferChance } from '../../packages/engine/src/bone.ts';
import { transmuteProbability } from '../../packages/engine/src/probability.ts';
import { whiteItem } from '../../packages/engine/src/item.ts';
import { chanceAt, data, kindPages, kinds, LEVELS } from './data.ts';
import { kindPage, listPage, SITE, UPDATED } from './page.ts';
import { decodeCraft } from '../simple/share.ts';

const PAGES = kindPages();
const KINDS = kinds(PAGES);
const pages: readonly (readonly [string, string])[] = [
  ['public/mods/index.html', listPage(PAGES, KINDS)],
  ...PAGES.map((p) => [`public/mods/${p.slug}/index.html`, kindPage(p, PAGES, KINDS)] as const),
];

if (process.env.WRITE_MODS === '1') {
  for (const [file, html] of pages) {
    mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    writeFileSync(file, html);
  }
}

const sitemap = readFileSync('public/sitemap.xml', 'utf8');

describe('the modifier chance pages', () => {
  it.each(pages.map(([f]) => f))('%s is what src/modChances/ draws (WRITE_MODS=1 rewrites it)', (file) => {
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(pages.find(([f]) => f === file)![1]);
  });

  it('has a page for every base family but tablets, and each family on exactly one page', () => {
    const covered = PAGES.flatMap((p) => p.datasets.map((d) => d.pool));
    const want = [...data().bases.values()].filter((b) => b.category !== 'Tablets').map((b) => b.id);
    // Amulet and ring rows that differ only in how many prefixes and suffixes they hold share one set of numbers.
    for (const id of want) {
      const b = data().bases.get(id)!;
      const page = PAGES.find((p) => p.bases.some((c) => b.bases?.includes(c.name)) || covered.includes(id));
      expect(page, id).toBeDefined();
    }
    expect(new Set(covered).size).toBe(covered.length);
  });

  it.each(['/mods/', ...PAGES.map((p) => `/mods/${p.slug}/`)])('%s is canonical and in the sitemap with this lastmod', (path) => {
    const html = pages.find(([f]) => f === `public${path}index.html`)![1];
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}" />`);
    expect(sitemap).toContain(`<loc>${SITE}${path}</loc>\n    <lastmod>${UPDATED}</lastmod>`);
  });

  it('gives every page its own title and description, and one h1', () => {
    const titles = pages.map(([, h]) => /<title>([^<]+)<\/title>/.exec(h)![1]);
    const descs = pages.map(([, h]) => /<meta name="description" content="([^"]+)"/.exec(h)![1]!);
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descs).size).toBe(pages.length);
    for (const d of descs) expect(d.length).toBeLessThanOrEqual(300);
    for (const [, h] of pages) expect(h.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("draws the site's own menu on every page, Mod weights marked, each link leading home", () => {
    for (const [f, h] of pages) {
      const top = h.slice(h.indexOf('<nav class="nav-links"')).split('</nav>')[0]!;
      const links = [...top.matchAll(/<a [^>]*href="([^"]+)"([^>]*)>.*?<span>([^<]+)<\/span>/g)].map((m) => [m[3], m[1]]);
      expect(links.slice(0, 4), f).toEqual([['Plan a craft', '/'], ['Craft library', '/#library'], ['Mod weights', '/mods/'], ['Profit crafts ↗', PROFIT_CRAFTS_URL]]);
      expect(links.every(([, to]) => to!.startsWith('/') || to === PROFIT_CRAFTS_URL), f).toBe(true);
      expect(h.match(/aria-current="page"[^>]*><svg/g), f).toHaveLength(2);
      expect(h, f).toContain('<nav class="nav-tabbar"');
    }
  });

  it('opens an item as a table, a mod\'s weight beside its chance, and a tier row says only the roll', () => {
    const html = pages.find(([f]) => f === 'public/mods/amulets/index.html')![1];
    expect(html).toContain('<body class="mods compact">');
    expect(html).toContain('data-view="compact" aria-pressed="true">Table');
    expect(html).toContain('<i>T1 level</i><i>Weight</i><i>Chance</i>');
    const rolls = [...html.matchAll(/<td>T\d+<\/td><td>([^<]*)<\/td>/g)].map((m) => m[1]!);
    expect(rolls.length).toBeGreaterThan(100);
    expect(rolls.filter((r) => !/^[+-]?[\d.]+(–[\d.]+)?%?( \/ [+-]?[\d.]+(–[\d.]+)?%?)*$/.test(r))).toEqual([]);
  });

  it('lists every item kind once, under a heading', () => {
    const html = pages[0]![1];
    expect([...html.matchAll(/<h2 class="group">([^<]+)</g)].map((m) => m[1])).toEqual(['Jewellery', 'Armour', 'Shields and off-hand', 'Weapons', 'Jewels']);
    expect([...html.matchAll(/<a class="kcard" href="\/mods\/([^/]+)\/"/g)].map((m) => m[1]).sort()).toEqual(KINDS.map((k) => k.slug).sort());
  });

  it('loads pictures only from hosts the CSP allows, and no script but its own', () => {
    for (const [, h] of pages) {
      for (const m of h.matchAll(/<img [^>]*src="([^"]+)"/g)) expect(m[1]).toMatch(/^(\/|https:\/\/repoe-fork\.github\.io\/)/);
      for (const m of h.matchAll(/<script([^>]*)>/g)) expect(m[1]).toMatch(/application\/ld\+json|src="\/mods\/mods\.js/);
    }
  });

  // The page's script re-works every normal chance at the item level a player picks, from the tier weights the page
  // prints. That sum must be the engine's own draw at every item level, or the page would disagree with the planner.
  it('re-works each chance at any item level exactly as the engine draws it', () => {
    const d = data();
    let checked = 0;
    for (const p of PAGES) {
      for (const ds of p.datasets) {
        const base = d.bases.get(ds.pool)!;
        const tiers = ds.mods.map((m) => ({ tiers: m.tiers }));
        const levels = p.slug === 'amulets' || p.slug === 'body-armour-evasion' ? Array.from({ length: 100 }, (_, i) => i + 1) : [1, 30, 50, ...LEVELS, 90];
        for (const level of levels) {
          ds.mods.forEach((m, i) => {
            expect(chanceAt(tiers, i, level)).toBeCloseTo(transmuteProbability(d, base, m.id, { level }), 12);
            expect(chanceAt(tiers, i, level, true)).toBeCloseTo(transmuteProbability(d, base, m.id, { level, minTierIndex: m.tiers.length - 1 }), 12);
            checked += 1;
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(20000);
  });

  // A bone draws from the ordinary modifiers as well as the desecrated ones, so an ordinary tier that opens at a higher
  // item level makes every desecrated modifier a little less likely. The page reads the last listed level at or under
  // the one picked, so the list must hold every level where the chance moves.
  it('lists the chance to be offered at every item level where it moves, as the engine draws it', () => {
    const d = data();
    const wrong: string[] = [];
    let checked = 0;
    for (const p of PAGES) {
      for (const ds of p.datasets) {
        const base = d.bases.get(ds.pool)!;
        const levels = p.slug === 'amulets' || p.slug === 'body-armour-evasion' ? Array.from({ length: 100 }, (_, i) => i + 1) : [1, 30, 50, ...LEVELS, 90];
        for (const r of ds.des) {
          for (const level of levels) {
            const shown = r.steps.filter(([l]) => l <= level).at(-1)?.[1] ?? 0;
            const real = desecrationOfferChance(d, whiteItem(base, level), r.id, {});
            if (Math.abs(shown - real) > 1e-9) wrong.push(`${r.id} at ${level}: page ${shown}, engine ${real}`);
            checked += 1;
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(2000);
  });

  it('says "Each one: 1 in N" wherever every desecrated modifier listed reads the same chance', () => {
    for (const p of PAGES) {
      const html = pages.find(([f]) => f === `public/mods/${p.slug}/index.html`)![1];
      for (const ds of p.datasets) {
        if (ds.des.length === 0) continue;
        const section = html.slice(html.indexOf(`id="desecrated-${ds.pool}"`)).split('</section>')[0]!;
        const said = new Set([...section.matchAll(/<small class="dc">([^<]+)</g)].map((m) => m[1]));
        if (said.size > 1) expect(section, ds.pool).toContain('<p class="big1" hidden>');
        else expect(section, ds.pool).toContain('<p class="big1">');
      }
    }
  });

  it("each modifier's plan link opens the planner on that base aiming for that modifier's best tier", () => {
    const d = data();
    for (const p of PAGES.slice(0, 6)) {
      for (const ds of p.datasets) {
        for (const m of ds.mods) {
          const c = decodeCraft(new URL(m.plan, SITE).searchParams.get('c')!, d);
          expect(c?.dropped).toBe(0);
          expect(c?.craft.baseId).toBe(ds.pool);
          expect(c?.craft.targets).toEqual([{ modId: m.id, tierDisplay: 1 }]);
        }
      }
    }
  });

  it('marks an assumed weight as an estimate', () => {
    const amulets = PAGES.find((p) => p.slug === 'amulets')!.datasets[0]!;
    for (const m of amulets.mods) {
      const assumed = d().mods.get(m.id)!.tiers.some((t) => t.weightSource !== undefined && t.weightSource !== 'craftofexile');
      expect(m.estimate, m.id).toBe(assumed);
    }
    const jewel = PAGES.find((p) => p.slug === 'jewel-ruby')!;
    expect(jewel.datasets[0]!.assumed).toBe(true);
    expect(pages.find(([f]) => f === 'public/mods/jewel-ruby/index.html')![1]).toContain('every chance is an estimate');
  });
});

function d(): ReturnType<typeof data> { return data(); }
