import { test, expect, type ConsoleMessage, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { tryExample } from './examples.ts';

/**
 * The smoke tests that need a real browser: the CSP, the real Worker and WebAssembly, cross-origin isolation, served
 * files and phone layouts. The rest moved to code tests on 2026-12-17 (src/flows.fullApp.test.tsx,
 * src/simple/flows.examples.test.tsx); 18 and 18b watch the page while a solve runs, which only real Workers allow. See
 * playwright.config.ts for why they exist and what they deliberately do NOT
 * assert: never a cost VALUE. Those move with the price sheet — which now refreshes daily — and with
 * every solver improvement. A smoke test that pinned one would fail for reasons that are not defects,
 * which is exactly the mistake that broke the price-refresh automation on its first run.
 */

/** Console errors and uncaught exceptions, collected for the life of a page. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/**
 * A CSP refusal surfaces as a console error naming the directive, so `watchForErrors` sees it — but
 * only if it is not filtered out as noise. Nothing here is filtered, on purpose: an app that runs its
 * solver in a Worker behind `worker-src 'self'` has no console errors it is entitled to.
 */
const cspish = (e: string) => /Content Security Policy|Refused to/i.test(e);

/** Wait until the engine data has loaded and the Lab is usable. */
async function waitForReady(page: Page) {
  await expect(page.getByRole('combobox', { name: /base/i }).first()).toBeEnabled({ timeout: 60_000 });
}

/**
 * Add the first offered mod, at whatever tier it defaults to.
 *
 * Scoped to a container because the Item tab shows TWO pickers — the item you hold and the target you
 * want — and both label their buttons "Add …". An unscoped `.first()` always hit the item builder, so
 * `Compute plan` stayed disabled on "Pick at least one target mod above" and the test failed on a
 * precondition rather than on anything it meant to check.
 */
async function addFirstMod(page: Page, within?: Locator) {
  const add = (within ?? page.locator('body')).getByRole('button', { name: /^Add / }).first();
  await expect(add).toBeVisible();
  await add.click();
}

/**
 * Wait for a Plan-tab solve and show its step routes. Once the true cost answers they are folded behind
 * "Step-by-step routes" (RoutesToggle); they are open when it did not. Either way the plan count shows.
 */
async function openRoutes(page: Page): Promise<void> {
  await expect(page.getByText(/True expected cost|checked [\d,]+ plans?/).first()).toBeVisible({ timeout: 60_000 });
  const fold = page.getByRole('button', { name: /^Step-by-step routes/ });
  if (await fold.isVisible()) await fold.click();
  await expect(page.getByText(/checked [\d,]+ plans?/)).toBeVisible({ timeout: 60_000 });
}

test('1 — cold load: the page comes up with no console errors and no CSP refusals', async ({ page }) => {
  const errors = watchForErrors(page);
  const res = await page.goto('/');

  // The header the whole suite exists to exercise. `vite preview` would serve none.
  expect(res?.headers()['content-security-policy']).toContain("worker-src 'self'");

  await waitForReady(page);
  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
  expect(errors, 'console errors and uncaught exceptions').toEqual([]);
});

test('2 — lab compute: a craft solves in the Worker and renders a cost', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await waitForReady(page);

  await addFirstMod(page);
  await page.getByRole('button', { name: 'Find plans' }).click();

  // The frontier renders a cost, and the plan count is a real number. Both are assertions that the
  // Worker ran at all: under a CSP that forbids it, this is where the app dies silently.
  await openRoutes(page);
  await expect(page.getByText('expected cost').first()).toBeVisible();

  const checked = await page.getByText(/checked [\d,]+ plans?/).first().innerText();
  expect(Number(checked.replace(/\D/g, ''))).toBeGreaterThan(0);

  expect(errors.filter(cspish), 'CSP refusals').toEqual([]);
});

test('5 — mobile: the mod columns stack and nothing overflows sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForReady(page);
  await addFirstMod(page);
  await page.getByRole('button', { name: 'Find plans' }).click();
  // Opened, so the overflow check below covers the route cards too.
  await openRoutes(page);

  // The `flex-col sm:flex-row` fix from 2026-08-22 has never been verified by anything: jsdom has no
  // layout engine, so it cannot tell a stacked column from a side-by-side one.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

  // …and nothing pokes out of its card. The page above can stay within the viewport while a control
  // sticks past its card's edge: the Variant menu did, sized by its longest option (found 2026-11-10).
  const poking = await page.evaluate(() => [...document.querySelectorAll('select, input, button')]
    .filter((el) => (el as HTMLElement).offsetParent !== null)
    .flatMap((el) => {
      const card = el.closest('.bg-card');
      if (!card) return [];
      const r = el.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return r.right > c.right + 0.5 ? [`${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 30) ?? ''} by ${Math.round(r.right - c.right)}px`] : [];
    }));
  expect(poking, 'controls past their card\'s right edge').toEqual([]);
});

test('6 — the user guide opens, renders, and fits a phone', async ({ page }) => {
  // The guide is 67 table rows of prose rendered from docs/USER_GUIDE.md, several of them wider than
  // a phone. It is by far the most likely thing in the app to break the no-horizontal-overflow rule,
  // and jsdom has no layout engine, so only a browser can tell.
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('/');
  await waitForReady(page);

  await page.getByRole('button', { name: /New here/i }).click();
  await page.getByRole('button', { name: /Read the full guide/i }).click();

  // Content APPEARS — this suite never asserts a value, and the guide's text is the .md's business.
  await expect(page.getByRole('heading', { level: 1, name: /User Guide/i })).toBeVisible({ timeout: 30_000 });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px on the guide').toBeLessThanOrEqual(0);

  // Back to the app, with the lab still there — it was hidden, not torn down.
  await page.getByRole('button', { name: /Back to the app/i }).click();
  await expect(page.getByRole('button', { name: 'Find plans' })).toBeVisible();

  expect(errors, 'console errors while reading the guide').toEqual([]);
});

test('7 — the crawler fallback is served, then replaced by the app', async ({ page }) => {
  // index.html ships real text inside #root so a crawler that does not run the script still learns
  // what the page is — Search Console called the empty version a soft 404 on 2026-09-06. The risk of
  // that fix is the opposite failure: the fallback surviving into the running app and being shown to
  // people. jsdom cannot answer this; only a browser that actually boots React can.
  const raw = await page.request.get('/');
  expect(await raw.text(), 'fallback missing from the served HTML').toContain('not simulated');

  await page.goto('/');
  await waitForReady(page);
  await expect(page.getByText('not simulated')).toHaveCount(0);
  // …and what replaced it is the real app.
  await expect(page.getByRole('button', { name: 'Find plans' })).toBeVisible();
});

test('8 — streamer gear loads over the network and lands on the Item tab', async ({ page }) => {
  // The gear file ships as its own content-hashed asset and is fetched at runtime. Every unit test
  // mocks that fetch, so this is the only place that can tell whether the bytes are actually served
  // under the name the bundle asks for — the exact failure the asset-hash trap produces.
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('/');
  await waitForReady(page);

  await page.getByRole('button', { name: 'Streamer gear' }).click();

  // A character's name arriving is the fetch having succeeded and parsed.
  await expect(page.getByText(/level \d+ ·/)).toBeVisible({ timeout: 30_000 });

  // Pick the first item and take it to the Item tab. Which item, and what it costs, is the unit
  // suite's business — this asserts the hand-off happens at all.
  await page.locator('ul li button').first().click();
  await page.getByRole('button', { name: /I own this one/i }).click();

  // The Item tab is showing (its sub-tabs are), and the gear's modifiers are on the item — a Remove
  // control exists only for a modifier the item actually holds.
  await expect(page.getByRole('button', { name: 'Quick currency check' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Remove .* from your item/ }).first()).toBeVisible();

  expect(errors, 'console errors while loading streamer gear').toEqual([]);
});

test('9 — the page is cross-origin isolated, so a split solve can run its pieces side by side', async ({ page }) => {
  // splitLanes.ts starts no lane without SharedArrayBuffer, and a browser hands that only to an isolated page
  // (COOP + COEP from vercel.json and deploy/Caddyfile). A header lost in a deploy would leave every big
  // solve on one core with nothing on screen to say so.
  await page.goto('/');
  await waitForReady(page);
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
});

test('9b — the CSP lets the solver compile its WebAssembly, so the Rust runs and not its fallback', async ({ page }) => {
  // Without 'wasm-unsafe-eval' in script-src the solve worker's compile fails and linearKernel.ts quietly runs the
  // TypeScript: the same answers, slower, nothing on screen. The worker scripts carry the page's CSP header here.
  await page.goto('/');
  await waitForReady(page);
  const compiled = await page.evaluate(async () => {
    try { await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return true; } catch { return false; }
  });
  expect(compiled).toBe(true);
});

test('11 — simple page at phone width: a mod\'s chance wraps under its text, nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/simple.html');
  const search = page.getByPlaceholder(/search for a mod to add/);
  await expect(search).toBeVisible({ timeout: 60_000 });
  await search.fill('movement');
  const row = page.locator('.s-pickrow').first();
  await expect(row).toBeVisible();
  // A chance appears (its format, never its value: the data can move it).
  const chance = row.locator('.s-rarity');
  await expect(chance).toHaveText(/1 in [\d,]+ \([\d.]+%\)|under 0\.1%/);
  const text = await row.locator('> span').first().boundingBox();
  const tag = await chance.boundingBox();
  const box = await row.boundingBox();
  expect(tag && text && tag.y >= text.y + text.height - 1, 'the chance sits under the mod text').toBe(true);
  expect(tag && box && tag.x + tag.width <= box.x + box.width + 0.5, 'the chance fits inside its row').toBe(true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
});

test('14 — recipe library at phone width: one card per row, filters behind one button, nothing overflows (LIB-15)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/simple.html#library');
  const cards = page.getByRole('article');
  await expect(cards.first()).toBeVisible({ timeout: 60_000 });
  // On a phone: the search, and sort, grade and filters behind one "Sort & filter" button that opens a sheet.
  const sheet = page.getByRole('button', { name: 'Sort & filter' });
  await expect(sheet).toBeVisible();
  expect((await sheet.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByLabel('Sort')).toBeHidden();
  const [a, b] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(a!.x).toBe(b!.x);
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
  await sheet.click();
  await expect(page.getByLabel('Sort')).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Filters' });
  await expect(page.getByLabel('Budget up to (divine)')).toBeHidden();
  await toggle.click();
  await expect(page.getByLabel('Budget up to (divine)')).toBeVisible();
  await page.getByLabel('Sort').selectOption('cheap');
  await expect(sheet).toHaveText('Sort & filter (1)');
  await page.getByRole('button', { name: /^Show \d+ crafts?$/ }).click();
  await expect(page.getByLabel('Sort')).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** The simple page's words in a language, read from the catalog the build ships. */
const catalog = (code: string): Record<string, string> =>
  JSON.parse(readFileSync(`data/i18n/${code}.json`, 'utf8')) as Record<string, string>;

test('15 — languages: ?lang=ko opens the page in Korean, and the picker changes it by keyboard, keeping focus (I18N-7, I18N-15)', async ({ page }) => {
  const [ko, de] = [catalog('ko'), catalog('de')];
  await page.goto('/simple.html?lang=ko');
  await expect(page.getByRole('heading', { level: 1, name: ko['head.title'] })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByText(ko['lang.notice.ai']!)).toBeVisible();
  // A wanted mod's side and Remove keep their short words whole at desktop width: "접두어" once wrapped to
  // two lines and "제거" stood one syllable a line in a squeezed column (2026-11-20).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('input.s-search').fill('movement speed');
  await page.locator('.s-pick button').first().click();
  const remove = page.locator('table.s-targets .s-x').first();
  await expect(remove).toHaveText(ko['common.remove']!);
  const lines = await page.evaluate(() => {
    /** How many lines an element's words take: its content box's height over one line's. */
    const linesOf = (el: Element) => {
      const cs = getComputedStyle(el);
      const content = el.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth);
      return content / parseFloat(cs.lineHeight);
    };
    const side = document.querySelector('table.s-targets td:nth-child(2)')!;
    const words = document.createRange();
    words.selectNodeContents(side);
    return { remove: linesOf(document.querySelector('table.s-targets .s-x')!), side: words.getClientRects().length };
  });
  expect(lines.remove, 'Remove: its height in lines of text').toBeLessThanOrEqual(1.5);
  expect(lines.side, 'the side word: lines it takes').toBe(1);
  // Keyboard only: focus the picker and step down to Deutsch with the arrow key (한국어 → Русский → Português → Deutsch).
  const picker = page.locator('.s-lang select');
  await picker.focus();
  await expect(picker).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('heading', { level: 1, name: de['head.title'] })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('combobox', { name: de['lang.label'] })).toBeFocused();
  // The address keeps the new choice, so a reload stays in German.
  await expect(page).toHaveURL(/lang=de/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: de['head.title'] })).toBeVisible({ timeout: 60_000 });
  // Every translated control can be reached with Tab.
  const tabbable = await page.evaluate(() => [...document.querySelectorAll('.s-planner button, .s-planner select, .s-planner input, .s-planner textarea, .s-planner a[href]')]
    // A radio group's unchosen radios leave the tab order on purpose: the arrow keys move within the group.
    .filter((el) => (el as HTMLElement).offsetParent !== null && (el as HTMLElement).tabIndex < 0 && el.getAttribute('role') !== 'radio').length);
  expect(tabbable, 'visible controls taken out of the tab order').toBe(0);
});

test('16 — languages at phone width: no sideways scroll, no button text cut off, the picker on screen (I18N-14)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const code of ['de', 'ru', 'ko', 'zh-CN']) {
    const words = catalog(code);
    await page.goto(`/simple.html?lang=${code}`);
    await expect(page.getByRole('heading', { level: 1, name: words['head.title'] })).toBeVisible({ timeout: 60_000 });
    const search = page.locator('input.s-search');
    await expect(search).toBeEnabled();
    // A wanted mod, so the table and its buttons show too.
    await search.fill('movement speed');
    await page.locator('.s-pick button').first().click();
    await expect(page.locator('table.s-targets')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${code}: horizontal overflow in px`).toBeLessThanOrEqual(0);
    const cut = await page.evaluate(() => [...document.querySelectorAll('.s-planner button, .s-planner summary')]
      .filter((b) => (b as HTMLElement).offsetParent !== null && b.scrollWidth > b.clientWidth + 1)
      .map((b) => b.textContent));
    expect(cut, `${code}: buttons whose text overflows`).toEqual([]);
    const picker = await page.getByRole('combobox', { name: words['lang.label'] }).boundingBox();
    expect(picker && picker.x >= 0 && picker.x + picker.width <= 360, `${code}: the picker on screen`).toBe(true);
    expect(picker!.height).toBeGreaterThanOrEqual(44);
  }
});

test('17 — simple page at desktop width: a wanted mod\'s tier select shows its whole text', async ({ page }) => {
  // In the narrow "your target" card the table once squeezed the select to "Tier 1 or b…" (2026-11-20).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/simple.html');
  const search = page.getByPlaceholder(/search for a mod to add/);
  await expect(search).toBeVisible({ timeout: 60_000 });
  await search.fill('movement');
  await page.locator('.s-pickrow').first().click();
  const select = page.locator('.s-targets select').first();
  await expect(select).toBeVisible();
  const fit = await select.evaluate((el: HTMLSelectElement) => {
    const shown = { scroll: el.scrollWidth, client: el.clientWidth };
    // A select's scrollWidth does not grow with a clipped option, so also measure the width its text needs.
    const keep = el.getAttribute('style');
    el.style.cssText = 'width: max-content; min-width: 0; max-width: none';
    const needs = el.clientWidth;
    if (keep === null) el.removeAttribute('style'); else el.setAttribute('style', keep);
    return { ...shown, needs };
  });
  expect(fit.scroll, 'select scrollWidth vs clientWidth').toBeLessThanOrEqual(fit.client + 1);
  expect(fit.client, 'select width vs the width its text needs').toBeGreaterThanOrEqual(fit.needs - 1);
});

test('18 — simple page: a two-side white-base craft holds its steps while it checks a step 2 that can start over', async ({ page }) => {
  // The second round (restartStep.ts) runs after the first price is shown, with no size cap; the note says so while
  // it runs and goes when it is done, and the steps wait for it (the maintainer's call, 2026-12-11). Presence only:
  // what it finds is the unit suite's business.
  test.setTimeout(300_000);
  await page.goto('/simple.html');
  await tryExample(page, 'caster-wand');
  const results = page.getByRole('region', { name: 'Your crafting path' });
  const note = results.getByText(/^Still checking whether letting part 2 start over/);
  await expect(note).toBeVisible({ timeout: 150_000 });
  // Meanwhile the steps are held back (HeldPlan.tsx): the best price so far shows, nothing to start or share yet.
  // The card moves while the computer works and says not to close the tab (design C, 2026-12-16).
  const held = results.getByRole('heading', { name: 'Calculating your craft' });
  await expect(held).toBeVisible();
  await expect(results.getByText("Don't refresh or close this tab")).toBeVisible();
  await expect(results.getByText(/^Now: /)).toBeVisible();
  await expect(results.locator('.s-held .s-calc')).toBeVisible();
  await expect(results.getByText('Best price found so far')).toBeVisible();
  await expect(results.getByRole('button', { name: 'Start crafting (ready when the search ends)' })).toBeDisabled();
  await expect(results.getByRole('button', { name: /^Share this craft/ })).toBeDisabled();
  await expect(results.locator('.s-journey')).toHaveCount(0);
  await expect(note).toBeHidden({ timeout: 240_000 });
  // Once it ends, the steps show and can be followed and shared.
  await expect(held).toBeHidden();
  await expect(results.locator('.s-journey')).toBeVisible();
  await expect(results.getByRole('button', { name: 'Start crafting', exact: true })).toBeEnabled();
  await expect(results.getByRole('button', { name: /^Share this craft$/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Find the cheapest way' })).toBeVisible();
});

test('18b — simple page: Stop while the search runs shows the best plan so far, said to be not final', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/simple.html');
  await tryExample(page, 'caster-wand');
  const results = page.getByRole('region', { name: 'Your crafting path' });
  await expect(results.getByRole('heading', { name: 'Calculating your craft' })).toBeVisible({ timeout: 150_000 });
  await results.getByRole('button', { name: 'Stop and use the best plan so far' }).first().click();
  await expect(results.locator('.s-journey')).toBeVisible({ timeout: 60_000 });
  await expect(results.getByText(/^You stopped the search/)).toBeVisible();
  await expect(results.getByRole('button', { name: 'Start crafting', exact: true })).toBeEnabled();
});
