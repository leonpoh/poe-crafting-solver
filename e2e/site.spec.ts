import { test, expect, chromium, type Browser, type BrowserContext, type ConsoleMessage, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { tryExample } from './examples.ts';

/**
 * THE WHOLE SITE, END TO END: the pages routed as deploy/Caddyfile routes them and a real solve server behind
 * /api (e2e/serve-site.mjs, its own empty folders each run). Everything here needs that server: a step one player
 * solved reaching the next player, a shared plan's link and its preview, the craft library's players' crafts, the
 * price check's shared list, a creator's link being counted.
 *
 * Each test is a fresh player (or two): a browser context with nothing stored, as a first visit has. Like the other
 * e2e files these check that things APPEAR and arrive, never a cost's value (the unit suite checks numbers).
 */

const WORK = process.env.SITE_WORK ?? join(tmpdir(), 'poe2site-e2e');
const COST = /\d[\d,.]*\s*(ex|div)\b/;
const LEAGUE = (JSON.parse(readFileSync('data/patches/0.5.0/prices.json', 'utf8')) as { league: string }).league;
const results = (page: Page) => page.getByRole('region', { name: 'Your crafting path' });
const shareButton = (page: Page) => results(page).getByRole('button', { name: /^Share this craft$/ });

interface Player { readonly ctx: BrowserContext; readonly page: Page; readonly errors: string[]; readonly api: string[] }

/**
 * A new player: nothing stored, the walkthrough already seen (unless `tour`), item art from the CDN cut off (no
 * network here; the art is not what these test). `agent` tells two players on one machine apart, as the server's
 * daily visitor code does (craftIndex.mjs `visitorOf`, sellPrices.mjs).
 */
async function player(
  browser: Browser, agent: string, { tour = false, address = '' } = {},
): Promise<Player> {
  // Its own empty storage: the project's storageState (the walkthrough seen) is not this player's. `address`: the
  // address the test proxy (serve-site.mjs) is to see this player connect from, for a test that needs two players the
  // server tells apart. Every player here connects from this machine, and a browser's name is not how it tells them.
  const ctx = await browser.newContext({
    userAgent: `Mozilla/5.0 e2e-${agent}`, storageState: { cookies: [], origins: [] },
    ...(address ? { extraHTTPHeaders: { 'x-e2e-address': address } } : {}),
  });
  if (!tour) {
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('poe2htc.simple.tour.intro.v1', '1');
        localStorage.setItem('poe2htc.simple.tour.follow.v1', '1');
        localStorage.setItem('poe2htc.simple.askRun.v1', '0');
      } catch { /* storage blocked */ }
    });
  }
  const page = await ctx.newPage();
  await page.route(/repoe-fork\.github\.io/, (r) => r.abort());
  const errors: string[] = [];
  const api: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error' && /Uncaught|TypeError|RangeError/.test(m.text())) errors.push(m.text());
  });
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) api.push(`${r.request().method()} ${u.pathname} ${r.status()}`);
  });
  return { ctx, page, errors, api };
}

async function solveExample(p: Player, id: string): Promise<void> {
  await p.page.goto('/');
  await tryExample(p.page, id);
  await expect(shareButton(p.page)).toBeEnabled({ timeout: 240_000 });
  await expect(results(p.page).getByText(COST).first()).toBeVisible();
}

/** Every plan this player's browser sent the server, kept (or turned down as already kept). */
async function serverHasPlans(p: Player): Promise<void> {
  await expect.poll(() => p.api.filter((a) => a.startsWith('POST /api/solve/seed')).length, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(async () => {
    const r = await p.page.request.get('/api/library');
    return r.ok();
  }).toBe(true);
}

test('SITE-1 — the pages are where a player finds them: home, planner, guide, sitemap and robots', async ({ page, request }) => {
  await page.route(/repoe-fork\.github\.io/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByPlaceholder(/search for a mod to add/)).toBeEnabled({ timeout: 60_000 });
  await expect(page).toHaveTitle(/PoE Crafting Solver/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://poecraftingsolver.com/');

  // The footer's guide link, and every picture in the guide loads.
  await page.getByRole('link', { name: /How to use it \(guide\)/ }).click();
  await expect(page).toHaveURL(/\/guide\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const images = page.locator('main img, article img, img[src^="/guide/"]');
  expect(await images.count()).toBeGreaterThan(0);
  for (const img of await images.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
  }
  // The guide's link to the library opens it on the home page.
  await page.locator('a[href="/#library"]').first().click();
  await expect(page.getByRole('heading', { name: 'Craft library' })).toBeVisible({ timeout: 60_000 });

  // The old full planner is hidden: its address lands on the home page, and nothing on the site links to it.
  await page.goto('/planner');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('a[href="/planner"]')).toHaveCount(0);

  for (const path of ['/sitemap.xml', '/robots.txt', '/llms.txt', '/og.jpg', '/icon.svg']) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(200);
  }
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const loc of sitemap.matchAll(/<loc>https:\/\/poecraftingsolver\.com([^<]*)<\/loc>/g)) {
    expect((await request.get(loc[1] || '/')).status(), loc[1]).toBe(200);
  }
});

test('SITE-2 — a step one player solved reaches the next player from the server, step 2 of a split craft too', async ({ browser }) => {
  test.setTimeout(420_000);
  const a = await player(browser, 'a');
  await solveExample(a, 'caster-wand');
  // Step 2's second round (restartStep.ts) runs after the first plan is shown; its plans go up when it ends.
  await expect(results(a.page).getByText(/^Still checking whether letting part 2 start over/)).toBeHidden({ timeout: 300_000 });
  await serverHasPlans(a);
  // Give the server its moment to keep the last plan sent.
  await expect.poll(async () => {
    const keys = a.api.filter((x) => x.startsWith('POST /api/solve/seed')).length;
    return keys;
  }, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await a.page.waitForTimeout(5_000);

  const b = await player(browser, 'b');
  const started = Date.now();
  await solveExample(b, 'caster-wand');
  const took = Date.now() - started;
  // Every step came from the server: answers fetched (and checked in this browser), nothing solved here and sent up.
  expect(b.api.filter((x) => /^GET \/api\/solve\/[0-9a-f]{32}\/answer 200$/.test(x)).length).toBeGreaterThanOrEqual(2);
  expect(b.api.filter((x) => x.startsWith('POST /api/solve/seed'))).toEqual([]);
  expect(took, 'the second player waited this long (ms)').toBeLessThan(60_000);
  // And the craft was counted for the library, as the example it is (not refused as another craft's steps).
  await expect.poll(() => b.api.filter((x) => x.startsWith('POST /api/library/seen')), { timeout: 15_000 }).toEqual(['POST /api/library/seen 200']);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test('SITE-3 — a shared plan: the link is kept on the server, previews the craft, and opens the same plan for a fresh player', async ({ browser, request }) => {
  test.setTimeout(300_000);
  const a = await player(browser, 'share-a');
  await a.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await a.page.goto('/');
  await a.page.getByPlaceholder(/search for a mod to add/).fill('movement speed');
  await a.page.locator('.s-pickrow').first().click();
  await a.page.getByRole('button', { name: 'Find the cheapest way' }).click();
  await expect(shareButton(a.page)).toBeEnabled({ timeout: 200_000 });
  const headline = (await results(a.page).locator('.s-headline-cost').innerText()).trim();
  await shareButton(a.page).click();
  await expect(a.page.getByText(/^Link copied/).first()).toBeVisible({ timeout: 60_000 });
  const link = await a.page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/[?&]p=[A-Za-z0-9_-]{22}/);
  expect(a.api.some((x) => /^POST \/api\/share 200$/.test(x))).toBe(true);

  // The link's preview (what Discord shows): the craft and its cost in the page's head (server/sharePreview.mjs).
  const path = new URL(link).pathname + new URL(link).search;
  const head = await (await request.get(path)).text();
  expect(head).toMatch(/<meta property="og:title" content="[^"]+"/);
  expect(head).toMatch(/<meta property="og:description" content="[^"]*\d[^"]*"/);
  expect(head.match(/<head>/g)?.length ?? 0).toBe(1);

  // A fresh player opens it: the same plan, read from the server, nothing solved.
  const b = await player(browser, 'share-b');
  await b.page.goto(path);
  await expect(results(b.page).getByText(COST).first()).toBeVisible({ timeout: 60_000 });
  await expect(results(b.page).locator('.s-headline-cost')).toContainText(headline.replace(/^.*?(\d)/, '$1'));
  expect(b.api.some((x) => /^GET \/api\/share\/[A-Za-z0-9_-]{22} 200$/.test(x))).toBe(true);
  expect(b.api.filter((x) => x.startsWith('POST /api/solve/seed'))).toEqual([]);
  // A link to a plan the server doesn't have still opens the page, on the craft alone.
  const missing = path.replace(/p=[A-Za-z0-9_-]{22}/, 'p=AAAAAAAAAAAAAAAAAAAAAA');
  await b.page.goto(missing);
  await expect(b.page.getByPlaceholder(/search for a mod to add/)).toBeVisible({ timeout: 60_000 });
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test('SITE-4 — the craft library lists a craft two players worked out, and opening it shows the plan', async ({ browser }) => {
  test.setTimeout(420_000);
  // Two players on two browsers and two addresses ask the same craft (not a hand-picked recipe): the server counts two players and,
  // once it holds a checked answer to every step, prices it and lists it under "Worked out by players".
  let craft = '';
  const ask = async (p: Player) => {
    p.page.on('request', (r) => {
      if (new URL(r.url()).pathname === '/api/library/seen') craft = (JSON.parse(r.postData() ?? '{}') as { craft?: string }).craft ?? '';
    });
    await p.page.goto('/');
    await p.page.getByPlaceholder(/search for a mod to add/).fill('increased armour');
    await p.page.locator('.s-pickrow').first().click();
    await p.page.getByRole('button', { name: 'Find the cheapest way' }).click();
    await expect(shareButton(p.page)).toBeEnabled({ timeout: 200_000 });
    await expect.poll(() => p.api.filter((x) => x.startsWith('POST /api/library/seen')), { timeout: 15_000 }).toEqual(['POST /api/library/seen 200']);
  };
  const a = await player(browser, 'lib-a', { address: '203.0.113.41' });
  await ask(a);
  const b = await player(browser, 'lib-b', { address: '203.0.113.42' });
  await ask(b);
  // The server prices players' crafts every few seconds here (RECIPES_EVERY_MS in serve-site.mjs).
  await expect.poll(async () => {
    const r = await b.page.request.get('/api/library');
    const j = await r.json() as { crafts: { opens: number; craft: string }[] };
    return j.crafts.filter((c) => c.craft === craft).map((c) => c.opens);
  }, { timeout: 120_000, intervals: [2_000] }).toEqual([2]);

  const c = await player(browser, 'lib-c');
  await c.page.goto('/#library');
  const lib = c.page.locator('section.lib');
  await expect(lib.getByRole('heading', { name: 'Craft library' })).toBeVisible({ timeout: 60_000 });
  await lib.getByRole('button', { name: 'Filters' }).click();   // the filters open from one button over the crafts
  await lib.getByRole('button', { name: 'Worked out by players' }).click();
  const card = lib.locator('article, li').filter({ hasText: /Armour|Defence/i }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(/\d[\d,.]*\s*(ex|div)/);
  await card.getByRole('button', { name: /^Open it/ }).or(card.getByRole('link', { name: /^Open it/ })).first().click();
  await expect(results(c.page).getByText(COST).first()).toBeVisible({ timeout: 200_000 });
  for (const p of [a, b, c]) { expect(p.errors).toEqual([]); await p.ctx.close(); }
});

test('SITE-5 — Sell it?: a typed trade price that beats the cost offers the craft to Discord, and another player sees the price on the plan', async ({ browser }) => {
  test.setTimeout(300_000);
  const ask = async (p: Player) => {
    await p.page.goto('/');
    await p.page.getByPlaceholder(/search for a mod to add/).fill('movement speed');
    await p.page.locator('.s-pickrow').first().click();
    // The top tier: every craft lands just that, so the card takes one price (a tier to pick where it can land better: SITE-5b).
    await p.page.locator('select').filter({ hasText: 'or better' }).first().selectOption('1');
    await p.page.getByRole('button', { name: 'Find the cheapest way' }).click();
    await expect(shareButton(p.page)).toBeEnabled({ timeout: 200_000 });
    return p.page.getByRole('region', { name: 'Sell it?' });
  };
  const a = await player(browser, 'pc-a');
  const card = await ask(a);
  await expect(card.getByText(/^No price yet/)).toBeVisible({ timeout: 30_000 });
  // The finished item's trade search, for the player to read the cheapest listing: a link, never a request.
  await expect(card.getByRole('link', { name: /Search it on trade/ })).toHaveAttribute('href', /pathofexile\.com\/trade2\/search\/poe2\//);
  // A price far above any cost: it pays, so the plan is saved and can be shared on Discord.
  await card.getByRole('textbox', { name: /Cheapest price on trade/ }).fill('99999');
  await card.getByRole('button', { name: 'Save price' }).click();
  await expect(card.getByRole('link', { name: 'Share it in #profit-crafts' })).toHaveAttribute('href', /^https:\/\/discord\.gg\//, { timeout: 30_000 });
  await expect.poll(() => a.api.filter((x) => x.startsWith('POST /api/profit/price')), { timeout: 15_000 }).toEqual(['POST /api/profit/price 200']);

  // Another player opens the same craft: its card has that price.
  const b = await player(browser, 'pc-b');
  const other = await ask(b);
  await expect(other.getByText(/Sells for about/)).toContainText(COST, { timeout: 200_000 });
  await expect(other.getByText(/^Typed just now by one player/)).toBeVisible();

  for (const p of [a, b]) { expect(p.errors).toEqual([]); await p.ctx.close(); }
});

test('SITE-5b — a craft that can land better: its typical result shows, and a price typed for a common result can be shared', async ({ browser }) => {
  test.setTimeout(300_000);
  // Physical Damage at tier 5 or better on a quarterstaff, at 1 div a base (share.ts's craft code).
  const code = Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Quarterstaves', lv: 82, t: [['Quarterstaves/LocalPhysicalDamagePercent', 5]], bd: '1', sp: 1, o: 'a', fr: 0, wh: 0 })).toString('base64url');
  const a = await player(browser, 'av-a');
  // A link works its craft out by itself.
  await a.page.goto(`/?c=${code}`);
  const lands = a.page.getByRole('region', { name: /get something better/ });
  await expect(lands.getByText(/come out better/)).toBeVisible({ timeout: 200_000 });
  const card = a.page.getByRole('region', { name: 'Sell it?' });
  await expect(card.getByRole('combobox', { name: 'Physical Damage' })).toBeVisible();
  await expect(card.getByText(/at least this good/)).toBeVisible();
  await card.getByRole('textbox', { name: /Cheapest one on trade/ }).fill('90000');
  await expect(card.getByText('Worth crafting to sell')).toBeVisible();
  await card.getByRole('button', { name: 'Save price' }).click();
  await expect(card.getByRole('link', { name: 'Share it in #profit-crafts' })).toHaveAttribute('href', /^https:\/\/discord\.gg\//, { timeout: 30_000 });
  expect(a.errors).toEqual([]);
  await a.ctx.close();
});

test('SITE-6 — a price check from one machine counts once, whatever address its requests claim', async ({ request }) => {
  const spec = { base: 'Boots', league: 'e2e league', mods: [['Boots/MovementVelocity', 1, 0, 0]] };
  let last: { players: number } | null = null;
  for (const fake of ['203.0.113.1', '203.0.113.2', '203.0.113.3', '198.51.100.7']) {
    const r = await request.post('/api/sellprice/report', { data: { spec, price: 1 }, headers: { 'x-forwarded-for': fake } });
    expect(r.status()).toBe(200);
    last = (await r.json() as { summary: { players: number } }).summary;
  }
  expect(last?.players).toBe(1);
});

test('SITE-7 — a creator\'s link: an unlisted ref shows and sends nothing; the server counts only a listed one, once per visitor, and no bots', async ({ browser }) => {
  // serve-site.mjs lists one creator, "e2e-creator", for the server (CREATORS_FILE); the page reads the shipped
  // list, which doesn't name them, so the page shows no banner and must still send nothing for a ref it doesn't list.
  const p = await player(browser, 'ref', { tour: true });
  const beacons: string[] = [];
  p.page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/ref') beacons.push(r.postData() ?? ''); });
  await p.page.goto('/?ref=someone-unlisted');
  await expect(p.page.getByPlaceholder(/search for a mod to add/)).toBeEnabled({ timeout: 60_000 });
  await expect(p.page.getByText(/^Sent here by/)).toHaveCount(0);
  await p.page.waitForTimeout(1_000);
  expect(beacons).toEqual([]);
  // The server counts only a listed ref, and answers the same either way. It counts a browser as a visitor once (the
  // same browser saying "first" again the same day is a visit only), and drops bots by User-Agent.
  const ua = { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };
  const post = (body: object, headers: Record<string, string> = ua) => p.page.request.post('/api/ref', { data: JSON.stringify(body), headers });
  const answers = [
    await post({ ref: 'e2e-creator', craft: true, first: true }),
    await post({ ref: 'e2e-creator', craft: false, first: true }),
    await post({ ref: 'someone-unlisted', craft: true, first: true }),
    await post({ ref: 'e2e-creator', craft: true, first: true }, { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36' }),
    await post({ ref: 'e2e-creator', craft: true, first: true }, { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' }),
  ];
  expect(answers.map((r) => r.status())).toEqual([204, 204, 204, 204, 204]);
  await expect.poll(() => {
    try { return JSON.parse(readFileSync(join(WORK, 'creator-visits.json'), 'utf8')) as Record<string, Record<string, unknown>>; } catch { return null; }
  }, { timeout: 15_000 }).toEqual({ [new Date().toISOString().slice(0, 7)]: { 'e2e-creator': { visits: 2, visitors: 1, crafts: 1 } } });
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});

test('SITE-7b — a listed creator\'s link in the browser: welcome, one visit after a few seconds on screen, a first visit once per browser, nothing from a scripted browser', async ({ browser }) => {
  // The shipped list names Scorpius (data/simple/creators.json). The server here counts only its own list, so this
  // reads what the page sends; SITE-7 reads what the server counts.
  const p = await player(browser, 'ref-listed', { tour: true });
  // Playwright's browser says it is driven by a script (navigator.webdriver), which the page never counts: a person's doesn't.
  await p.ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); });
  const beacons: string[] = [];
  p.ctx.on('request', (r) => { if (new URL(r.url()).pathname === '/api/ref') beacons.push(r.postData() ?? ''); });
  await p.page.goto('/?ref=scorpius');
  await expect(p.page.getByRole('region', { name: 'Sent here by Scorpius' })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => beacons.length, { timeout: 20_000 }).toBe(1);
  expect(JSON.parse(beacons[0]!)).toEqual({ ref: 'scorpius', craft: false, first: true });
  // A new tab in the same browser: a visit, not a new visitor.
  const tab = await p.ctx.newPage();
  await tab.goto('/?ref=scorpius');
  await expect.poll(() => beacons.length, { timeout: 20_000 }).toBe(2);
  expect(JSON.parse(beacons[1]!)).toEqual({ ref: 'scorpius', craft: false, first: false });
  expect(p.errors).toEqual([]);
  await p.ctx.close();
  // A browser driven by a script (as Playwright's says it is) sees the welcome and sends nothing.
  const bot = await player(browser, 'ref-bot', { tour: true });
  const sent: string[] = [];
  bot.page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/ref') sent.push(r.postData() ?? ''); });
  await bot.page.goto('/?ref=scorpius');
  await expect(bot.page.getByRole('region', { name: 'Sent here by Scorpius' })).toBeVisible({ timeout: 60_000 });
  await bot.page.waitForTimeout(5_000);
  expect(sent).toEqual([]);
  await bot.ctx.close();
});

test('SITE-8 — a first visit gets the walkthrough on the home page, a shared plan\'s link never does', async ({ browser }) => {
  const p = await player(browser, 'tour', { tour: true });
  await p.page.goto('/');
  await expect(p.page.getByRole('dialog')).toContainText('1 of', { timeout: 60_000 });
  // Every note in turn, to Done: each points at a part that is on the page.
  for (let i = 0; i < 10; i++) {
    const done = p.page.getByRole('button', { name: 'Done' });
    if (await done.count()) { await done.click(); break; }
    await p.page.getByRole('button', { name: 'Next' }).click();
  }
  await expect(p.page.getByRole('dialog')).toHaveCount(0);
  const q = await player(browser, 'tour-2', { tour: true });
  await q.page.goto('/?c=AAAA');
  await expect(q.page.getByPlaceholder(/search for a mod to add/)).toBeVisible({ timeout: 60_000 });
  await q.page.waitForTimeout(800);
  await expect(q.page.getByRole('dialog')).toHaveCount(0);
  for (const x of [p, q]) { expect(x.errors).toEqual([]); await x.ctx.close(); }
});

test('SITE-9 — the price add-on itself: the page finds it, one press searches trade once, and the average fills the base price', async () => {
  // The real add-on (extension/) in Chromium: its content script on the page, its background asking the trade site,
  // which is answered here (no network in a test).
  test.setTimeout(120_000);
  const ext = resolve('extension');
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const trade: string[] = [];
  let slow = false;
  await ctx.route(/pathofexile\.com/, (r) => {
    trade.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`);
    if (slow) return r.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '40' }, body: '{}' });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.request().url().includes('/search/')
      ? { id: 'e2eSearch', total: 6, result: ['a', 'b', 'c', 'd', 'e', 'f'] }
      : { result: [1, 2, 3, 4, 5, 90].map((amount) => ({ listing: { price: { amount, currency: 'divine' } } })) }) });
  });
  if (ctx.serviceWorkers().length === 0) await ctx.waitForEvent('serviceworker', { timeout: 15_000 });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('poe2htc.simple.tour.intro.v1', '1');
    localStorage.setItem('poe2htc.simple.tour.follow.v1', '1');
  });
  await page.route(/repoe-fork\.github\.io/, (r) => r.abort());
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:4174/');
  const prices = page.locator('#plan-prices');
  const fill = prices.getByRole('button', { name: 'Fill in the price' });
  await expect(fill).toBeVisible({ timeout: 60_000 });
  expect(trade).toEqual([]);
  await fill.click();
  await expect(prices.getByLabel(/A new base costs/)).toHaveValue('3', { timeout: 30_000 });
  await expect(prices.getByText(/Average of the 5 cheapest listings/)).toBeVisible();
  expect(trade.map((x) => x.replace(/fetch\/.*/, 'fetch/…'))).toEqual(['POST /api/trade2/search/poe2/' + encodeURIComponent(LEAGUE), 'GET /api/trade2/fetch/…']);
  // Trade says wait: the box keeps its price, and a second press asks trade nothing.
  slow = true;
  await fill.click();
  await expect(prices.getByText(/asked us to wait\. Try again in \d+ seconds/)).toBeVisible({ timeout: 30_000 });
  await fill.click();
  await expect(prices.getByText(/asked us to wait/)).toBeVisible();
  await expect(prices.getByLabel(/A new base costs/)).toHaveValue('3');
  expect(trade).toHaveLength(3);
  // The Tools page knows it is there.
  await page.goto('http://localhost:4174/#tools');
  await expect(page.locator('#tool-prices').getByText("It's installed in this browser.")).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('SITE-11 — the Tools page holds the overlay, and the library sorts by profit from the shared list', async ({ browser }) => {
  const p = await player(browser, 'ext-page');
  await p.page.goto('/');
  // The site's menu reaches it (SiteNav.tsx).
  await p.page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Tools' }).click();
  const view = p.page.locator('section.s-ext');
  await expect(view.getByRole('heading', { name: 'Tools', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(p.page).toHaveURL(/#tools$/);
  // The overlay: no installer published here (no /downloads/overlay.json), so it says one is coming, and what Windows will say.
  const overlay = view.locator('#tool-overlay');
  await expect(overlay.getByRole('heading', { name: 'In-game overlay', level: 2 })).toBeVisible();
  await expect(overlay.getByText(/^Coming soon: the download will be here/)).toBeVisible({ timeout: 15_000 });
  await expect(overlay.getByText(/Windows protected your PC/)).toBeVisible();
  await expect(overlay.getByText(/No memory reading/)).toBeVisible();
  // The price check extension went (2026-12-18): no card for it.
  await expect(view.locator('#tool-extension')).toHaveCount(0);
  // No Back button of its own: the menu goes back.
  await expect(view.getByRole('button', { name: /Back to the planner/ })).toHaveCount(0);
  await p.page.getByRole('navigation', { name: 'Pages' }).first().getByRole('link', { name: 'Plan a craft' }).click();
  await expect(p.page.getByPlaceholder(/search for a mod to add/)).toBeVisible();
  // The page's old address still opens it.
  await p.page.goto('/#price-check-extension');
  await expect(p.page.getByRole('heading', { name: 'Tools', level: 1 })).toBeVisible({ timeout: 60_000 });

  // The library asks the shared list about every grade at once, and sorts by profit.
  await p.page.goto('/#library');
  const lib = p.page.locator('section.lib');
  await expect(lib.getByRole('heading', { name: 'Craft library' })).toBeVisible({ timeout: 60_000 });
  // Once for the recipes, and again when the players' crafts arrive: every look-up answered.
  await expect.poll(() => p.api.filter((x) => x.startsWith('POST /api/sellprice/many')).length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(p.api.filter((x) => x.startsWith('POST /api/sellprice/many')).every((x) => x.endsWith(' 200'))).toBe(true);
  await lib.getByRole('combobox', { name: /Sort/ }).selectOption({ label: 'Best profit first' });
  await expect(lib.getByText(/^Best profit uses the trade prices players typed/)).toBeVisible();
  // A craft nobody priced (sorted last by profit) says so once its details open.
  await lib.getByRole('group', { name: 'Show crafts' }).getByRole('button', { name: 'Detailed' }).click();
  await lib.getByRole('button', { name: 'Cost this week and similar crafts' }).last().click();
  await expect(lib.getByText(/^No sell price yet/).first()).toBeVisible();
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});

test('SITE-10 — on a phone: the guide, the library and the walkthrough fit the screen, nothing scrolls sideways', async ({ browser }) => {
  const p = await player(browser, 'phone', { tour: true });
  await p.page.setViewportSize({ width: 360, height: 740 });
  const overflow = () => p.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // The walkthrough sits as a sheet at the bottom, inside the screen.
  await p.page.goto('/');
  const note = p.page.getByRole('dialog');
  await expect(note).toContainText('1 of', { timeout: 60_000 });
  const box = await note.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 360 && box.y + box.height <= 740, `the note at ${JSON.stringify(box)}`).toBe(true);
  expect(await overflow(), 'home, px').toBeLessThanOrEqual(0);
  await p.page.getByRole('button', { name: 'Skip' }).click();
  await p.page.goto('/guide/');
  await expect(p.page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await overflow(), 'guide, px').toBeLessThanOrEqual(0);
  await p.page.goto('/#library');
  await expect(p.page.getByRole('heading', { name: 'Craft library' })).toBeVisible({ timeout: 60_000 });
  expect(await overflow(), 'library, px').toBeLessThanOrEqual(0);
  await p.page.goto('/#tips');
  await expect(p.page.getByRole('heading', { level: 1, name: 'Crafting tips' })).toBeVisible({ timeout: 60_000 });
  expect(await overflow(), 'tips, px').toBeLessThanOrEqual(0);
  await p.page.goto('/#profit-crafts');
  await expect(p.page.getByRole('heading', { level: 1, name: 'Profit crafts' })).toBeVisible({ timeout: 60_000 });
  expect(await overflow(), 'profit crafts, px').toBeLessThanOrEqual(0);
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});

test('SITE-14 — Profit crafts: the menu opens the Discord channel in a new tab, and the old address shows the way there', async ({ browser }) => {
  const p = await player(browser, 'profit');
  await p.page.goto('/');
  const inMenu = p.page.locator('.nav-links').getByRole('link', { name: /^Profit crafts/ });
  await expect(inMenu).toHaveAttribute('href', /^https:\/\/discord\.gg\//);
  await expect(inMenu).toHaveAttribute('target', '_blank');
  const invite = await inMenu.getAttribute('href');
  await p.page.goto('/#profit-crafts');
  await expect(p.page.getByRole('heading', { level: 1, name: 'Profit crafts' })).toBeVisible({ timeout: 60_000 });
  await expect(p.page.getByRole('link', { name: 'Open #profit-crafts' })).toHaveAttribute('href', invite!);
  await p.page.locator('.nav-links').getByRole('link', { name: 'Craft library' }).click();
  await expect(p.page.getByRole('heading', { level: 1, name: 'Craft library' })).toBeVisible();
  await expect(p.page.getByRole('link', { name: 'Open #profit-crafts' })).toHaveCount(0);
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});

test('SITE-13 — the crafting tips page: the menu opens it, a search and a topic narrow it, the menu returns to the planner', async ({ browser }) => {
  const p = await player(browser, 'tips');
  await p.page.goto('/');
  await p.page.locator('.nav-links').getByRole('link', { name: 'Crafting tips' }).click();
  const tips = p.page.locator('section.s-tips');
  await expect(tips.getByRole('heading', { level: 1, name: 'Crafting tips' })).toBeVisible({ timeout: 60_000 });
  expect(p.page.url()).toMatch(/#tips$/);
  const all = await tips.getByRole('article').count();
  expect(all).toBeGreaterThanOrEqual(30);
  await tips.getByLabel('Search tips').fill('whittling');
  await expect(tips.getByRole('article', { name: 'Omen of Whittling' })).toBeVisible();
  expect(await tips.getByRole('article').count()).toBeLessThan(all);
  await tips.getByLabel('Search tips').fill('');
  await tips.getByRole('button', { name: /^Desecration/ }).click();
  await expect(tips.getByRole('article', { name: 'Desecration (bones)' })).toBeVisible();
  await expect(tips.getByRole('article', { name: 'Orb of Transmutation' })).toHaveCount(0);
  await p.page.locator('.nav-links').getByRole('link', { name: 'Plan a craft' }).click();
  await expect(p.page.getByRole('button', { name: 'Find the cheapest way' })).toBeVisible();
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});

/**
 * A cost as the page or a preview writes it ("about 2.23 div", "915 ex"), in exalted orbs at `divine` exalts each, and
 * how far the unrounded cost can sit from it: half of the last digit printed.
 */
const exaltsOf = (text: string, divine: number): { cost: number; within: number } => {
  const m = /(\d[\d,]*(?:\.(\d+))?)\s*(ex|div)\b/.exec(text);
  if (!m) throw new Error(`no cost in "${text}"`);
  const per = m[3] === 'div' ? divine : 1;
  return { cost: Number(m[1]!.replace(/,/g, '')) * per, within: 0.5 * 10 ** -(m[2]?.length ?? 0) * per };
};

test('SITE-14 — one craft, one cost: a shared link\'s preview, its tab and its opened plan agree', async ({ browser, request }) => {
  test.setTimeout(400_000);
  // A craft done in two steps (a prefix, then a suffix): step 2 is priced from where step 1 really leaves the item
  // (carry.ts), which the preview's sum left out until 2026-12-05 (a library card read 1.85 div, its plan 2.2 div).
  const a = await player(browser, 'one-cost-a');
  await a.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await solveExample(a, 'caster-wand');
  await shareButton(a.page).click();
  await expect(a.page.getByText(/^Link copied/).first()).toBeVisible({ timeout: 60_000 });
  const link = await a.page.evaluate(() => navigator.clipboard.readText());
  const path = new URL(link).pathname + new URL(link).search;
  const head = await (await request.get(path)).text();
  const preview = /<title>([^<]+)<\/title>/.exec(head)?.[1] ?? '';
  expect(preview).toMatch(/Acrid Wand: .*\d.*\| PoE Crafting Solver/);

  const b = await player(browser, 'one-cost-b');
  await b.page.goto(path);
  await expect(results(b.page).getByText(COST).first()).toBeVisible({ timeout: 60_000 });
  // The tab drops the preview's title once the page is open: the plan on screen is what it prices.
  await expect(b.page).toHaveTitle('PoE Crafting Solver – PoE2 crafting calculator and planner');
  // The cost card's lines but the first base and the whole: the number the preview (and a library card) gives.
  const rows = await results(b.page).getByTestId('cost-rows').locator('li').evaluateAll((all) => all.map((x) => x.querySelector('.pc-cost')!.textContent ?? ''));
  const note = rows.slice(1, -1).join(' + ');
  const divine = Number((/1 divine = ([\d,.]+) exalted/.exec(await b.page.locator('body').innerText())?.[1] ?? '').replace(/,/g, ''));
  expect(divine).toBeGreaterThan(0);
  const shown = rows.slice(1, -1).map((x) => exaltsOf(x, divine)).reduce((m, x) => ({ cost: m.cost + x.cost, within: m.within + x.within }));
  const previewed = exaltsOf(preview, divine);
  // One cost, printed with one decimal on the page and two in the preview ("2.4 div", "2.36 div"): they agree when some
  // cost rounds to both. A fixed 1% failed on the rounding alone whenever the day's prices put the cost there.
  expect(Math.abs(shown.cost - previewed.cost), `${note} vs ${preview}`).toBeLessThanOrEqual((shown.within + previewed.within) * (1 + 1e-9));
  for (const x of [a, b]) { expect(x.errors).toEqual([]); await x.ctx.close(); }
});

test('SITE-15 — on a phone, the first plan comes up undimmed, with how to craft along under Start crafting', async ({ browser }) => {
  test.setTimeout(400_000);
  const p = await player(browser, 'phone-follow', { tour: true });
  // The first-visit notes seen, the craft-along ones not: they no longer open on their own when a plan lands.
  await p.ctx.addInitScript(() => {
    try { localStorage.setItem('poe2htc.simple.tour.intro.v1', '1'); localStorage.setItem('poe2htc.simple.askRun.v1', '0'); } catch { /* storage blocked */ }
  });
  await p.page.setViewportSize({ width: 360, height: 740 });
  await solveExample(p, 'caster-wand');
  await expect(p.page.getByRole('button', { name: 'Start crafting' })).toBeVisible({ timeout: 240_000 });
  await expect(p.page.getByText('Press Start crafting. It shows one move at a time').first()).toBeVisible();
  await p.page.waitForTimeout(1000);
  await expect(p.page.locator('.s-tour')).toHaveCount(0);
  expect(p.errors).toEqual([]);
  await p.ctx.close();
});
