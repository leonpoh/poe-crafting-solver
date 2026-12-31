// Each language's own copy of the home page (2026-12-07). The page is one file and React draws it in the visit's
// language, but a search engine reads the head and the text before the script runs: with one English page, a search
// in German or Korean had nothing in its language to find. The build (vite.config.ts) writes one copy per language
// from the built simple.html, deploy/Caddyfile serves it at /?lang=<code>, and every copy lists all of them
// (hreflang, in simple.html). Only the head's words and the short text React replaces change; the app is the same.
import { LANGS, type Catalog, type Lang } from './i18n.ts';

export const SITE_URL = 'https://poecraftingsolver.com/';
const SITE = 'PoE Crafting Solver';

/** The address of the home page in `lang`: the bare site for English, else `?lang=<code>`. */
export const langUrl = (lang: Lang): string => (lang === 'en' ? SITE_URL : `${SITE_URL}?lang=${lang}`);

/** The languages that get a copy of their own (English is simple.html itself). */
export const PAGE_LANGS: readonly Lang[] = LANGS.map((l) => l.code).filter((c) => c !== 'en');

const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The built home page in `lang`; throws when the page no longer has a part it rewrites, so the build fails loudly. */
export function langPage(html: string, lang: Lang, catalog: Catalog, english: Catalog): string {
  const t = (k: string): string => {
    const v = catalog[k] ?? english[k];
    if (typeof v !== 'string') throw new Error(`langPage: no "${k}" in the ${lang} or English catalog`);
    return v;
  };
  const title = escape(`${SITE} – ${t('head.title')}`);
  const lede = escape(t('head.lede'));
  const url = escape(langUrl(lang));
  let out = html;
  const swap = (re: RegExp, to: string, what: string): void => {
    if (!re.test(out)) throw new Error(`langPage: simple.html has no ${what}`);
    out = out.replace(re, () => to);
  };
  swap(/<html lang="en">/, `<html lang="${lang}">`, '<html lang="en">');
  swap(/<title>[^<]*<\/title>/, `<title>${title}</title>`, '<title>');
  swap(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${lede}" />`, 'meta description');
  swap(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`, 'canonical link');
  for (const [key, value] of [['og:url', url], ['og:title', title], ['og:description', lede],
    ['twitter:url', url], ['twitter:title', title], ['twitter:description', lede]] as const) {
    const attr = key.startsWith('og:') ? 'property' : 'name';
    swap(new RegExp(`<meta ${attr}="${key}" content="[^"]*" />`), `<meta ${attr}="${key}" content="${value}" />`, key);
  }
  const link = (href: string, key: string): string => `<a href="${href}" style="color:#ecd27e">${escape(t(key))}</a>`;
  swap(/<!--prerender-->[\s\S]*<!--\/prerender-->/, `<!--prerender-->
      <main style="max-width:44rem;margin:0 auto;padding:3rem 1rem;font-family:system-ui,sans-serif;color:#ece4d2;background:#100e0b">
        <h1 style="font-size:1.6rem;margin:0 0 .75rem;color:#ecd27e">${escape(t('head.title'))}</h1>
        <p style="line-height:1.6;margin:0 0 1rem">${lede}</p>
        <p style="line-height:1.6;margin:1rem 0 0">
          ${link('/guide/', 'foot.guide')} · ${link('/glossary/', 'foot.glossary')} · ${link('/crafting-changes/', 'foot.changes')} · ${link('/privacy/', 'foot.privacy')}
        </p>
      </main>
      <!--/prerender-->`, 'prerender block');
  return out;
}
