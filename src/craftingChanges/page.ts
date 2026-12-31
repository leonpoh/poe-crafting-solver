// What changed for crafting: the patch list (/crafting-changes/) and one page per patch (/crafting-changes/1-0/),
// written as plain HTML by changes.test.ts (`WRITE_CHANGES=1`). Every number on the 1.0 page is read from the game
// data (diff.ts); the words of a rule change are kept only where the code or data enforces it (docs/copy-audit.md
// rows 207, 206, 205, 231, 233 and 259), and anything else sends readers to the official patch notes.
import { KINDS, changesFor, countOf, rollText, top, type KindChanges, type Line } from './diff.ts';
import { currencyArtUrl, baseArtUrl } from '../simple/art.ts';
import baseArt from '../../data/simple/base_art.json';
import marks from '../../data/reforge/forgemarks.json';

export const SITE = 'https://poecraftingsolver.com';
/** The day the pages' words last changed: the sitemap's lastmod. */
export const UPDATED = '2026-12-21';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const need = (url: string | undefined, what: string): string => {
  if (!url) throw new Error(`craftingChanges: no picture for ${what}`);
  return url;
};
const baseImg = (name: string): string => need(baseArtUrl(name), name);
const orbImg = (name: string): string => need(currencyArtUrl(name), name);
const markImg = (name: string): string => {
  const m = [...marks.forgemarks, ...marks.bloodmarks].find((x) => x.name === name);
  return `${baseArt.host}${need(m?.art, name)}`;
};

const OFFICIAL_1_0 = 'https://www.pathofexile.com/forum/view-thread/4023062';
const OFFICIAL_055 = 'https://www.pathofexile.com/forum/view-thread/4000864';
const OFFICIAL_050 = 'https://www.pathofexile.com/forum/view-thread/3932540';

interface Head { readonly path: string; readonly title: string; readonly description: string; readonly ld: readonly object[] }
function head(h: Head): string {
  const url = `${SITE}${h.path}`;
  const ld = h.ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n    ');
  return `<!doctype html>
<!-- Written by src/craftingChanges/changes.test.ts (WRITE_CHANGES=1) from src/craftingChanges/: edit those, never this file. -->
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
    <link rel="stylesheet" href="/crafting-changes/changes.css?v=2" />
    ${ld}
  </head>
  <body>
    <header class="topnav"><div class="topnav-in">
      <a class="brand" href="/"><img src="/icon.svg" alt="" width="32" height="32" />PoE Crafting Solver</a>
      <nav aria-label="Site"><a href="/">Plan a craft</a><a href="/#library">Craft library</a><a href="/simulator/">Simulator</a><a href="/#waystones">Waystones</a><a href="/guides/">Guides</a><a href="/glossary/">Glossary</a></nav>
    </div></header>
`;
}

const FOOT = (report: boolean): string => `    <footer>This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Game art from the game's files via RePoE.
      <a href="/">Home</a> · ${report ? '<a href="https://discord.gg/WBUsuWnauW">Report a mistake</a> · ' : ''}<a href="/guides/">Guides</a> · <a href="/guide/">Guide</a> · <a href="/glossary/">Glossary</a> · <a href="/crafting-changes/">What changed for crafting</a></footer>
    <script src="/crafting-changes/changes.js?v=1" defer></script>
  </body>
</html>
`;

const crumbs = (items: readonly (readonly [string, string])[]): object => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});

// ---- Numbers read from the data -------------------------------------------------------------------------------

const SIDE: Record<'prefix' | 'suffix', string> = { prefix: 'Prefix', suffix: 'Suffix' };
const plus = (n: number): string => `+${n}`;
/** "Suffix, up to +6 (+7 for one type)": the general spell level mod and one element's. */
const spellLevels = (patch: 'old' | 'now', cls: string): string => {
  const all = top(patch, `${cls}/GlobalIncreaseSpellSkillGemLevelWeapon`);
  const one = top(patch, `${cls}/GlobalIncreaseFireSpellSkillGemLevelWeapon`);
  return `${SIDE[all.side]}, up to ${plus(all.peak[0]!)} (${plus(one.peak[0]!)} for one type)`;
};
const upTo = (patch: 'old' | 'now', id: string, unit: '%' | '+' = '%'): string => {
  const n = top(patch, id).peak[0]!;
  return unit === '+' ? `Up to ${plus(n)}` : `Up to ${n}%`;
};

type Cat = 'Caster' | 'Martial' | 'Armour' | 'Jewellery';
interface Row { readonly name: string; readonly cat: Cat; readonly before: string; readonly now: string; readonly dir: 'up' | 'dn' | '' }
const dir = (a: number, b: number): 'up' | 'dn' | '' => (b > a ? 'up' : b < a ? 'dn' : '');

/** The before / now table: the changes most players notice, each computed from both exports. */
export function tableRows(): readonly Row[] {
  const p = (patch: 'old' | 'now', id: string): number => top(patch, id).peak[0]!;
  const foci = (patch: 'old' | 'now'): string => {
    const t = top(patch, 'Foci/GlobalIncreaseSpellSkillGemLevel');
    return `${SIDE[t.side]}, ${t.peak[0]! === 1 && patch === 'now' ? '+1' : `up to ${plus(t.peak[0]!)}`}`;
  };
  return [
    { name: 'Spell levels on staves', cat: 'Caster', before: spellLevels('old', 'Staves'), now: spellLevels('now', 'Staves'), dir: dir(p('old', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon'), p('now', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon')) },
    { name: 'Spell levels on wands', cat: 'Caster', before: spellLevels('old', 'Wands'), now: spellLevels('now', 'Wands'), dir: dir(p('old', 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon'), p('now', 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon')) },
    { name: 'Spell levels on foci', cat: 'Caster', before: foci('old'), now: foci('now'), dir: dir(p('old', 'Foci/GlobalIncreaseSpellSkillGemLevel'), p('now', 'Foci/GlobalIncreaseSpellSkillGemLevel')) },
    { name: 'Spell damage on staves', cat: 'Caster', before: `Up to ${p('old', 'Staves/WeaponSpellDamage')}% increased`, now: `Up to ${p('now', 'Staves/StaffMoreSpellDamage')}% more`, dir: '' },
    { name: 'Spell damage on wands', cat: 'Caster', before: `Up to ${p('old', 'Wands/WeaponSpellDamage')}% increased`, now: `Up to ${p('now', 'Wands/WandMoreSpellDamage')}% more`, dir: '' },
    { name: 'Cast speed on wands', cat: 'Caster', before: upTo('old', 'Wands/IncreasedCastSpeed'), now: upTo('now', 'Wands/IncreasedCastSpeed'), dir: dir(p('old', 'Wands/IncreasedCastSpeed'), p('now', 'Wands/IncreasedCastSpeed')) },
    { name: 'Cast speed on staves', cat: 'Caster', before: upTo('old', 'Staves/IncreasedCastSpeed'), now: upTo('now', 'Staves/IncreasedCastSpeed'), dir: dir(p('old', 'Staves/IncreasedCastSpeed'), p('now', 'Staves/IncreasedCastSpeed')) },
    { name: 'Crit chance on swords and quarterstaves', cat: 'Martial', before: `Flat, up to +${p('old', 'OneHand_Swords/LocalBaseCriticalStrikeChance')}%`, now: `Up to ${p('now', 'OneHand_Swords/LocalCriticalStrikeChance')}% increased`, dir: '' },
    { name: 'Life on body armour', cat: 'Armour', before: upTo('old', 'Body_Armours_str/IncreasedLife', '+'), now: upTo('now', 'Body_Armours_str/IncreasedLife', '+'), dir: dir(p('old', 'Body_Armours_str/IncreasedLife'), p('now', 'Body_Armours_str/IncreasedLife')) },
    { name: 'Elemental or chaos damage on rings', cat: 'Jewellery', before: upTo('old', 'Rings/FireDamagePercentage'), now: upTo('now', 'Rings/FireDamagePercentage'), dir: dir(p('old', 'Rings/FireDamagePercentage'), p('now', 'Rings/FireDamagePercentage')) },
    { name: 'Spell damage on amulets', cat: 'Jewellery', before: upTo('old', 'Amulets/SpellDamage'), now: upTo('now', 'Amulets/SpellDamage'), dir: dir(p('old', 'Amulets/SpellDamage'), p('now', 'Amulets/SpellDamage')) },
  ];
}

// ---- The item picker ------------------------------------------------------------------------------------------

const a = (label: string): string => (/^[aeiou]/i.test(label) ? 'an' : 'a');
const badge = (l: Line): string => `<span class="badge ${l.side}">${SIDE[l.side]}</span>`;
const li = (l: Line): string => `<li>${badge(l)}${esc(l.text)}${l.was ? `<span class="was">was ${esc(l.was)}</span>` : ''}</li>`;
const list = (title: string, cls: string, ls: readonly Line[]): string => (ls.length ? `<div><h3 class="${cls}">${title} (${ls.length})</h3><ul>${ls.map(li).join('')}</ul></div>` : '');

function verdict(c: KindChanges): string {
  const parts = [
    c.higher.length && `${c.higher.length} roll higher`, c.lower.length && `${c.lower.length} roll lower`,
    c.moved.length && `${c.moved.length} changed another way`, c.added.length && `${c.added.length} new`, c.gone.length && `${c.gone.length} gone`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No modifier changed';
}

function kindPanel(c: KindChanges): string {
  const k = c.kind, low = k.label.toLowerCase();
  return `
        <div class="kind" id="item-${k.slug}">
          <h3 class="kind-h">${esc(k.label)}: what 1.0 changed</h3>
          <p class="verdict">${verdict(c)}. Best roll of each modifier.</p>
          <div class="lists">${list('<span class="up">▲</span> Rolls higher now', 'up', c.higher)}${list('<span class="dn">▼</span> Rolls lower now', 'dn', c.lower)}${list('Changed another way', '', c.moved)}${list('New modifiers', '', c.added)}${list('Can’t roll any more', '', c.gone)}</div>
          <div class="plan"><a class="btn" href="/">Plan ${a(low)} ${esc(low)} on 1.0</a><span class="fine">A plan saved before 2026-12-12 opens marked “old patch”.</span></div>
        </div>`;
}

function tile(c: KindChanges, href: string): string {
  return `<a class="tile" href="${href}"><img src="${esc(baseImg(c.kind.base))}" alt="" width="52" height="50" loading="lazy" /><span>${esc(c.kind.label)}</span><span class="n" aria-label="${countOf(c)} changed">${countOf(c)}</span></a>`;
}

function picker(all: readonly KindChanges[]): string {
  const groups = [...new Set(KINDS.map((k) => k.group))];
  const grp = groups.map((g) => `<div><div class="grp-h">${esc(g)}</div><div class="tiles">${all.filter((c) => c.kind.group === g).map((c) => tile(c, `#item-${c.kind.slug}`)).join('')}</div></div>`).join('');
  return `
      <section class="part picker" id="item">
        <h2>What are you crafting?</h2>
        <p>Pick your item to see every modifier 1.0 changed on it, read from the 1.0 game files. The number on each picture is how many changed. Ranges shown are the best tier’s roll.</p>
        <div class="groups">${grp}</div>
        <p class="pick-hint">Pick an item above. Its list of changes opens here.</p>${all.map(kindPanel).join('')}
      </section>`;
}

// ---- The 1.0 page ---------------------------------------------------------------------------------------------

const TOC: readonly (readonly [string, string])[] = [
  ['summary', '1.0 in 30 seconds'], ['item', 'Your item'], ['forgemarks', 'Forgemarks'], ['different', 'Modifiers that changed'],
  ['currency', 'Currency and orbs'], ['bases', 'Bases and item types'], ['runes', 'Runes'], ['jewels', 'Jewels'], ['use', 'Plan your next craft'],
];

export function patch10Page(): string {
  const all = KINDS.map(changesFor);
  const rows = tableRows();
  const jewel = all.find((c) => c.kind.slug === 'jewel')!;
  const jChanged = jewel.higher.length + jewel.lower.length + jewel.moved.length;
  const staff = { old: top('old', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon').peak[0]!, now: top('now', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon').peak[0]! };
  const cats: readonly Cat[] = ['Caster', 'Martial', 'Armour', 'Jewellery'];
  const path = '/crafting-changes/1-0/';
  const title = 'What changed for crafting in PoE2 1.0 – PoE Crafting Solver';
  const description = 'Every crafting change in Path of Exile 2 1.0 (Conquerors of Wraeclast): Forgemarks and Bloodmarks, the Fracturing Orb rule, and every modifier that rolls higher, lower, new or gone on your item, read from the game files.';
  const article = {
    '@context': 'https://schema.org', '@type': 'Article', headline: 'What changed for crafting in PoE2 1.0', description,
    dateModified: UPDATED, mainEntityOfPage: `${SITE}${path}`, image: `${SITE}/og.jpg?v=3`,
    author: { '@type': 'Organization', name: 'PoE Crafting Solver', url: `${SITE}/` },
    publisher: { '@type': 'Organization', name: 'PoE Crafting Solver', url: `${SITE}/` },
  };
  const fm = markImg('Crimson Iron');
  const LIFE = rollText('Body_Armours_str/IncreasedLife', 1), FIRE = rollText('Body_Armours_str/FireResistance', 1), STR = rollText('Body_Armours_str/Strength', 3), COLD = rollText('Body_Armours_str/ColdResistance', 2);

  return `${head({ path, title, description, ld: [article, crumbs([['Home', '/'], ['What changed for crafting', '/crafting-changes/'], ['Patch 1.0', path]])] })}    <div class="layout">
    <aside class="toc" aria-label="On this page"><div class="toc-in"><div class="toc-h">On this page</div>${TOC.map(([id, t]) => `<a href="#${id}"${id === 'item' ? ' class="gold"' : ''}>${esc(t)}</a>`).join('')}<a href="/crafting-changes/" class="back">← All patches</a></div></aside>
    <main class="main">
      <nav aria-label="Breadcrumb" class="crumbs"><a href="/">Home</a> › <a href="/crafting-changes/">What changed for crafting</a> › Patch 1.0</nav>
      <div class="hero">
        <div class="hero-art" aria-hidden="true"><img src="${esc(fm)}" alt="" /><img src="${esc(orbImg('Fracturing Orb'))}" alt="" /><img src="${esc(markImg('Bloodvial of Komaki'))}" alt="" /></div>
        <h1>What changed for crafting in PoE2 1.0</h1>
        <div class="meta"><span class="league">Conquerors of Wraeclast</span><span class="tag">1.0.0</span><span>Released 2026-12-11</span><span>Numbers from the 1.0 game data, patch 1.0.1 included</span></div>
        <div class="meta-links"><a href="${OFFICIAL_1_0}">Official patch notes&nbsp;→</a><a href="https://discord.gg/WBUsuWnauW">Report a mistake</a></div>
        <a class="btn" href="/">Plan a craft on 1.0</a>
      </div>
      <p class="lede">Path of Exile 2 left Early Access with 1.0. These are the changes that affect how you craft. Our planner, guides and library already use them.</p>
      <nav aria-label="Jump to" class="chips">${TOC.slice(0, 8).map(([id, t]) => `<a class="jump${id === 'item' ? ' gold' : ''}" href="#${id}">${esc(t)}</a>`).join('')}</nav>

      <section class="part" id="summary">
        <h2>1.0 in 30 seconds</h2>
        <div class="sum">
          <a class="sum-card" href="#forgemarks"><span class="pill">New</span><img src="${esc(fm)}" alt="" width="52" height="52" /><b>Forgemarks</b>Mark a modifier you don’t want; reforging turns it into a random fractured one.</a>
          <a class="sum-card" href="#different"><span class="pill dn">Rolls lower</span><img src="${esc(baseImg('Crystal Focus'))}" alt="" width="52" height="52" /><b>Caster weapons</b>Spell levels moved to prefixes and roll lower: staves +${staff.old} → +${staff.now}.</a>
          <a class="sum-card" href="#currency"><span class="pill">Rule change</span><img src="${esc(orbImg('Fracturing Orb'))}" alt="" width="52" height="52" /><b>Fracturing Orb</b>Needs four modifiers it can fracture. Desecrated ones don’t count.</a>
        </div>
      </section>
${picker(all)}

      <section class="part" id="forgemarks">
        <h2>Forgemarks: swap a mod you don’t want</h2>
        <p>The biggest addition. A Forgemark marks one modifier. Reforge the item at the bench and each mark becomes a random modifier from the item’s own pool, fractured so nothing can change it. <a href="/guides/fracturing/">How Forgemarks work&nbsp;→</a></p>
        <ol class="marks">
          <li class="mc"><div class="mc-head">Body armour</div><div class="mc-body"><img src="${esc(baseImg('Full Plate'))}" alt="" /><ul><li class="p">${esc(LIFE)}</li><li class="s">${esc(FIRE)}</li><li class="bad">${esc(STR)} <span class="badtag">bad mod</span></li></ul></div><div class="mc-foot"><b>1. You have one bad mod</b><div>Everything else is what you wanted.</div></div></li>
          <li class="mc"><div class="mc-head">Body armour</div><div class="mc-body"><img src="${esc(baseImg('Full Plate'))}" alt="" /><ul><li class="p">${esc(LIFE)}</li><li class="s">${esc(FIRE)}</li><li class="mark"><img src="${esc(fm)}" alt="" />Forgemark</li></ul></div><div class="mc-foot"><b>2. Forgemark it</b><div>Put the mark on the mod you want gone.</div></div></li>
          <li class="mc"><div class="mc-head">Body armour</div><div class="mc-body"><img src="${esc(baseImg('Full Plate'))}" alt="" /><ul><li class="p">${esc(LIFE)}</li><li class="s">${esc(FIRE)}</li><li class="f">${esc(COLD)}</li></ul></div><div class="mc-foot"><b>3. Reforge</b><div>The mark turns into a random mod, fractured, so it shows in gold and can’t change.</div></div></li>
        </ol>
        <ul class="bl">
          <li><b>Bloodmarks</b> (the Bloodvials) mark one suffix. When you reforge, it becomes a Bloodforged modifier that nothing else in crafting gives.</li>
          <li>Our planner weighs Forgemarks and Bloodmarks as moves of their own. Fracturing and Forgemarks are off for a new craft; switch them on in the craft’s options.</li>
        </ul>
      </section>

      <section class="part" id="different">
        <h2>Modifiers that changed</h2>
        <p>The changes most players will notice. Best roll before 1.0, and now.</p>
        <div role="group" aria-label="Show changes for" class="filt"><span class="filt-l">Show</span><button type="button" class="fchip" data-filter="All" aria-pressed="true">All <span class="c">${rows.length}</span></button>${cats.map((c) => `<button type="button" class="fchip" data-filter="${c}" aria-pressed="false">${c} <span class="c">${rows.filter((r) => r.cat === c).length}</span></button>`).join('')}</div>
        <div class="tbl">
          <div class="trow head"><span>Modifier</span><span>Before</span><span>Now</span></div>
${rows.map((r) => `          <div class="trow" data-cat="${r.cat}"><b>${esc(r.name)}</b><span class="was">${esc(r.before)}</span><span>${esc(r.now)}${r.dir ? ` <span class="mk nw ${r.dir}">${r.dir === 'up' ? '▲ higher' : '▼ lower'}</span>` : ''}</span></div>`).join('\n')}
        </div>
        <p style="margin-top:14px"><b style="color:var(--rare)">Casters feel this most.</b> Spell levels moved from suffixes to prefixes on wands, staves and foci, so they now share the prefix slots with spell damage, which became “% more”.</p>
      </section>

      <section class="part" id="currency">
        <h2>Currency and orbs</h2>
        <ul class="bl">
          <li><b>Fracturing Orb</b> now needs at least four modifiers it can fracture. Desecrated modifiers don’t count, and it never locks one.</li>
          <li><b>Omens of Chaotic Rarity, Quantity, Monsters and Effectiveness</b> no longer drop. Our <a href="/#waystones">waystone guide</a> works without them.</li>
          <li><b>Quality</b> stops at 50% on any item.</li>
        </ul>
      </section>

      <section class="part" id="bases">
        <h2>Bases and item types</h2>
        <ul class="bl">
          <li><b>New to craft:</b> one- and two-hand swords, daggers and traps. Nobody publishes the roll weights of swords and traps yet, so costs on those are marked as estimates. <a href="/">Plan one&nbsp;→</a></li>
          <li>Every base’s modifier list on this site was checked against the 1.0 game files on 2026-12-17.</li>
        </ul>
      </section>

      <section class="part" id="runes">
        <h2>Runes</h2>
        <p>Many rune values changed in 1.0. Our game data doesn’t carry rune numbers, so we don’t print them here: the <a href="${OFFICIAL_1_0}">official patch notes</a> have the full list.</p>
      </section>

      <section class="part" id="jewels">
        <h2>Jewels</h2>
        <ul class="bl">
          <li>${countOf(jewel)} jewel modifiers changed: ${jChanged} roll different numbers, ${jewel.added.length} are new and ${jewel.gone.length} are gone. <a href="#item-jewel" class="nw">See them all&nbsp;→</a></li>
        </ul>
      </section>

      <section class="part" id="outside">
        <h2>Outside crafting</h2>
        <p>1.0 also finishes the campaign and adds new classes. None of that changes how crafting works. The <a href="${OFFICIAL_1_0}">official patch notes</a> have it all.</p>
      </section>

      <section class="part end" id="use" style="padding-top:26px;border-top:1px solid var(--line-2)">
        <h2>Plan your next craft</h2>
        <p>Pick an item and the modifiers you want. The plan uses 1.0 rules and today’s prices.</p>
        <p class="fine">Modifier numbers on this page come from the 1.0 game files (RePoE export, client 1.0.0.5.2), compared with the last 0.5.5 export. Rule wording follows what our planner enforces; for anything else, the official patch notes are the final word.</p>
        <div class="row-btns"><a href="/" class="btn">Plan a craft on 1.0</a><a href="/crafting-changes/#p055" class="btn2">What changed in 0.5.5</a><a href="/crafting-changes/" class="btn2">All patches</a></div>
      </section>
    </main>
    </div>
    <a href="/" class="phone-bar">Plan a craft on 1.0</a>
${FOOT(true)}`;
}

// ---- The patch list -------------------------------------------------------------------------------------------

const bigRow = (k: string, t: string, more?: readonly [string, string]): string =>
  `<li><span class="big-k">${esc(k)}</span><span class="big-t">${t}</span>${more ? `<a href="${more[0]}" class="more" aria-label="Details on ${esc(more[1])}">Details&nbsp;→</a>` : '<span></span>'}</li>`;

export function hubPage(): string {
  const all = KINDS.map(changesFor);
  const featured = ['amulet', 'ring', 'body', 'gloves', 'wand', 'staff', 'quarterstaff', 'jewel'];
  const staff = { old: top('old', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon').peak[0]!, now: top('now', 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon').peak[0]! };
  const life = { old: top('old', 'Body_Armours_str/IncreasedLife').peak[0]!, now: top('now', 'Body_Armours_str/IncreasedLife').peak[0]! };
  const jewel = all.find((c) => c.kind.slug === 'jewel')!;
  const path = '/crafting-changes/';
  const title = 'What changed for crafting in Path of Exile 2 – PoE Crafting Solver';
  const description = 'The crafting changes in each Path of Exile 2 patch, newest first: 1.0’s Forgemarks and every modifier that changed on your item, then 0.5.5 and 0.5.0, with links to the official patch notes.';
  const P = '/crafting-changes/1-0/';
  return `${head({ path, title, description, ld: [crumbs([['Home', '/'], ['What changed for crafting', path]])] })}    <main class="hub">
      <h1>What changed for crafting in Path of Exile 2</h1>
      <nav class="tabs" aria-label="Changes"><a href="#game" data-tab="game" aria-current="page">Game crafting changes</a><a href="#site" data-tab="site">Our site changelog</a></nav>
      <div class="hub-tab" id="game">
        <div class="hub-intro"><p style="margin:0">Crafting changes only, picked from the official patch notes. Newest first.</p><nav class="vchips" aria-label="Patches"><a class="vchip" href="#p10">1.0</a><a class="vchip" href="#p055">0.5.5</a><a class="vchip" href="#p050">0.5.0</a></nav></div>
        <p class="note">Our planner uses <b>1.0</b> game data since 2026-12-12. A plan saved before then opens marked “old patch”.</p>

        <article class="pc newest" id="p10">
          <div class="pc-head"><h2>Conquerors of Wraeclast</h2><span class="tag">1.0.0</span><span class="date">2026-12-11</span><span class="pill new">Newest</span><a class="notes" href="${OFFICIAL_1_0}">Official patch notes&nbsp;→</a></div>
          <div class="pc-body">
            <div class="mini"><div class="grp-h" style="margin-top:0">What are you crafting? <span style="text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted)">The number is how many modifiers changed.</span></div>
              <div class="tiles">${featured.map((s) => tile(all.find((c) => c.kind.slug === s)!, `${P}#item-${s}`)).join('')}<a class="tile all" href="${P}#item"><span>${KINDS.length}</span><span>See all items&nbsp;→</span></a></div></div>
            <div class="big-h">The big changes</div>
            <ul class="big">
              ${bigRow('Forgemarks', '<b>New:</b> mark a modifier you don’t want, reforge the item, and the mark becomes a random fractured modifier. Bloodmarks turn one suffix into a Bloodforged modifier.', [`${P}#forgemarks`, '1.0 Forgemarks'])}
              ${bigRow('Currency and orbs', 'The Fracturing Orb now needs four modifiers it can fracture. Chaotic omens no longer drop. Quality stops at 50%.', [`${P}#currency`, '1.0 currency and orbs'])}
              ${bigRow('Modifiers that changed', `Spell levels on staves, wands and foci moved to prefixes and roll lower: staves <span class="was">+${staff.old}</span> → <b>+${staff.now}</b>. Body armour life <span class="was">${life.old}</span> → <b>${life.now}</b>.`, [`${P}#different`, '1.0 modifiers that changed'])}
              ${bigRow('Bases and item types', 'Swords, daggers and traps are new to craft.', [`${P}#bases`, '1.0 bases and item types'])}
              ${bigRow('Jewels', `${countOf(jewel)} jewel modifiers changed: ${jewel.added.length} new, ${jewel.gone.length} gone.`, [`${P}#jewels`, '1.0 jewels'])}
            </ul>
            <a class="btn" href="${P}">Read every 1.0 change</a>
          </div>
        </article>

        <article class="pc" id="p055">
          <div class="pc-head"><h2>Forbidden Rites</h2><span class="tag">0.5.5</span><a class="notes" href="${OFFICIAL_055}">Official patch notes&nbsp;→</a></div>
          <div class="pc-body">
            <ul class="big">
              ${bigRow('Currency and orbs', 'No change to how crafting currency, omens, essences, desecration or fracturing work.')}
              ${bigRow('Where currency drops', 'Ritual encounters in campaign zones give currency for crafting gear while you level. The Trial of Chaos rewards only currency and Soul Cores.')}
              ${bigRow('Thaumaturgic Flux', 'Using one now shows the skill gem’s values before and after.')}
            </ul>
            <a class="btn2" href="${OFFICIAL_055}">Read every 0.5.5 change</a>
          </div>
        </article>

        <article class="pc" id="p050">
          <div class="pc-head"><h2>Return of the Ancients</h2><span class="tag">0.5.0</span><a class="notes" href="${OFFICIAL_050}">Official patch notes&nbsp;→</a></div>
          <div class="pc-body">
            <ul class="big">
              ${bigRow('Currency and orbs', 'Greater Orbs of Transmutation and Augmentation add modifiers of level <span class="was">55</span> → <b>44</b>+. New Alloys replace a modifier much like Perfect Essences, and Fluxes change resistances from one element to another. The Omen of Recombination was removed.')}
              ${bigRow('Omens', 'Omens of Chaotic Rarity, Quantity and Monsters keep their kind of waystone modifier off instead of guaranteeing it; the new Omen of Chaotic Effectiveness does the same for monster effectiveness.')}
              ${bigRow('Drops', 'Greater and Perfect currency drops less often, Orbs of Transmutation and Augmentation are much rarer, and Divine Orbs drop more often.')}
              ${bigRow('Other', 'Desecrated modifiers that grant instant Leech can no longer roll. Catalysts come from the Genesis Tree, which also grows new ring, amulet and belt bases. Liquid Emotions can add modifiers to jewels.')}
            </ul>
            <a class="btn2" href="${OFFICIAL_050}">Read every 0.5.0 change</a>
          </div>
        </article>
      </div>

      <div class="hub-tab" id="site">
        <h2>Our site changelog</h2>
        <ul class="log">
          <li><time datetime="2026-12-21">2026-12-21</time>Crafting guides with moving pictures, and this page for 1.0.</li>
          <li><time datetime="2026-12-17">2026-12-17</time>Every base’s modifier list checked against the 1.0 game files.</li>
          <li><time datetime="2026-12-12">2026-12-12</time>Plans moved to 1.0 game data; the craft library started over, and older plans open marked “old patch”.</li>
          <li><time datetime="2026-12-02">2026-12-02</time>Game data checked against the 0.5.5 game files and matched them.</li>
        </ul>
      </div>
    </main>
${FOOT(false)}`;
}
