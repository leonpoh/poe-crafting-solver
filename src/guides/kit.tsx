// The parts every crafting guide page (public/guides/) is built from: modifier lines read from the game data the site
// ships, item boxes drawn by the site's own ItemCard, and the animated demos that public/guides/guides.js plays.
// The pages are plain HTML written by guides.test.tsx (`WRITE_GUIDES=1`), so they read without JavaScript and search
// engines index them; the test fails while a committed page differs from what this code draws.
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { rollLabel } from '../lib/engineMap.ts';
import { namedTemplate } from '../lib/modTemplate.ts';
import { gameTier } from '../lib/gameTier.ts';
import { I18nProvider } from '../simple/I18n.tsx';
import { ItemCard, type CardItem, type CardLine } from '../simple/ItemCard.tsx';
import { baseArtUrl, currencyArtUrl } from '../simple/art.ts';
import baseArt from '../../data/simple/base_art.json';
import forgemarks from '../../data/reforge/forgemarks.json';

let patch: PatchData | undefined;
const data = (): PatchData => (patch ??= loadShippedPatch('data/patches/0.5.0'));

const fmt = (n: number): string => String(n);
const range = (r: readonly number[]): string => {
  const said = rollLabel(r);
  return said.includes('–') ? `(${said})` : said;
};

/**
 * One modifier line as the game prints it, read from the shipped data: `id` its data id ("Amulets/ColdResistance"),
 * `tier` 1 = best (for an essence mod, its essence level, 1 = Greater). `rolled` prints these numbers instead of the
 * tier's ranges, and each must sit inside its range. Throws on an id or tier the data does not have.
 */
export function mod(id: string, tier: number, rolled?: readonly number[]): CardLine {
  const m = data().mods.get(id);
  if (!m) throw new Error(`guides: no mod ${id}`);
  const t = m.tiers[m.tiers.length - tier];
  if (!t) throw new Error(`guides: ${id} has no tier ${tier}`);
  let i = 0;
  const text = namedTemplate(m.text ?? '', t.ranges.length).replace(/#/g, () => {
    const r = t.ranges[i]!;
    const v = rolled?.[i];
    i += 1;
    if (v === undefined) return range(r);
    if (v < Math.min(r[0]!, r[1]!) || v > Math.max(r[0]!, r[1]!)) throw new Error(`guides: ${id} T${tier} cannot roll ${v}`);
    return fmt(v);
  });
  const desecrated = m.source === 'desecrated';
  const side = m.type === 'prefix' || m.type === 'suffix' ? m.type : undefined;
  return {
    lines: text.split('\n'),
    ...(side ? { side } : {}),
    ...(desecrated ? { desecrated: true } : { tier: gameTier(data(), id, tier) }),
  };
}

/** A mod's words with # for its numbers, as the data has them (several lines joined by ", "). */
export const modText = (id: string): string => {
  const m = data().mods.get(id);
  return namedTemplate(m?.text ?? '', m?.tiers[0]?.ranges.length ?? 0).replace(/\n/g, ', ');
};

/** The item level a tier first rolls at, for captions that name it. */
export const modLevel = (id: string, tier: number): number => {
  const m = data().mods.get(id);
  const t = m?.tiers[m.tiers.length - tier];
  if (!t) throw new Error(`guides: no ${id} T${tier}`);
  return t.ilvl;
};

export const fractured = (l: CardLine): CardLine => ({ ...l, fractured: true });

/** A currency's picture by its game name; throws when the site has none. */
export function orbArt(name: string): string {
  const mark = forgemarks.forgemarks.find((f) => f.name === name);
  const url = mark ? `${baseArt.host}${mark.art}` : currencyArtUrl(name);
  if (!url) throw new Error(`guides: no picture for ${name}`);
  return url;
}

export interface ItemSpec {
  readonly rarity: CardItem['rarity'];
  readonly base: string;
  readonly lines: readonly CardLine[];
  /** Prefix and suffix room: 1 + 1 for Magic, 3 + 3 for Rare unless given. False draws no slot line. */
  readonly room?: readonly [number, number] | false;
}

export function item(spec: ItemSpec): CardItem {
  const art = baseArtUrl(spec.base);
  const room = spec.room ?? (spec.rarity === 'magic' ? [1, 1] : spec.rarity === 'rare' ? [3, 3] : false);
  const count = (s: 'prefix' | 'suffix'): number => spec.lines.filter((l) => l.side === s && (l.kind ?? 'explicit') === 'explicit').length;
  return {
    rarity: spec.rarity,
    base: spec.base,
    lines: spec.lines,
    ...(art ? { art } : {}),
    ...(room ? { slots: { prefixes: count('prefix'), maxPrefixes: room[0], suffixes: count('suffix'), maxSuffixes: room[1] } } : {}),
  };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The item box's HTML, as the site draws it, with the lines that hold `marks` tagged for the player: `new` lines
 *  light up when the step lands, the `target` line is the one the spin stops on. Throws when a mark matches no line. */
export function cardHtml(c: CardItem, marks: readonly { readonly text: string; readonly cls: 'g-new' | 'g-target' }[] = []): string {
  let html = renderToStaticMarkup(<I18nProvider initial="en"><ItemCard item={c} /></I18nProvider>);
  for (const m of marks) {
    const at = html.indexOf(esc(m.text));
    if (at < 0) throw new Error(`guides: no line "${m.text}" on ${c.base}`);
    const li = html.lastIndexOf('<li class="ic-mod', at);
    if (li < 0) throw new Error(`guides: "${m.text}" is not a modifier line`);
    html = `${html.slice(0, li)}<li class="${m.cls} ic-mod${html.slice(li + '<li class="ic-mod'.length)}`;
  }
  return html;
}

export interface Frame {
  /** The currency (and omens) used in this step, by game name. */
  readonly use?: readonly string[];
  /** What the step does, in one or two plain sentences. */
  readonly say: string;
  /** The item after the step. */
  readonly card: CardItem;
  /** Lines (by their words) that the step added: they light up. */
  readonly added?: readonly string[];
  /** A step that removes or locks one line: the item before, the line it lands on, and how the spin finds it
   *  (`random` cycles the lines first; `direct` goes straight to it, for a rule that picks the line). */
  readonly hit?: { readonly before: CardItem; readonly line: string; readonly how: 'strike' | 'lock'; readonly pick: 'random' | 'direct' };
  /** The item before the step, shown while the currency flies in (a step with no `hit`). */
  readonly from?: CardItem;
  /** A short label on the step's button in a pick-one demo. */
  readonly label?: string;
  /** A badge over the item box ("Preview"). */
  readonly badge?: string;
  /** Extra HTML drawn under the box (the Well of Souls' three offers). */
  readonly extra?: string;
}

export interface Demo {
  readonly title: string;
  /** `play` steps through the frames in a loop; `pick` shows one frame per button. */
  readonly mode: 'play' | 'pick';
  readonly frames: readonly Frame[];
  /** The question over the buttons of a pick-one demo. */
  readonly ask?: string;
}

const orbsHtml = (use: readonly string[] | undefined): string =>
  !use || use.length === 0 ? '<div class="g-use g-use-none" aria-hidden="true"></div>'
    : `<div class="g-use">${use.map((n) => `<figure class="g-orb"><img src="${esc(orbArt(n))}" alt="" width="64" height="64" loading="lazy" /><figcaption>${esc(n)}</figcaption></figure>`).join('<span class="g-plus" aria-hidden="true">+</span>')}</div>`;

/** A demo's HTML. Without JavaScript every step shows, one under the other, with its result. */
export function demoHtml(d: Demo): string {
  const frames = d.frames.map((f0, i) => {
    // In a play demo a step shows the item as the step before left it while its currency flies in.
    const prev = d.mode === 'play' && i > 0 ? d.frames[i - 1]!.card : undefined;
    const f: Frame = !f0.hit && !f0.from && prev && f0.use ? { ...f0, from: prev } : f0;
    const after = cardHtml(f.card, (f.added ?? []).map((text) => ({ text, cls: 'g-new' as const })));
    const before = f.hit ? `<div class="g-before" data-hit="${f.hit.how}" data-pick="${f.hit.pick}">${cardHtml(f.hit.before, [{ text: f.hit.line, cls: 'g-target' }])}</div>`
      : f.from ? `<div class="g-before">${cardHtml(f.from)}</div>` : '';
    return `<li class="g-frame"${f.label ? ` data-label="${esc(f.label)}"` : ''}><div class="g-step"><span class="g-n">${i + 1}</span>${orbsHtml(f.use)}<p class="g-say">${f.say}</p></div>`
      + `<div class="g-box">${f.badge ? `<span class="g-badge">${esc(f.badge)}</span>` : ''}${before}<div class="g-after">${after}</div>${f.extra ?? ''}</div></li>`;
  }).join('');
  return `<section class="g-demo" data-mode="${d.mode}" aria-label="${esc(d.title)}"><div class="g-demo-head"><h2>${esc(d.title)}</h2></div>`
    + `${d.ask ? `<p class="g-ask">${esc(d.ask)}</p>` : ''}<ol class="g-frames">${frames}</ol></section>`;
}

export interface Guide {
  readonly slug: string;
  /** The page title, which search results show. */
  readonly title: string;
  readonly description: string;
  readonly h1: string;
  readonly lede: string;
  readonly minutes: number;
  /** The currency whose picture stands for the guide on the list. */
  readonly icon: string;
  /** One line on the list page. */
  readonly blurb: string;
  readonly body: () => string;
}

/** A block of prose written as JSX, to HTML. */
export const prose = (node: ReactNode): string => renderToStaticMarkup(<>{node}</>);
