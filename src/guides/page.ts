// The HTML around a guide: head tags for search engines and link previews, the site's menu, the footer. Same palette,
// fonts and menu as the glossary and the how-to guide (public/glossary/, public/guide/), so the pages read as one site.
import { orbArt, type Guide } from './kit.tsx';

export const SITE = 'https://poecraftingsolver.com';
/** The day the pages' words last changed: the sitemap's lastmod and the pages' "Updated" line. */
export const UPDATED = '2026-12-21';

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface Head {
  readonly path: string; readonly title: string; readonly description: string; readonly ld: readonly object[];
  /** The menu entry the page belongs to; the guides' by default. */
  readonly section?: 'guides' | 'best';
  /** The generator that writes the page (its "edit those" comment), and a stylesheet of its own after guides.css. */
  readonly by?: string;
  readonly css?: string;
}

export function head(h: Head): string {
  const section = h.section ?? 'guides';
  const here = (s: Head['section']): string => (s === section ? ' aria-current="page"' : '');
  const url = `${SITE}${h.path}`;
  const ld = h.ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n    ');
  return `<!doctype html>
<!-- Written by ${h.by ?? 'src/guides/guides.test.tsx (WRITE_GUIDES=1) from src/guides/'}: edit those, never this file. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(h.title)}</title>
    <meta name="description" content="${esc(h.description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="PoE Crafting Solver" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(h.title)}" />
    <meta property="og:description" content="${esc(h.description)}" />
    <meta property="og:image" content="${SITE}/og.jpg?v=3" />
    <meta name="twitter:image" content="${SITE}/og.jpg?v=3" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#100e0b" />
    <link rel="icon" type="image/png" sizes="16x16" href="/icon-16.png" />
    <link rel="icon" type="image/png" sizes="32x32" href="/icon-32.png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="stylesheet" href="/fonts/fonts.css" />
    <link rel="stylesheet" href="/guides/guides.css?v=1" />${h.css ? `
    <link rel="stylesheet" href="${h.css}" />` : ''}
    ${ld}
  </head>
  <body>
    <header class="topnav"><div class="topnav-in">
      <a class="brand" href="/"><img src="/icon.svg" alt="" width="32" height="32" />PoE Crafting Solver</a>
      <nav aria-label="Site"><a href="/">Plan a craft</a><a href="/#library">Craft library</a><a href="/simulator/">Simulator</a><a href="/#my-crafts">My crafts</a><a href="/#waystones">Waystones</a><a href="/#tools">Tools</a><a href="/best-items/"${here('best')}>Best items</a><a href="/guides/"${here('guides')}>Guides</a><a href="/glossary/">Glossary</a></nav>
    </div></header>
    <main>
`;
}

export const foot = (script = '/guides/guides.js?v=1'): string => `
      <div class="cta">
        <a class="btn" href="/">Plan a craft</a>
        <a class="btn ghost" href="/guide/">How to plan a craft</a>
        <span class="fine">Free, no sign-up. It works out the cheapest way to craft the item you want.</span>
      </div>
      <footer>
        <p>This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Prices from poe.ninja. Game art from the game's files via RePoE.</p>
        <p><a href="/">Home</a> · <a href="/guides/">Crafting guides</a> · <a href="/best-items/">Best items</a> · <a href="/mods/">Mod weights</a> · <a href="/guide/">Guide</a> · <a href="/glossary/">Glossary</a> · <a href="/crafting-changes/">What changed for crafting</a></p>
      </footer>
    </main>
    <script src="${script}" defer></script>
  </body>
</html>
`;

export const crumbs = (items: readonly (readonly [string, string])[]): object => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});

export function guidePage(g: Guide, all: readonly Guide[]): string {
  const path = `/guides/${g.slug}/`;
  const at = all.findIndex((x) => x.slug === g.slug);
  const next = all[(at + 1) % all.length]!;
  const article = {
    '@context': 'https://schema.org', '@type': 'Article', headline: g.h1, description: g.description,
    dateModified: UPDATED, mainEntityOfPage: `${SITE}${path}`, image: `${SITE}/og.jpg?v=3`,
    author: { '@type': 'Organization', name: 'PoE Crafting Solver', url: `${SITE}/` },
    publisher: { '@type': 'Organization', name: 'PoE Crafting Solver', url: `${SITE}/` },
  };
  return `${head({ path, title: g.title, description: g.description, ld: [article, crumbs([['Home', '/'], ['Crafting guides', '/guides/'], [g.h1, path]])] })}      <p class="crumbs"><a href="/guides/">Crafting guides</a> › ${esc(g.h1.split(':')[0]!)}</p>
      <article>
      <h1>${esc(g.h1)}</h1>
      <p class="lede">${g.lede}</p>
      <p class="meta">${g.minutes} min read · Updated ${UPDATED} for Path of Exile 2 1.0</p>
${g.body()}
      </article>
      <nav class="next" aria-label="Next guide"><a href="/guides/${next.slug}/"><img src="${esc(orbArt(next.icon))}" alt="" width="48" height="48" loading="lazy" /><span><small>Next guide</small>${esc(next.h1)}</span></a></nav>${foot()}`;
}

export function listPage(all: readonly Guide[]): string {
  const path = '/guides/';
  const list = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'Path of Exile 2 crafting guides',
    itemListElement: all.map((g, i) => ({ '@type': 'ListItem', position: i + 1, name: g.h1, url: `${SITE}/guides/${g.slug}/` })),
  };
  const cards = all.map((g) => `        <li><a class="g-card" href="/guides/${g.slug}/"><img src="${esc(orbArt(g.icon))}" alt="" width="56" height="56" loading="lazy" /><span><b>${esc(g.h1)}</b><span>${esc(g.blurb)}</span><small>${g.minutes} min read</small></span></a></li>`).join('\n');
  return `${head({
    path,
    title: 'PoE2 crafting guides: orbs, essences, omens and more – PoE Crafting Solver',
    description: 'Path of Exile 2 crafting explained with moving pictures: what every orb does, essences, desecration and bones, omens, fracturing and Forgemarks, Hinekora’s Lock, and how a crafting solver differs from a simulator.',
    ld: [list, crumbs([['Home', '/'], ['Crafting guides', path]])],
  })}      <h1>Path of Exile 2 crafting guides</h1>
      <p class="lede">Every crafting tool in PoE2, shown on a real item box as it changes. Start with the basics if you are new; each guide stands on its own.</p>
      <ul class="g-list">
${cards}
        <li><a class="g-card" href="/guide/"><img src="/icon.svg" alt="" width="56" height="56" loading="lazy" /><span><b>How to plan a craft on this site</b><span>Pick a base, add the mods you want, and follow the cheapest plan step by step.</span><small>Site guide</small></span></a></li>
      </ul>
      <p class="fine">The words for each crafting term are also in the <a href="/glossary/">glossary</a>.</p>${foot()}`;
}
