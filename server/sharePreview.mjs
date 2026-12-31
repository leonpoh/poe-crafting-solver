// The link preview of a shared craft (the maintainer's call, 2026-12-01). Chat apps and Reddit read a link's
// preview from the page's head and never run its script, so a pasted plan link (`/?c=…&p=<id>`) showed only the
// site's own card. For such a link Caddy hands the page to this server, which serves the built page with the
// head's title and description naming that craft: its base and its cost.
//
// Everything in the preview comes from the SAVED plan this server stores (server/shares.mjs), never from the
// link's own text: anyone can write a link. The base's name is shown only when it is a base the game data names
// (data/simple/base_art.json), the cost only as the plan adds up (tools/recipes/fillCore.mjs `planCost`, as the
// recipe library prices a saved plan), with its bound's words. Anything that can't be read keeps the page's own
// head. A plan too big to read quickly keeps it too: a crawler is never a reason to unzip a huge plan.
import { planCost } from '../tools/recipes/fillCore.mjs';
import { formatBoundedCost } from '../src/lib/currency.ts';
import baseArt from '../data/simple/base_art.json' with { type: 'json' };

const BASE_NAMES = new Set(Object.keys(baseArt.art ?? {}));

/** The largest stored plan (gzipped bytes) read for a preview. */
export const MAX_PREVIEW_GZ = 8 * 1024 * 1024;

/** The site's name, as the page shows it (src/simple/Pitch.tsx `SITE_NAME`). */
const SITE = 'PoE Crafting Solver';

/** A price day as the page writes one (`2026-11-24`); anything else in a saved plan's `asOf` is not shown. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The craft's base name and its number of targets, read from the plan's craft (src/simple/share.ts); never throws. */
function craftFacts(craft) {
  try {
    if (typeof craft !== 'string' || craft.length > 20_000) return { base: null, mods: 0 };
    const w = JSON.parse(Buffer.from(craft, 'base64url').toString('utf8'));
    const base = typeof w?.n === 'string' && BASE_NAMES.has(w.n) ? w.n : null;
    // A craft by the mods the player does NOT want (`av`) names only some of what the item ends with: no count.
    const mods = Array.isArray(w?.t) && !w.av ? Math.min(w.t.length, 24) : 0;
    return { base, mods };
  } catch { return { base: null, mods: 0 }; }
}

/**
 * A saved plan's preview: `{ title, description }`, or null when the plan can't be priced. The cost is the craft's
 * at the prices it was shared with, in divine, the white base left out (as the recipe library gives it). `sheet`: today's
 * prices, for the item's runes, quality and Perfect Flux, which no step holds: left out until 2026-12-30.
 */
export function previewOf(plan, sheet = undefined) {
  let cost;
  try { cost = planCost(plan, sheet); } catch { return null; }
  if (!Number.isFinite(cost.cost) || !(cost.divine > 0)) return null;
  const { base, mods } = craftFacts(cost.craft);
  const n = formatBoundedCost(cost.bound, cost.cost, undefined, { key: 'divine', label: 'div', perExalt: cost.divine });
  const words = n.startsWith('≤ ') ? `at most ${n.slice(2)}` : n.startsWith('≥ ') ? `at least ${n.slice(2)}` : `about ${n}`;
  const title = `${base ?? 'A shared craft'}: ${words} | ${SITE}`;
  const parts = [
    mods > 0 ? `${mods} ${mods === 1 ? 'mod' : 'mods'}` : null,
    'every step with its odds',
    DAY.test(cost.pricesOf ?? '') ? `poe.ninja prices of ${cost.pricesOf}, white base left out` : 'white base left out',
  ].filter(Boolean);
  return { title, description: `${parts.join(' · ')}.` };
}

/**
 * The page's HTML with the preview in its head: the <title>, and the Open Graph and Twitter title and description
 * replaced (or added when the page has none). The rest of the page is untouched. The text goes in through a function,
 * never as a replacement string, where String.replace would read a "$`" or "$'" in a saved plan as the page itself.
 */
export function withPreview(html, p) {
  if (!p) return html;
  const t = escape(p.title);
  const d = escape(p.description);
  let out = html.replace(/<title>[^<]*<\/title>/, () => `<title>${t}</title>`);
  out = out.replace(/\s*<meta\s+(?:property|name)="(?:og:title|og:description|twitter:title|twitter:description)"[^>]*>/g, '');
  const tags = [
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta name="twitter:title" content="${t}" />`,
    `<meta name="twitter:description" content="${d}" />`,
  ].join('\n    ');
  return out.replace('</head>', () => `    ${tags}\n  </head>`);
}

/**
 * The page for a shared plan's link: `sizeOf(id)` the stored plan's gzipped bytes (or null), `withPlan(id, use)` what
 * `use` says of the plan itself.
 * Previews are kept (`memo`, a few hundred at most), so a link posted in a busy channel is read once.
 */
export function sharePages({ page, sizeOf, withPlan, sheet = () => undefined, memo = new Map(), max = 500 }) {
  return async function pageFor(id) {
    if (memo.has(id)) return withPreview(page(), memo.get(id));
    let p = null;
    try {
      const size = await sizeOf(id);
      if (size !== null && size <= MAX_PREVIEW_GZ) p = await withPlan(id, (plan) => (plan ? previewOf(plan, sheet()) : null));
    } catch { p = null; }
    if (p) {
      if (memo.size >= max) memo.delete(memo.keys().next().value);
      memo.set(id, p);
    }
    return withPreview(page(), p);
  };
}
