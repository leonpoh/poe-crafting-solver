// The Best items pages (/best-items/): the list of every kind and one page per kind, drawn with the guides' chrome
// (src/guides/page.ts) and the site's own item boxes (src/guides/kit.tsx). Costs are the recipes' saved plans
// (data/simple/recipes.json); a grade not worked out yet says so and opens the craft for the player's browser to
// work out. The table view, filters, sort, version and grade pickers are public/best-items/best.js; without it
// the cards and every version show, and each grade is a plain link.
import { cardHtml, item, mod } from '../guides/kit.tsx';
import { head, foot, crumbs, esc, SITE } from '../guides/page.ts';
import { baseArtUrl, currencyArtUrl } from '../simple/art.ts';
import { GRADES, costWords, recipeCraft, shareLink, type RecipeCost } from '../simple/recipes.ts';
import { BASE_PLACEHOLDER_DIV, NEW_CRAFT_SPARE, craftLink } from '../simple/share.ts';
import { TODAY_PARAM, OPEN_FROM_PARAM } from '../simple/sharePlan.ts';
import { namesIn } from '../simple/words.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { ITEMS, KINDS, LADDER, READ_ON, BUILDS_READ, type BestItem, type Grade } from './data.ts';

/** The day the pages' words last changed: the sitemap's lastmod. */
export const UPDATED = '2026-12-29';
const BY = 'src/best/best.test.tsx (WRITE_BEST=1) from src/best/ and data/best/items.json';
const CSS = '/best-items/best.css?v=2';
const JS = '/best-items/best.js?v=2';
const DIV = currencyArtUrl('Divine Orb') ?? '';
const SITE_ROOT = { origin: '', pathname: '/' };
const data = loadShippedPatch('data/patches/0.5.0');

const plural = (k: string): string => (k.endsWith('s') ? k.toLowerCase() : `${k.toLowerCase()}s`);
const slugOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pathOf = (kind: string): string => `/best-items/${kind}/`;
/** "1,234" for whole divines, "2.5" under ten. */
const divNum = (c: RecipeCost): string => (c.div >= 10 ? Math.round(c.div).toLocaleString('en-US') : (Math.round(c.div * 10) / 10).toString());
const costLine = (c: RecipeCost): string => costWords(c);

/** The plan a grade opens: its saved plan, asked of the server at today's prices, else the craft for this browser to work out. */
export function gradeHref(g: Grade): string {
  const saved = shareLink(g.recipe.grades[g.id], SITE_ROOT);
  if (saved) return `${saved}&${TODAY_PARAM}=1&${OPEN_FROM_PARAM}=library`;
  const c = recipeCraft(data, g.recipe, g.id);
  return craftLink({
    startMode: 'white', baseId: c.baseId, baseName: c.baseName, level: c.level, startText: '', targets: c.targets, runes: c.runes,
    // As the form starts a new craft, and as the versions with a saved plan were worked out: an empty base price would
    // count every new base as free.
    baseDiv: BASE_PLACEHOLDER_DIV, budgetDiv: '', spare: NEW_CRAFT_SPARE, split: 'auto', fracture: false, whittle: false,
  }, SITE_ROOT);
}

const best = (b: BestItem): Grade => b.grades[0]!;
/** Each version's finished item, the picked one showing (best.js swaps them with the grade). */
const finals = (b: BestItem): string => b.grades.map((g, gi) => {
  // A cheaper version shows each modifier at the lowest tier it allows (the grade's floor, or the mod's last tier).
  const floor = GRADES.find((x) => x.id === g.id)?.floor ?? 1;
  const lines = g.recipe.mods.map((id) => mod(id, Math.min(floor, data.mods.get(id)?.tiers.length ?? 1)));
  return `<div class="bi-final" data-grade="${gi}"${gi === 0 ? '' : ' hidden'}>${gi > 0 ? `<small>${esc(g.name)}: each modifier shown at the lowest tier it allows</small>` : ''}${cardHtml({ ...item({ rarity: 'rare', base: g.recipe.base, lines }), goal: true })}</div>`;
}).join('');
const startItem = (b: BestItem): string => cardHtml(item({ rarity: 'normal', base: b.recipe.base, lines: [] }));
const modBox = (b: BestItem): string => cardHtml(item({ rarity: 'rare', base: b.recipe.base, lines: b.recipe.mods.map((id) => mod(id, 1)) }));
const wornWords = (b: BestItem): string => `${b.worn} rare ${plural(b.kindName)}`;
/** The newest price date among a set of costs. */
const pricesOf = (items: readonly BestItem[]): string | null =>
  items.flatMap((b) => b.grades.map((g) => g.cost?.pricesOf)).filter((d): d is string => !!d).sort().at(-1) ?? null;
const sourceLine = (b: BestItem): string =>
  `Read from ${wornWords(b)} worn by top players of ${BUILDS_READ} popular builds on <a href="https://poe.ninja/poe2/builds" rel="noopener">poe.ninja</a> (${READ_ON})`;

const KEY = `<p class="bi-key">${LADDER.map((l) => `<b>${l.name}</b> ${l.says.replace('all six', 'all six modifiers')}`).join(' · ')}. The cheaper versions keep the modifiers worn most. Each cost is the solver's average, base not included.</p>`;

// ── The list ─────────────────────────────────────────────────────────────────

function card(versions: readonly BestItem[]): string {
  const b = versions[0]!;
  const c = best(b).cost;
  const cheaper = b.grades.slice(1).map((g) => `${g.name} ${g.cost ? `${divNum(g.cost)} div` : 'not worked out yet'}`).join(' · ');
  const builds = versions.map((v) => v.build);
  return `<li class="bi-card" data-group="${b.group}" data-builds="${esc(builds.join('|'))}" data-worn="${b.worn}" data-cost="${c ? c.div : ''}" data-text="${esc([b.name, b.kindName, b.headline, b.recipe.base, ...builds].join(' ').toLowerCase())}">
  <a href="${pathOf(b.kind)}">
    <div class="bi-top"><img src="${esc(baseArtUrl(b.recipe.base) ?? '')}" alt="" width="56" height="56" loading="lazy" /><span><b>${esc(b.name)}</b><small>${esc(b.recipe.base)} · item level ${b.recipe.level}+</small></span></div>
    <p class="bi-head">${esc(b.headline)}</p>
    <div class="bi-cost">${c ? `<img src="${esc(DIV)}" alt="" width="26" height="26" /><b>${divNum(c)}</b><span>div ${c.bound === 'exact' ? 'average' : c.bound === 'upper' ? 'at most' : 'at least'}</span>` : '<span>Cost not worked out yet</span>'}<span class="bi-arrow" aria-hidden="true">→</span><small>Cheaper: ${cheaper}</small></div>
    <div class="bi-box">${modBox(b)}</div>
    <p class="bi-foot"><span class="bi-b bi-b1">All tier 1</span>${versions.length > 1 ? `<span class="bi-b">${versions.length} builds: ${esc(builds.join(' / '))}</span>` : ''}<span>Worn on ${b.worn} top ${plural(b.kindName)}</span></p>
  </a>
</li>`;
}

function row(versions: readonly BestItem[]): string {
  const b = versions[0]!;
  const n = (g: Grade): string => (g.cost ? divNum(g.cost) : '–');
  const lines = b.recipe.mods.map((id) => { const l = mod(id, 1); return `<li class="${l.side === 'suffix' ? 's' : 'p'}"><span>${l.side === 'suffix' ? 'S' : 'P'}1</span>${esc(l.lines.join(', '))}</li>`; }).join('');
  return `<tbody class="bi-tb" data-group="${b.group}" data-builds="${esc(versions.map((v) => v.build).join('|'))}" data-worn="${b.worn}" data-cost="${best(b).cost?.div ?? ''}" data-text="${esc([b.name, b.kindName, b.headline, b.recipe.base].join(' ').toLowerCase())}">
<tr><td><a class="bi-row" href="${pathOf(b.kind)}"><img src="${esc(baseArtUrl(b.recipe.base) ?? '')}" alt="" width="44" height="44" loading="lazy" /><span><b>${esc(b.name)}</b><small>${esc(b.headline)}</small><em>${esc(b.recipe.base)} · item level ${b.recipe.level}+</em></span></a></td>${b.grades.map((g, i) => `<td class="num${i === 0 ? ' best' : ''}">${n(g)}</td>`).join('')}<td class="num dim">${b.worn} ${plural(b.kindName)}</td><td><button type="button" class="bi-exp" aria-expanded="false" aria-label="Show the six modifiers of the ${esc(b.name.toLowerCase())}">▾</button></td></tr>
<tr class="bi-mods" hidden><td colspan="6"><ul>${lines}</ul></td></tr>
</tbody>`;
}

export function listPage(): string {
  const path = '/best-items/';
  const date = pricesOf(ITEMS);
  const groups = (['Weapons', 'Armour', 'Jewellery'] as const).map((g) => [g, KINDS.filter((k) => k[0]!.group === g).length] as const);
  const builds = [...new Set(ITEMS.map((b) => b.build))].sort();
  const ld = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'Best items in Path of Exile 2',
    itemListElement: KINDS.map((k, i) => ({ '@type': 'ListItem', position: i + 1, name: `Best ${k[0]!.kindName.toLowerCase()} in PoE2`, url: `${SITE}${pathOf(k[0]!.kind)}` })),
  };
  return `${head({
    path, by: BY, css: CSS, section: 'best',
    title: 'Best items in PoE2: the mirror list and what each costs to craft – PoE Crafting Solver',
    description: 'The best version of each Path of Exile 2 item that top players wear: its six modifiers, all tier 1, and what it costs to craft yourself, worked out by a crafting solver at poe.ninja prices.',
    ld: [ld, crumbs([['Home', '/'], ['Best items', path]])],
  })}      <div class="bi-strip"><h1>Best items in PoE2</h1><span>The best version of each item top players wear, and what it costs to craft</span><small><span class="bi-live">PoE2 1.0</span>${date ? ` Prices poe.ninja · ${date}` : ''}</small></div>
      <div class="bi-filters">
        <label class="bi-search">Search<input type="search" placeholder="ring, spirit, minion…" /></label>
        <button class="bi-fbtn" type="button" aria-expanded="false">Filter · Sort</button>
        <label class="bi-more">Build<select class="bi-build"><option value="">All builds</option>${builds.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
        <div class="bi-seg bi-more" role="group" aria-label="Sort"><span>Sort</span><button type="button" data-sort="worn" aria-pressed="true">Most worn</button><button type="button" data-sort="cheap" aria-pressed="false">Cheapest</button><button type="button" data-sort="dear" aria-pressed="false">Priciest</button></div>
        <div class="bi-seg bi-view" role="group" aria-label="View"><button type="button" data-view="cards" aria-pressed="true">Cards</button><button type="button" data-view="table" aria-pressed="false">Table</button></div>
      </div>
      <div class="bi-chips" role="group" aria-label="Item group"><button type="button" data-group="" aria-pressed="true">All <span>${KINDS.length}</span></button>${groups.map(([g, n]) => `<button type="button" data-group="${g}" aria-pressed="false">${g} <span>${n}</span></button>`).join('')}</div>
      ${KEY}
      <p class="bi-count" aria-live="polite">${KINDS.length} items · tap one to see how to craft it</p>
      <ul class="bi-grid">
${KINDS.map(card).join('\n')}
      </ul>
      <div class="bi-tablewrap" hidden><table class="bi-table"><thead><tr><th>Item</th><th class="num">Best (div)</th><th class="num">Strong (div)</th><th class="num">Starter (div)</th><th class="num">Worn by top players</th><th><span class="sr">Modifiers</span></th></tr></thead>
${KINDS.map(row).join('\n')}
      </table></div>
      <section class="bi-how"><h2>How we pick these items</h2>
        <ol>
          <li><b>See what top players wear.</b> We read the rare items of the top characters of ${BUILDS_READ} popular builds on poe.ninja (${READ_ON}). A player in two of those builds counts twice.</li>
          <li><b>Keep six modifiers.</b> For each kind of item, three prefixes and three suffixes from the ones those players wear most, each at its best tier.</li>
          <li><b>Work out the cost.</b> The solver finds the cheapest way to craft that item from a plain base at the day's poe.ninja prices, the same plan you get when you open it.</li>
        </ol>
      </section>
      <section class="bi-faq"><h2>Questions</h2>
        <details><summary>What does "mirror tier" mean?</summary><p>Players call an item mirror tier when it is so good that people pay to have it copied with a Mirror of Kalandra. The items here are the best version of each kind that top players wear.</p></details>
        <details><summary>Should I craft it or buy it?</summary><p>Open the item's plan: it shows the cost step by step, and its "Sell it?" card links a trade search for the finished item, so you can compare both.</p></details>
        <details><summary>Can I craft a cheaper version?</summary><p>Yes. Each item has a Strong version (${LADDER[1].says.replace('them', 'the six modifiers')}) and a Starter version (${LADDER[2].says.replace('them', 'the six')}), keeping the modifiers top players wear most, each with its own plan and cost.</p></details>
        <details><summary>Why does a cost say "at most"?</summary><p>For the biggest crafts the solver stops at a plan it can prove costs no more than that, rather than search for hours more. The real best plan can only be cheaper.</p></details>
      </section>${foot(JS)}`;
}

// ── One kind ─────────────────────────────────────────────────────────────────

const CTA_PLAN = 'Show me the plan, one step at a time';
const CTA_WORK = 'Work out the plan';
/** "≈ 1,234 div" / "≈ 2.5 div" / "≈ 40 ex" from exalt-equivalents at the plan's divine rate. */
const spend = (ex: number, divine: number): string => {
  const d = ex / divine;
  if (d < 1) return `≈ ${Math.max(1, Math.round(ex)).toLocaleString('en-US')} ex`;
  return `≈ ${d >= 10 ? Math.round(d).toLocaleString('en-US') : (Math.round(d * 10) / 10).toString()} div`;
};
const pct = (p: number): string => (p >= 0.995 ? '100%' : p < 0.01 ? 'under 1%' : `${Math.round(p * 100)}%`);
const tries = (p: number): string => (p > 0 && p < 0.9 ? `about ${Math.round(1 / p).toLocaleString('en-US')} tries` : '');
const artOf = (name: string, b: BestItem): string => (name === 'New white base' ? baseArtUrl(b.recipe.base) : currencyArtUrl(name)) ?? '';
const img = (src: string, size: number): string => (src ? `<img src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy" />` : '');

/** The plan behind a grade, as its page shows it once opened: figures, what to buy, and its numbered steps. */
function planBlock(b: BestItem, g: Grade, gi: number): string {
  const p = g.plan;
  const divine = g.recipe.grades[g.id]?.divine ?? 0;
  const hidden = gi === 0 ? '' : ' hidden';
  if (!p || !(divine > 0)) {
    return `<div class="bi-plan" data-grade="${gi}"${hidden}><p class="bi-noplan">The step list shows here once this version's plan is worked out. Until then, opening it works the plan out in your browser.</p></div>`;
  }
  const buy = p.buy.slice(0, 8).map((x) => `<li>${img(artOf(x.name, b), 28)}<b>${x.count >= 10 ? Math.round(x.count).toLocaleString('en-US') : (Math.round(x.count * 10) / 10).toString()}</b> ${esc(x.name === 'New white base' ? `${b.recipe.base} (white bases)` : x.name)}</li>`).join('');
  const flow = p.parts.map((part, pi) => {
    const shown = part.steps.reduce((t, st) => t + st.spent, 0);
    const rest = part.cost - shown;
    const rows = part.steps.map((st) => {
      const share = p.cost > 0 ? st.spent / p.cost : 0;
      const other = st.otherwise.map((o) => `<li><span>${esc(pct(o.chance))}</span> ${esc(namesIn(o.what))} → ${esc(namesIn(o.then))}</li>`).join('');
      return `<li class="bi-step" id="${b.kind}-${gi}-step-${st.n}"><span class="bi-n">${st.n}</span>${img(artOf(st.orb, b), 40)}<div class="bi-sbody"><b>${esc(st.use)}</b><p class="bi-have">On: ${esc(namesIn(st.have))}</p><p class="bi-hit"><span>Hits (${esc(pct(st.chance))})</span> ${esc(namesIn(st.hope))} → ${esc(namesIn(st.next))}</p>${other ? `<ul class="bi-else">${other}</ul>` : ''}</div><div class="bi-odds"><b>${esc(pct(st.chance))} a try</b>${tries(st.chance) ? `<em>${tries(st.chance)}</em>` : ''}<small>${esc(spend(st.spent, divine))} spent here</small><i class="bi-share" style="width:${Math.max(1, Math.round(share * 100))}%"></i><em>${share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`} of the total</em></div></li>`;
    }).join('');
    const tail = rest > 0.05 * part.cost ? `<p class="bi-rest">Other moves the plan makes on rarer results: ${esc(spend(rest, divine))}.</p>` : '';
    return `<h3 class="bi-part">${p.parts.length > 1 ? `Part ${pi + 1}` : 'The steps'} <small>${esc(spend(part.cost, divine))} on average, retries included</small></h3><ol class="bi-steps">${rows}</ol>${tail}`;
  }).join('');
  return `<div class="bi-plan" data-grade="${gi}"${hidden}>
            <details class="bi-buy" open><summary>What a craft uses on average</summary><ul>${buy}</ul></details>
            <h2 class="bi-h2">How to craft it <small>${esc(g.name)} version · prices of ${esc(g.cost?.pricesOf ?? '')}${p.estimate ? ' · some odds are estimates' : ''}</small></h2>
            ${flow}
            <p class="bi-fine">The likeliest way through; the plan's page shows a card for every result. Costs leave out the white base.${(p.finish ?? 0) > 0 ? ` The total also counts ${esc(spend(p.finish!, divine))} for what the item needs besides its mods, such as quality.` : ''}</p>
          </div>`;
}

/** A grade's figures, under the grade tiles. */
function statsBlock(b: BestItem, g: Grade, gi: number): string {
  const p = g.plan;
  const divine = g.recipe.grades[g.id]?.divine ?? 0;
  if (!p || !(divine > 0)) return '';
  const steps = p.parts.reduce((n, x) => n + x.steps.length, 0);
  return `<div class="bi-stats" data-grade="${gi}"${gi === 0 ? '' : ' hidden'}>${[
    p.nineInTen !== undefined ? `<div class="bi-stat"><small>With bad luck</small><b>${esc(spend(p.nineInTen, divine))}</b><span>9 in 10 crafts stay under this</span></div>` : '',
    `<div class="bi-stat"><small>Steps</small><b>${steps}</b><span>${p.parts.length > 1 ? `in ${p.parts.length} parts` : 'in one go'}</span></div>`,
    p.bases !== undefined ? `<div class="bi-stat"><small>Bases used</small><b>${(Math.round(p.bases * 10) / 10).toString()}</b><span>on average</span></div>` : '',
  ].join('')}</div>`;
}

/** The step list beside the item: every numbered step of each grade's plan, jumping to its card. */
function stepNav(b: BestItem): string {
  return b.grades.map((g, gi) => {
    const p = g.plan;
    if (!p) return '';
    const items = p.parts.map((part, pi) => `${p.parts.length > 1 ? `<li class="bi-navpart">Part ${pi + 1}</li>` : ''}${part.steps.map((st) => `<li><a href="#${b.kind}-${gi}-step-${st.n}"><span>${st.n}</span>${esc(st.orb === 'New white base' ? 'New base' : st.orb)}</a></li>`).join('')}`).join('');
    return `<nav class="bi-nav" data-grade="${gi}" aria-label="Steps of the ${esc(g.name)} version"${gi === 0 ? '' : ' hidden'}><small>${p.parts.reduce((n, x) => n + x.steps.length, 0)} steps</small><ol>${items}</ol></nav>`;
  }).join('');
}


function variant(b: BestItem, i: number, versions: readonly BestItem[]): string {
  const id = slugOf(b.build);
  const grades = b.grades.map((g, gi) => `<a class="bi-grade" href="${esc(gradeHref(g))}"${gi === 0 ? ' aria-current="true"' : ''} data-plan="${esc(gradeHref(g))}" data-cta="${g.cost ? CTA_PLAN : CTA_WORK}"><b>${g.name}</b><small>${esc(g.says)}</small><span>${g.cost ? `${gi === 0 ? `<img src="${esc(DIV)}" alt="" width="24" height="24" />` : ''}${esc(costLine(g.cost))}` : 'Not worked out yet'}</span>${g.cost ? `<em>prices of ${g.cost.pricesOf}</em>` : '<em>your browser works it out</em>'}</a>`).join('');
  const bars = b.shares.map(({ modId, share, pooled }) => {
    const l = mod(modId, 1);
    const side = l.side === 'suffix' ? 'S' : 'P';
    return `<li><span class="bi-side bi-${side}">${side}</span><span class="bi-bt">${esc(l.lines.join(', '))}${pooled ? '<small>any of fire, cold or lightning, counted together</small>' : ''}</span><span class="bi-bar"><i style="width:${Math.round(share * 100)}%"></i></span><b>${Math.round(share * 100)}%</b></li>`;
  }).join('');
  const c = best(b).cost;
  const anyCost = b.grades.some((g) => g.cost);
  return `<section class="bi-variant" id="${id}"${i > 0 ? ' data-later' : ''}>
      ${versions.length > 1 ? `<h2 class="bi-vname">${esc(b.name)}</h2>` : ''}
      <div class="bi-cols">
        <div class="bi-main">
          <div class="bi-grades" role="group" aria-label="How good">${grades}</div>
          ${b.grades.map((g, gi) => statsBlock(b, g, gi)).join('')}
          <p class="bi-trust"><span class="bi-dot"></span>${anyCost ? `Each cost is the average of the solver's cheapest plan for that version, at the poe.ninja prices of the day on its tile. The plain base is extra.` : 'Not worked out yet: opening a version works its plan out in your browser, which can take half an hour for six tier 1 modifiers.'}</p>
          <div class="bi-cta"><a class="btn bi-start" href="${esc(gradeHref(best(b)))}">${c ? CTA_PLAN : CTA_WORK}</a></div>
          <div class="bi-pair bi-narrow"><div><small>Start from a plain ${esc(b.recipe.base)}, item level ${b.recipe.level} or more</small>${startItem(b)}</div><span class="bi-to" aria-hidden="true">→</span><div><small>Ends as</small>${finals(b)}</div></div>
          ${b.grades.map((g, gi) => planBlock(b, g, gi)).join('')}
          <details class="bi-why"><summary>Why these six modifiers?</summary>
            <p>How many of the ${wornWords(b)} read from top players carry each one (poe.ninja, ${READ_ON}).</p>
            <ul class="bi-bars">${bars}</ul>
          </details>
        </div>
        <aside class="bi-aside">${stepNav(b)}<p class="bi-from">Start from a plain ${esc(b.recipe.base)}, item level ${b.recipe.level} or more.</p><small>Goal</small>${finals(b)}
          <ul class="bi-legend"><li><i class="p"></i>Prefix</li><li><i class="s"></i>Suffix</li></ul></aside>
      </div>
    </section>`;
}

export function kindPage(versions: readonly BestItem[]): string {
  const k = versions[0]!;
  const path = pathOf(k.kind);
  const noun = k.kindName.toLowerCase();
  const c = best(k).cost;
  const others = KINDS.filter((x) => x[0]!.kind !== k.kind);
  const desc = `The best ${noun} top Path of Exile 2 players wear${versions.length > 1 ? `, in ${versions.length} versions (${versions.map((v) => v.build.toLowerCase()).join(' and ')})` : ''}: its six modifiers, all tier 1, and ${c ? `what it costs to craft (${costLine(c)} at poe.ninja prices)` : 'the plan to craft it'}, with cheaper versions.`;
  return `${head({
    path, by: BY, css: CSS, section: 'best',
    title: `Best ${noun} in PoE2 and what it costs to craft – PoE Crafting Solver`,
    description: desc,
    ld: [crumbs([['Home', '/'], ['Best items', '/best-items/'], [`Best ${noun}`, path]])],
  })}      <p class="crumbs"><a href="/best-items/">Best items</a> › ${esc(k.kindName)}</p>
      <div class="bi-ihead">
        <a class="bi-back" href="/best-items/" aria-label="Back to Best items">‹</a>
        <div><h1>Best ${esc(noun)} in PoE2</h1>
        <p>${sourceLine(k)} <span class="bi-live">PoE2 1.0</span> <button type="button" class="bi-mini bi-copy">Copy link</button></p></div>
      </div>
      ${versions.length > 1 ? `<nav class="bi-builds" aria-label="Pick your build">${versions.map((v, i) => `<a href="#${slugOf(v.build)}"${i === 0 ? ' aria-current="true"' : ''}><img src="${esc(baseArtUrl(v.recipe.base) ?? '')}" alt="" width="40" height="40" /><span><b>${esc(v.name)}</b><small>${esc(v.headline)}</small></span></a>`).join('')}</nav>` : `<p class="bi-headline">${esc(k.headline)}</p>`}
      ${KEY}
      ${versions.map((v, i) => variant(v, i, versions)).join('\n      ')}
      <div class="bi-stick" hidden><span>${c ? `<b>${esc(costLine(c))}</b>` : ''}</span><a class="btn" href="${esc(gradeHref(best(k)))}">Show me the plan</a></div>
      <section><h2>Other best items</h2><ul class="bi-others">${others.map((x) => { const o = x[0]!; const oc = best(o).cost; return `<li><a href="${pathOf(o.kind)}"><img src="${esc(baseArtUrl(o.recipe.base) ?? '')}" alt="" width="40" height="40" loading="lazy" /><span>${esc(o.kindName)}<small>${oc ? esc(costLine(oc)) : 'not worked out yet'}</small></span></a></li>`; }).join('')}</ul></section>${foot(JS)}`;
}

export const PAGES: readonly (readonly [string, string])[] = [
  ['public/best-items/index.html', listPage()],
  ...KINDS.map((v) => [`public${pathOf(v[0]!.kind)}index.html`, kindPage(v)] as const),
];
