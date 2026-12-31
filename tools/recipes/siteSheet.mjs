// The price sheet a copy of the site shows today, read off the site itself: what a plan's steps do not hold (the item's
// runes, quality and Perfect Flux, src/lib/finishItems.ts) is priced from it when a library cost is recorded. The
// repository's own prices.json can be weeks behind the server's.

/** The price file's name, in one of the scripts the home page loads (vite names it by its content). */
const NAME = /\bprices-[\w-]+\.json\b/;

/** `site`'s prices by currency. Throws where they can't be read: a cost without them would leave the quality out unsaid. */
export async function siteSheet(site, get = fetch) {
  const origin = new URL(site).origin;
  const text = async (path) => {
    const res = await get(new URL(path, `${origin}/`));
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return res.text();
  };
  const home = await text('/');
  for (const [, script] of home.matchAll(/(?:src|href)="([^"]+\.js)"/g)) {
    const name = NAME.exec(await text(script))?.[0];
    if (!name) continue;
    const { prices } = JSON.parse(await text(`/static/json/${name}`));
    if (prices && typeof prices === 'object' && prices.divine > 0) return prices;
  }
  throw new Error(`No price sheet found on ${origin}.`);
}
