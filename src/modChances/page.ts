// The mod weights pages as HTML: a list page (/mods/) and one page per item kind (/mods/<slug>/). Plain HTML that
// reads without JavaScript, so search engines index every modifier and its chance; public/mods/mods.js only shows,
// hides, sorts and re-works the numbers already on the page. The menu is the site's own component (SiteNav, `away`), so
// it never says something else here. Written by mods.test.ts (`WRITE_MODS=1`).
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '../simple/I18n.tsx';
import { SiteNav } from '../simple/SiteNav.tsx';
import { DEFAULT_LEVEL, LEVELS, TAGS, planLink, type Dataset, type DesRow, type Kind, type KindPage, type ModRow } from './data.ts';

export const SITE = 'https://poecraftingsolver.com';
/** The day the pages' words last changed: the sitemap's lastmod and the pages' "Updated" line. */
export const UPDATED = '2026-12-29';
/** Bumped when mods.css or mods.js change, so a browser fetches the new one. */
const ASSET_V = 4;

/** The site's menu, drawn as the planner draws it: the top bar, and the bar at the bottom of a phone. */
const MENU = renderToStaticMarkup(h(I18nProvider, { initial: 'en', loaders: {}, children: h(SiteNav, { page: 'weights', away: true }) }));

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nb = (s: string): string => s.replace(/ /g, '\u00a0');
const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US');

/** "1 in 14" — never "1 in 0"; the page says "under 1 in 10,000" for less. */
export const oneIn = (p: number): string => (p >= 0.0001 ? `1 in ${fmtInt(1 / p)}` : 'under 1 in 10,000');
/** "7.4%", "0.51%". */
export const pct = (p: number): string => { const v = p * 100; return `${v < 1 ? v.toFixed(2) : v.toFixed(1)}%`; };

interface Head { readonly path: string; readonly title: string; readonly description: string; readonly ld: readonly object[] }

function head(h: Head): string {
  const url = `${SITE}${h.path}`;
  const ld = h.ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n    ');
  return `<!doctype html>
<!-- Written by src/modChances/mods.test.ts (WRITE_MODS=1) from src/modChances/: edit those, never this file. -->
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
    <link rel="stylesheet" href="/guides/guides.css?v=1" />
    <link rel="stylesheet" href="/mods/mods.css?v=${ASSET_V}" />
    ${ld}
  </head>
  <body class="mods compact">
    ${MENU}
    <main>
`;
}

const FOOT = `
      <footer>
        <p>This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Game data from RePoE and poe2db, checked against Craft of Exile. Game art from the game's files via RePoE.</p>
        <p><a href="/">Home</a> · <a href="/mods/">Mod weights</a> · <a href="/guides/">Crafting guides</a> · <a href="/guide/">Guide</a> · <a href="/glossary/">Glossary</a> · <a href="/crafting-changes/">What changed for crafting</a></p>
      </footer>
    </main>
    <script src="/mods/mods.js?v=${ASSET_V}" defer></script>
  </body>
</html>
`;

const crumbs = (items: readonly (readonly [string, string])[]): object => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});

const pageTitle = (p: KindPage): string => `${p.name} modifier weights and roll chances`;
const article = (w: string): string => (/^[aeiou]/i.test(w) ? 'an' : 'a');

function kindStrip(all: readonly Kind[], current?: string): string {
  const items = all.map((k) => `<a href="/mods/${k.slug}/"${k.kind === current ? ' aria-current="page"' : ''}>${k.art ? `<img src="${esc(k.art)}" alt="" width="32" height="32" loading="lazy" />` : '<i></i>'}<span>${esc(k.word)}</span></a>`).join('');
  return `      <nav class="kinds" aria-label="Item kinds"><a class="allk" href="/mods/"><b>${all.length}</b><span>All kinds</span></a>${items}</nav>\n`;
}

function variantRow(p: KindPage, pages: readonly KindPage[]): string {
  const sibs = pages.filter((x) => x.kind === p.kind);
  if (sibs.length < 2) return '';
  const word = p.kind === 'Jewel' ? 'Jewel' : 'Defence';
  return `      <nav class="vars" aria-label="${word}">${sibs.map((x) => `<a href="/mods/${x.slug}/"${x.slug === p.slug ? ' aria-current="page"' : ''}>${esc(x.variant ?? x.name)}</a>`).join('')}</nav>\n`;
}

function modRow(m: ModRow, maxP: number, total: number): string {
  const cls = m.side === 'prefix' ? 'pre' : 'suf';
  const n = m.tiers.length;
  const weight = m.tiers.reduce((s, t) => s + (t.ilvl <= DEFAULT_LEVEL ? t.weight : 0), 0);
  const est = m.estimate ? '<span class="est" title="A weight the game doesn’t publish is assumed here, so this chance is an estimate.">estimate</span>' : '';
  const tiers = m.tiers.map((t) => `<tr${t.ilvl > DEFAULT_LEVEL ? ' class="gated"' : ''} data-il="${t.ilvl}" data-w="${t.weight}"><td>T${t.tier}</td><td>${esc(t.roll)}</td><td>${t.ilvl}</td><td class="tc">${t.ilvl <= DEFAULT_LEVEL && total > 0 ? nb(oneIn(t.weight / total)) : `locked until ${t.ilvl}`}</td><td>${fmtInt(t.weight)}${t.assumed ? ' <span class="est">estimate</span>' : ''}</td></tr>`).join('');
  return `<li class="m" data-q="${esc(m.label.toLowerCase())}" data-t="${m.tags.join(' ')}" data-sn="${esc(m.label.replace(/^[^a-z]+/i, '').toLowerCase())}" data-si="${m.bestIlvl}">
<button class="mrow" type="button" aria-expanded="false"><span class="mm"><span class="${cls} mn" title="${esc(m.label)}">${esc(m.label)}</span>${est}<span class="sub">${n}\u00a0${n === 1 ? 'tier' : 'tiers'} · best <b>${esc(m.best)}</b> <span class="bl">at item level\u00a0${m.bestIlvl}+</span> · weight\u00a0<span class="ws">${fmtInt(weight)}</span></span><span class="subc"><i>${n}</i><i class="tl">${m.bestIlvl}</i><i class="ws">${fmtInt(weight)}</i></span></span><span class="cc"><b>${nb(oneIn(m.pAny))}</b><small>${pct(m.pAny)}</small><span class="cb"><i style="width:${Math.max(2, Math.round((100 * m.pAny) / maxP))}%"></i></span></span></button>
<div class="tiers" hidden><p class="btl">Best tier <b>${esc(m.best)}</b>: <span class="can"><span class="bp">${nb(oneIn(m.pBest))}</span> per modifier an orb adds, from item level ${m.bestIlvl}.</span><span class="cant" hidden>needs item level ${m.bestIlvl}.</span></p><table class="tt"><thead><tr><th>Tier</th><th>Roll</th><th>Item level</th><th>Chance</th><th>Weight</th></tr></thead><tbody>${tiers}</tbody></table>
<a class="plan" href="${esc(m.plan)}">Plan a craft aiming for the best tier →</a></div></li>`;
}

function column(ds: Dataset, side: 'prefix' | 'suffix', maxP: number): string {
  const total = ds.mods.reduce((s, m) => s + m.tiers.reduce((a, t) => a + (t.ilvl <= DEFAULT_LEVEL ? t.weight : 0), 0), 0);
  const mods = ds.mods.filter((m) => m.side === side);
  const share = mods.reduce((s, m) => s + m.pAny, 0);
  const weight = mods.reduce((s, m) => s + m.tiers.reduce((a, t) => a + (t.ilvl <= DEFAULT_LEVEL ? t.weight : 0), 0), 0);
  const word = side === 'prefix' ? 'Prefixes' : 'Suffixes';
  return `<section class="col ${side === 'prefix' ? 'pre' : 'suf'}" data-side="${side}"><header class="ch"><h2>${word}</h2><p><b class="share">${Math.round(share * 100)}%</b> chance a new modifier is ${article(side)} ${side} · <span class="cnt">${mods.length} modifiers</span> · weight <span class="tw">${fmtInt(weight)}</span></p><div class="chead" aria-hidden="true"><span>Modifier</span><i>Tiers</i><i>T1 level</i><i>Weight</i><i>Chance</i></div></header>
<ul class="ml">${mods.map((m) => modRow(m, maxP, total)).join('\n')}</ul><p class="none" hidden>No ${word.toLowerCase()} match.</p></section>`;
}

function desAt(r: DesRow, level: number): number {
  let p = 0;
  for (const [l, q] of r.steps) if (l <= level) p = q;
  return p;
}

/** Under the two lists a tag leaves whole, shown by mods.js once one is picked. */
const TAG_NOTE = '<p class="tagnote fine" hidden>This list shows every modifier, whatever kind you picked above.</p>';

function desSection(ds: Dataset): string {
  if (ds.des.length === 0) return '';
  const at = ds.des.map((r) => desAt(r, DEFAULT_LEVEL));
  const same = at.every((p) => p === at[0]);
  const li = (r: DesRow): string => {
    const p = desAt(r, DEFAULT_LEVEL);
    return `<li data-q="${esc(r.label.toLowerCase())}" data-steps="${r.steps.map(([l, q]) => `${l}:${q}`).join(',')}" data-il="${r.ilvl}"><span class="des">${esc(r.label)}</span> <small class="dc">${p > 0 ? nb(oneIn(p)) : `needs item level ${r.ilvl}`}</small></li>`;
  };
  const list = (side: 'prefix' | 'suffix'): string => ds.des.filter((r) => r.side === side).map(li).join('');
  return `<section class="dsec" id="desecrated-${ds.pool}"><h2>Desecrated modifiers <span class="est">estimate</span></h2>
<p class="big1"${same ? '' : ' hidden'}>Each one: <b class="dall">${nb(oneIn(at[0] ?? 0))}</b> to be <b>offered</b> by one Desecration.</p>
<p>A Desecration (an Abyssal bone) shows three modifiers and you keep one. One of the three is always from this list, and each of the other two is about 8% of the time (players counted 200 bones); the rest are ordinary modifiers. The chance here is that this one is among the three. The game publishes none of this, so prefix and suffix are taken as even, every desecrated modifier as equally likely, and these chances are estimates. No weights or tiers are listed for that reason.</p>
${TAG_NOTE}
<div class="dcols"><div><h3>Prefixes</h3><ul class="dl">${list('prefix')}</ul></div><div><h3>Suffixes</h3><ul class="dl">${list('suffix')}</ul></div></div></section>`;
}

function essSection(ds: Dataset): string {
  if (ds.ess.length === 0) return '';
  return `<section class="esec"><h2>Guaranteed by an Essence</h2><p>Not random: use the Essence named and you get the modifier for certain, so these have no odds.</p>${TAG_NOTE}
<ul class="el">${ds.ess.map((e) => `<li data-q="${esc(e.label.toLowerCase())}"><span class="${e.side === 'prefix' ? 'pre' : 'suf'}">${esc(e.label)}</span><small>${esc(e.essences)}</small></li>`).join('')}</ul></section>`;
}

function datasetBlock(ds: Dataset, first: boolean): string {
  const maxP = Math.max(...ds.mods.map((m) => m.pAny), 1e-9);
  return `      <div class="ds" data-pool="${ds.pool}"${first ? '' : ' hidden'}>
${ds.assumed ? '<p class="warn">The game publishes no weights for these, so every weight here is assumed and every chance is an estimate.</p>\n' : ''}<div class="cols">${column(ds, 'prefix', maxP)}${column(ds, 'suffix', maxP)}</div>
${desSection(ds)}
${essSection(ds)}
      </div>
`;
}

function baseStrip(p: KindPage): string {
  if (p.bases.length === 0) return '';
  const short = (n: string): string => (['Amulet', 'Ring', 'Belt'].includes(p.kind) ? n.replace(new RegExp(` ${p.kind}$`), '') : n);
  const chips = p.bases.map((b, i) => {
    const odd = b.prefixes !== 3 || b.suffixes !== 3;
    const title = `${b.name}${b.implicits.length ? ` · ${b.implicits.join(' / ')}` : ''} · holds ${b.prefixes} prefixes, ${b.suffixes} suffixes · drops from item level ${b.drop}`;
    return `<button type="button" class="bc" data-pool="${b.pool}" data-b="${b.id}" data-n="${esc(b.name)}" data-imp="${esc(b.implicits.join(' / '))}" data-p="${b.prefixes}" data-s="${b.suffixes}" data-d="${b.drop}" aria-pressed="${i === 0 ? 'true' : 'false'}" title="${esc(title)}">${b.art ? `<img src="${esc(b.art)}" alt="" width="24" height="24" loading="lazy" />` : ''}${esc(short(b.name))}${odd ? `<i class="bn">${b.prefixes}P · ${b.suffixes}S</i>` : ''}</button>`;
  }).join('');
  const b0 = p.bases[0]!;
  const gen = p.datasets.filter((d) => d.genesis);
  const genRow = gen.length ? `<div class="gen" role="group" aria-label="Genesis Tree"><span class="lab">Genesis Tree</span><button type="button" data-gen="" aria-pressed="true">None</button>${gen.map((d) => `<button type="button" data-gen="${d.pool}" aria-pressed="false">${d.genesis === 'caster' ? 'Caster nodes' : 'Minion nodes'}</button>`).join('')}</div>` : '';
  return `      <div class="bases"><div class="bstrip" role="group" aria-label="Bases"><span class="lab">${p.bases.length} ${p.bases.length === 1 ? 'base' : 'bases'}</span>${chips}</div>
      <p class="bsel"><b>${esc(b0.name)}</b> <span class="bimp">${esc(b0.implicits.join(' / ') || 'no implicit')}</span> · <span class="bslots">${b0.prefixes} prefixes, ${b0.suffixes} suffixes</span> · <span class="bdrop">drops from item level ${b0.drop}</span></p>${genRow}</div>
`;
}

function faq(p: KindPage): { html: string; ld: object } {
  const ds = p.datasets[0]!;
  const lower = p.plural.toLowerCase();
  const qa: [string, string][] = [];
  const common = [...ds.mods].sort((a, b) => b.pAny - a.pAny)[0];
  const rare = [...ds.mods].filter((m) => m.pBest > 0).sort((a, b) => a.pBest - b.pBest)[0];
  // Where every weight is assumed equal, the "most common" and the "rarest" are whichever came first.
  if (common && !ds.assumed) qa.push([`What is the most common modifier on ${lower}?`, `${common.label}: about ${oneIn(common.pAny)} (${pct(common.pAny)}) of the modifiers an orb adds to an empty ${p.name.toLowerCase()} at item level ${DEFAULT_LEVEL}, at any tier.`]);
  if (rare && !ds.assumed) qa.push([`What is the rarest best tier on ${lower}?`, `The best tier of ${rare.label.replace(/[0-9.–]+/g, '#')} (${rare.best}): about ${oneIn(rare.pBest)} per modifier an orb adds at item level ${DEFAULT_LEVEL}. Any tier of it is about ${oneIn(rare.pAny)}.`]);
  const top = Math.max(...ds.mods.map((m) => m.bestIlvl));
  const need = ds.mods.filter((m) => m.bestIlvl === top).map((m) => m.label.replace(/[0-9.–]+/g, '#'));
  if (top > 1) qa.push([`What item level do ${lower} need for the best tiers?`, `Item level ${top} opens every best tier${need.length <= 6 ? ` (the last are ${need.join('; ')})` : ''}. Below that, the page marks which best tiers are still locked; pick an item level above the lists to see.`]);
  const odd = p.bases.filter((b) => b.prefixes !== 3 || b.suffixes !== 3);
  const only = p.bases.length === 1 ? p.bases[0]! : undefined;
  if (only) qa.push([`How many modifiers can ${article(p.name)} ${p.name.toLowerCase()} hold?`, `${only.prefixes} prefix${only.prefixes === 1 ? '' : 'es'} and ${only.suffixes} suffix${only.suffixes === 1 ? '' : 'es'}.`]);
  else if (odd.length) qa.push([`Do some ${p.name.toLowerCase()} bases hold a different number of modifiers?`, `Yes: ${odd.map((b) => `${b.name} holds ${b.prefixes} prefix${b.prefixes === 1 ? '' : 'es'} and ${b.suffixes} suffix${b.suffixes === 1 ? '' : 'es'}`).join('; ')}. The chance of each modifier on an empty item is the same on every base.`]);
  const html = `<section class="faq" id="faq"><h2>Questions</h2>${qa.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>`;
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  return { html, ld };
}

export function kindPage(p: KindPage, pages: readonly KindPage[], all: readonly Kind[]): string {
  const path = `/mods/${p.slug}/`;
  const h1 = pageTitle(p);
  const ds = p.datasets[0]!;
  const lower = p.name.toLowerCase();
  const tags = TAGS.filter(([k]) => p.datasets.some((d) => d.mods.some((m) => m.tags.includes(k))));
  const description = `Every ${lower} modifier in Path of Exile 2 and how likely an orb is to roll it: ${ds.mods.length} prefixes and suffixes with their tiers, item levels and weights, desecrated and essence modifiers, at any item level.`;
  const f = faq(p);
  const est = p.datasets.some((d) => d.mods.some((m) => m.estimate));
  return `${head({
    path, title: `PoE2 ${lower} mod weights and roll chances – PoE Crafting Solver`, description,
    ld: [crumbs([['Home', '/'], ['Mod weights', '/mods/'], [h1, path]]), f.ld],
  })}${kindStrip(all, p.kind)}${variantRow(p, pages)}      <h1>${esc(h1)}</h1>
${baseStrip(p)}      <div class="sent" aria-hidden="true"></div><div class="bar">
        <div class="f"><span class="lab" id="il-lab">Item level</span><div class="ilrow"><div class="seg" role="group" aria-labelledby="il-lab">${LEVELS.map((l) => `<button type="button" data-set="${l}" aria-pressed="${l === DEFAULT_LEVEL ? 'true' : 'false'}">${l}</button>`).join('')}</div><input class="ilnum" type="text" inputmode="numeric" placeholder="Other" aria-label="Other item level, type a number from 1 to 100" /></div><small class="ilnote">At ${DEFAULT_LEVEL} every best tier can roll</small></div>
        <div class="f find"><label class="lab" for="q">Modifier</label><input id="q" type="search" placeholder="Find a modifier: life, resist, spell…" autocomplete="off" /><small class="qcount" aria-live="polite"></small></div>
      </div>
      <div class="row"><div class="tagbar" role="group" aria-label="Show only"><button type="button" class="tf" data-tag="" aria-pressed="true">All</button>${tags.map(([k, n]) => `<button type="button" class="tf" data-tag="${k}" aria-pressed="false">${n}</button>`).join('')}</div>
      <div class="tools"><div class="seg vw" role="group" aria-label="View"><button type="button" data-view="compact" aria-pressed="true">Table</button><button type="button" data-view="" aria-pressed="false">Details</button></div><label class="sort">Sort <select class="srt"><option value="p">Most common first</option><option value="w">Weight</option><option value="i">Best tier item level</option><option value="n">A to Z</option></select></label>
      <nav class="jump" aria-label="On this page">On this page: <a href="#" data-jump=".col.pre">Prefixes</a> · <a href="#" data-jump=".col.suf">Suffixes</a>${ds.des.length ? '<span> · <a href="#" data-jump=".dsec">Desecrated</a></span>' : ''}${ds.ess.length ? '<span> · <a href="#" data-jump=".esec">Essences</a></span>' : ''} · <a href="#faq" data-jump="#faq">Questions</a></nav></div></div>
      <p class="read"><b class="gold">1\u00a0in\u00a014</b> means about one in every 14 mods an orb adds to an empty item is this one. A higher weight is more common. Press a mod for its tiers.${est ? ' <span class="est">estimate</span> marks a weight the game doesn’t publish.' : ''}</p>
${p.datasets.map((d, i) => datasetBlock(d, i === 0)).join('')}      <section class="how" id="how"><h2>How these chances are worked out</h2>
      <p>Every tier of every modifier has a weight. When an orb adds a modifier to an empty item, the game picks one of the tiers the item level allows, in proportion to the weights, from prefixes and suffixes together. So a modifier's chance is the weight of its allowed tiers divided by the total weight of everything that could roll at that item level.</p>
      <p>On a real item the numbers change: a modifier already on it blocks its whole group, and a full side blocks that side. These are the same numbers the <a href="/">crafting solver</a> plans with; it works them out for your exact item and finds the cheapest way to get what you want.</p></section>
      ${f.html}
      <div class="cta"><a class="btn plan-any" href="${esc(planLink(p.bases[0]?.id ?? ds.pool, undefined, p.bases[0]?.name))}">Plan ${article(lower)} ${esc(lower)} craft</a><span class="fine">Pick the modifiers you want and the solver finds the cheapest way and what it costs.</span></div>
      <p class="trust">Game data for Path of Exile 2 1.0 · updated ${UPDATED} · weights from <a href="https://poe2db.tw/">poe2db</a>, checked against <a href="https://www.craftofexile.com/">Craft of Exile</a> · <a href="#how" data-jump="#how">how it’s worked out</a></p>${FOOT}`;
}

/** The list page's headings and the item kinds under each; the one with none named holds every other kind. */
const GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ['Jewellery', ['Amulet', 'Ring', 'Belt']], ['Armour', ['Body armour', 'Helmet', 'Gloves', 'Boots']],
  ['Shields and off-hand', ['Shield', 'Buckler', 'Focus', 'Quiver']], ['Weapons', []], ['Jewels', ['Jewel']],
];

export function listPage(pages: readonly KindPage[], all: readonly Kind[]): string {
  const path = '/mods/';
  const list = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'Path of Exile 2 mod weights and roll chances by item kind',
    itemListElement: pages.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: pageTitle(p), url: `${SITE}/mods/${p.slug}/` })),
  };
  const card = (k: Kind): string => {
    const sibs = pages.filter((p) => p.kind === k.kind);
    const links = sibs.length > 1 ? `<span class="subk">${sibs.map((p) => `<a href="/mods/${p.slug}/">${esc(p.variant ?? p.name)}</a>`).join('')}</span>` : '';
    const n = sibs[0]!.datasets[0]!.mods.length;
    // The page's own words for the kind, one and many: "ring", "rings".
    const many = sibs.length > 1 && !k.word.endsWith('s') ? `${k.word}s` : k.word;
    return `        <li data-q="${esc([k.word, many, ...sibs.flatMap((p) => [p.name, p.plural]), ...sibs.flatMap((p) => p.bases.map((b) => b.name))].join(' ').toLowerCase())}"><a class="kcard" href="/mods/${k.slug}/">${k.art ? `<img src="${esc(k.art)}" alt="" width="48" height="48" loading="lazy" />` : ''}<span><b>${esc(k.word)}</b><small>${sibs.length > 1 ? `${sibs.length} kinds` : `${n} modifiers`}</small></span></a>${links}</li>`;
  };
  const named = new Set(GROUPS.flatMap(([, kindsIn]) => kindsIn));
  const groups = GROUPS.map(([name, kindsIn]) => {
    const own = all.filter((k) => (kindsIn.length ? kindsIn.includes(k.kind) : !named.has(k.kind)));
    // Cards that only hold a name and a count are drawn two across on a phone.
    const small = own.every((k) => pages.filter((p) => p.kind === k.kind).length < 2);
    return `      <h2 class="group">${name}</h2>\n      <ul class="klist${small ? ' small' : ''}">\n${own.map(card).join('\n')}\n      </ul>`;
  }).join('\n');
  return `${head({
    path,
    title: 'PoE2 mod weights and roll chances for every item – PoE Crafting Solver',
    description: 'The weight of every Path of Exile 2 item modifier and how likely an orb is to roll it, item by item: amulets, rings, belts, armour, shields, weapons and jewels, with tiers and item levels.',
    ld: [list, crumbs([['Home', '/'], ['Mod weights', path]])],
  })}      <h1>Mod weights and roll chances for every item</h1>
      <p class="lede">Pick an item to see the weight, chance and tiers of every mod it can roll.</p>
      <div class="find big"><label class="lab" for="kq">Find an item</label><input id="kq" type="search" placeholder="Base or kind: Stellar Amulet, boots, wand…" autocomplete="off" /></div>
      <p class="knone" role="status" hidden>No item matches.</p>
${groups}
      <p class="fine">Every number is worked out from the same game data and weights the crafting solver uses.</p>${FOOT}`;
}
