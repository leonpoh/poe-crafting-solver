import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test, expect, type ConsoleMessage, type Page } from '@playwright/test';
import { tryExample } from './examples.ts';

/**
 * The player-facing flows that need a real browser (docs/test-checklist.md maps each to its row). Like smoke.spec.ts
 * these check that things APPEAR and respond, never a cost's value: prices move daily and the unit suite checks the
 * numbers. Each test also fails on an uncaught page error.
 *
 * Most flows moved to code tests on 2026-12-17 (src/simple/flows.*.test.tsx, src/flows.fullApp.test.tsx: the same
 * page drawn in jsdom, the same solves run in-process). What stays here: layout, sizes and sideways scrolling (S14,
 * S33, S33b, S34, S37, S43, S51), CSS computed styles (S41), the step 1 to step 2 hand-off walks (S58, S59), and the crafts too slow outside a browser's parallel Workers and WebAssembly (S09, S17).
 */

function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error' && /Uncaught|TypeError|RangeError/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

// A cost in any unit the app picks (`pickUnit`): a dear craft reads in chaos.
const COST = /\d[\d,.]*\s*(ex|chaos|div)\b/;
const results = (page: Page) => page.getByRole('region', { name: 'Your crafting path' });
const search = (page: Page) => page.getByPlaceholder(/search for a mod to add/);
const find = (page: Page) => page.getByRole('button', { name: 'Find the cheapest way' });

/** Show plans one step at a time (the view the step card tests read), before the page loads. */
async function oneStepView(page: Page): Promise<void> {
  await page.addInitScript(() => { try { localStorage.setItem('simple-plan-view2', 'cards'); } catch { /* none */ } });
}

async function openSimple(page: Page, url = '/simple.html'): Promise<void> {
  await page.goto(url);
  await expect(search(page)).toBeEnabled({ timeout: 60_000 });
}

/** Add the first mod a search offers. */
async function want(page: Page, q: string): Promise<void> {
  await search(page).fill(q);
  await page.locator('.s-pickrow').first().click();
}

/** Wait for an answer: its cost and its share button. */
async function answered(page: Page, timeout = 150_000): Promise<void> {
  await expect(results(page).getByRole('button', { name: /^Share this craft$/ })).toBeEnabled({ timeout });
  await expect(results(page).getByText(COST).first()).toBeVisible();
}

// ------------------------------------------------------------------------------------------------------
// The simple page: where you start and what you want
// ------------------------------------------------------------------------------------------------------

test('S09 — every popular craft, now in the craft library, opens into the planner', async ({ page }) => {
  // The home page's popular crafts moved into the library (2026-12-04): the menu opens it on the most opened first.
  await openSimple(page);
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Craft library' }).click();
  const cards = page.getByRole('article');
  await expect(cards.first()).toBeVisible();
  const n = await cards.count();
  expect(n).toBeGreaterThan(3);
  test.setTimeout(Math.max(90_000, n * 4_000));   // 100+ crafts: about a second each, with room for a loaded machine
  for (let i = 0; i < n; i++) {
    await page.goto('about:blank');   // a fresh page each time: the craft opened before is still being worked out
    await openSimple(page, '/simple.html#library');
    const card = cards.nth(i);
    const label = await card.getByRole('heading').innerText();
    await card.locator('.lib-grade').first().click();
    // A grade with a saved plan opens on its steps; one without fills in the form to work it out.
    await expect(page.locator('table.s-targets').or(results(page)).first(), label).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Craft library', level: 1 })).toBeHidden();
  }
});

test('S17 — fracture first: a white-base craft also works out the Fracturing Orb plan and prices it beside the others', async ({ page }) => {
  // Fracture first (fractureFirst.ts) locks the rarest wanted mod with a Fracturing Orb on step 0. It is the cheapest
  // way only on crafts too slow for a browser test; here it is worked out and priced in "Which plan is cheaper", and
  // the plan it draws when it wins is SimpleApp.fracture.test.tsx's.
  // Its steps are queued last, and skipped once another plan costs less than its step 0 alone (SimpleApp `otherBest`,
  // exact: nothing after step 0 makes it cheaper). At the shipped prices (a Fracturing Orb is several divines, and step
  // 0 buys a new base each time the orb hits the wrong mod) that is true of this craft, so whether its line showed
  // depended on which solves finished first: on a two-core machine (GitHub's runners, one solver lane, emulated here)
  // never. So the orbs step 0 needs are priced at 1 ex and the base at nothing: step 0 is then cheaper than any
  // other plan, and fracture first is worked out whatever the order.
  test.setTimeout(300_000);
  const errors = pageErrors(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }));
  // The shipped sheet is fetched once and every request answered from that copy: each solver thread asks for the prices as
  // it starts, up to the moment the test ends, and a fetch of its own then lost its answer to the closing page and failed the test.
  let sheet: Promise<{ prices: Record<string, number> }> | undefined;
  await page.route(/\/prices-[^/]*\.json$/, async (r) => {
    sheet ??= r.fetch().then((got) => got.json()).then((s) => ({ ...s, prices: { ...s.prices, fracturing: 1, annul: 1 } }));
    await r.fulfill({ json: await sheet });
  });
  await page.route(/repoe-fork/, (r) => r.abort());
  await openSimple(page);
  await page.getByRole('textbox', { name: 'A new base costs' }).fill('0');
  await tryExample(page, 'caster-wand');
  await answered(page, 240_000);
  await expect(results(page).getByText(/^Fracture first \(lock .+\): (about|at most|at least) /).first()).toBeVisible({ timeout: 240_000 });
  expect(errors).toEqual([]);
});

test('S14 — the answer at phone width: nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openSimple(page);
  await want(page, 'movement speed');
  await find(page).click();
  await answered(page);
  // The plan opens one step at a time; then as a recipe, every card at once. Neither scrolls sideways.
  await expect(results(page).locator('.lv-one .fl-from').first()).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow(), 'horizontal overflow in px, one step at a time').toBeLessThanOrEqual(0);
  await results(page).getByRole('group', { name: 'How to show the plan' }).getByRole('button', { name: 'Recipe' }).click();
  await expect(results(page).locator('[data-recipe-row]').first()).toBeVisible();
  expect(await overflow(), 'horizontal overflow in px, as a recipe').toBeLessThanOrEqual(0);
});

// ------------------------------------------------------------------------------------------------------
// The simple page: the answer (one quick craft, then every way of reading it)
// ------------------------------------------------------------------------------------------------------

// ------------------------------------------------------------------------------------------------------
// The recipe library
// ------------------------------------------------------------------------------------------------------

// ------------------------------------------------------------------------------------------------------
// The Waystones tab (a fixed guide, src/simple/WaystonesView.tsx)
// ------------------------------------------------------------------------------------------------------

const waystoneSteps = (page: Page) => page.locator('.s-way-step');

test('S33 — Atlas crafting at phone width: nothing scrolls sideways', async ({ page }) => {
  // What the old link opens and where the menu goes is src/simple/flows.pages.test.tsx S33; the layout is the browser's.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/simple.html#waystones');
  await expect(page.getByRole('heading', { name: 'How to roll a waystone for loot' })).toBeVisible({ timeout: 60_000 });
  await expect(waystoneSteps(page).first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
});

test('S33b — a tablet plan at phone width: nothing scrolls sideways', async ({ page }) => {
  // The tablet planner's flow (pick, solve, keep the answer) is src/simple/flows.pages.test.tsx S33b; the layout is the browser's.
  const errors = pageErrors(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/simple.html#atlas/tablets');
  await page.getByRole('button', { name: 'Overseer Tablet' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }).click();
  await page.getByRole('button', { name: 'What does it cost?' }).click();
  const result = page.getByRole('region', { name: 'Your tablet plan' });
  await expect(result).toContainText('THIS CRAFT COSTS', { timeout: 120_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------------------------------------------
// The full app
// ------------------------------------------------------------------------------------------------------

test('S34 — one step at a time draws the item\'s picture big (beside the mods on a phone), and the whole plan keeps it small', async ({ page }) => {
  await oneStepView(page);
  // The pictures come from the art CDN: serve one of ours for every one, so the test needs no network.
  const png = readFileSync(new URL('../public/icon.png', import.meta.url));
  await page.route(/repoe-fork/, (r) => r.fulfill({ body: png, contentType: 'image/png' }));
  await openSimple(page);
  await want(page, 'movement speed');
  await find(page).click();
  await answered(page);
  const one = results(page).locator('.lv-one').first();
  const now = one.locator('.fl-from .mc-art');
  const out = one.locator('.fl-out .mc-art').first();
  await expect(now).toBeVisible();
  const size = async (l: typeof now) => (await l.boundingBox())!;
  // Desktop: the name plate on top, the picture under it, as the game's tooltip reads (it had slid under the
  // picture, 2026-12-07), the item taller than each outcome.
  for (const card of [one.locator('.fl-from .mc').first(), one.locator('.fl-out .mc').first()]) {
    // Both read in one go: read one at a time, the plan still drawing above moved the card between the two reads, and
    // the plate seemed to sit below the picture (a flake under load, 2026-12-07).
    const [head, pic] = await card.evaluate((c) => ['.mc-head', '.mc-art'].map((s) => c.querySelector(s)!.getBoundingClientRect())
      .map((r) => ({ y: r.y, height: r.height })));
    expect(head!.y + head!.height, 'name plate above the picture').toBeLessThanOrEqual(pic!.y + 1);
  }
  // An outcome's name stays on one line, so its plate is not stretched two lines tall.
  const plate = (await one.locator('.fl-out .mc-head').first().boundingBox())!;
  expect(plate.height).toBeLessThanOrEqual(40);
  // The item starts level with the outcomes, not half way down a tall column of them.
  // Both read in one go, as above: read one at a time, the plan drawing above moved the card ~400 px between the two
  // reads (a flake under load, 2026-12-17).
  const [fromY, outY] = await one.evaluate((c) => ['.fl-from .mc', '.fl-out'].map((s) => c.querySelector(s)!.getBoundingClientRect().y));
  expect(Math.abs(fromY! - outY!)).toBeLessThanOrEqual(40);
  expect((await size(now)).height).toBeGreaterThanOrEqual(160);
  expect((await size(out)).height).toBeGreaterThanOrEqual(110);
  expect((await size(now)).width).toBeGreaterThanOrEqual(200);
  // Phone: beside the mods, still far bigger than the old 34 px thumbnail, and nothing scrolls sideways. A result leaves
  // out the picture the card above it shows (the phone layout of 2026-12-29).
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(out).toBeHidden();
  await expect.poll(async () => (await size(now)).width).toBeGreaterThanOrEqual(80);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Phone: the name plate across the top of the card, on one line, the picture under it.
  // All three read in one go, as above (the head and the picture read apart moved 35 px under load, 2026-12-17).
  const [phoneHead, art, box] = await one.evaluate((c) => ['.fl-from .mc-head', '.fl-from .mc-art', '.fl-from .mc']
    .map((q) => { const r = c.querySelector(q)!.getBoundingClientRect(); return { y: r.y, height: r.height, width: r.width }; }));
  expect(phoneHead!.y + phoneHead!.height).toBeLessThanOrEqual(art!.y + 1);
  expect(phoneHead!.width).toBeGreaterThanOrEqual(box!.width - 2);
  expect(phoneHead!.height).toBeLessThanOrEqual(48);
  // The whole plan keeps the small picture.
  await page.setViewportSize({ width: 1366, height: 900 });
  await results(page).getByRole('button', { name: 'Show the whole plan' }).first().click();
  const small = results(page).locator('.fl-step .mc-art').first();
  await expect(small).toBeVisible();
  expect((await size(small)).width).toBeLessThanOrEqual(40);
  // The finished item (the goal) is framed in gold, never green: green is for desecrated mods only (2026-12-04).
  const goal = results(page).locator('.fl-done .mc').first();
  await expect(goal).toBeVisible();
  const [r, g] = (await goal.evaluate((el) => getComputedStyle(el).borderTopColor)).match(/[\d.]+/g)!.map(Number);
  expect(r!, 'goal frame: more red than green, i.e. gold').toBeGreaterThan(g!);
});

// ------------------------------------------------------------------------------------------------------
// The site's look (2026-12-04): one menu, the library as a wall of item boxes, the item box's slot counts
// ------------------------------------------------------------------------------------------------------

test('S37 — on a phone the pages sit in a bar at the bottom, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openSimple(page);
  const bar = page.locator('.nav-tabbar');
  await expect(bar).toBeVisible();
  await expect(page.locator('.nav-links')).toBeHidden();
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height, 'the bar sits at the bottom of the screen').toBeGreaterThanOrEqual(779);
  for (const name of ['Plan', 'Library', 'Weights', 'My crafts', 'Atlas', 'Tools']) {
    const tab = bar.getByRole('link', { name: new RegExp(`^${name}`) });
    expect((await tab.boundingBox())!.height, `${name}: a thumb-sized target`).toBeGreaterThanOrEqual(44);
  }
  await bar.getByRole('link', { name: /^Library/ }).click();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(bar.getByRole('link', { name: /^Library/ })).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await bar.getByRole('link', { name: /^Plan/ }).click();
  await expect(search(page)).toBeVisible();
});

// ------------------------------------------------------------------------------------------------------
// The second polish pass (2026-12-05): the game-style item box, the effects an independent review kept, the jump strip
// ------------------------------------------------------------------------------------------------------

test('S41 — a step card\'s slide is a real CSS animation, none with Reduce motion, and its plate is in the site\'s font', async ({ page }) => {
  // Which way it slides and when is src/simple/flows.answer.test.tsx S41; the computed styles are the browser's.
  await oneStepView(page);
  await openSimple(page);
  await want(page, 'movement speed');
  await find(page).click();
  await answered(page);
  // The item box is drawn after the game's tooltip, its plate lettered in the site's plain font (2026-12-07).
  const plateFont = await results(page).locator('.lv-one .mc-head').first().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(plateFont).toMatch(/^"?Source Sans 3/);
  expect(plateFont).not.toMatch(/Fontin|Alegreya/);
  await results(page).locator('.lv-one .fl-go').first().click();
  const moving = await results(page).locator('.lv-one').first().evaluate((el) => getComputedStyle(el.closest('.lv-level')!).animationName);
  expect(moving).toBe('fx-in-fwd');
  await page.getByRole('button', { name: 'Reduce motion: off' }).click();
  await results(page).getByRole('button', { name: '← Back' }).first().click();
  const still = await results(page).locator('.lv-one').first().evaluate((el) => getComputedStyle(el.closest('.lv-level')!).animationName);
  expect(still).toBe('none');
});

test('S43 — the library\'s Detailed cards are taller than its Compact ones', async ({ page }) => {
  // The pictures, the mod browser and the switch itself are src/simple/flows.pages.test.tsx S43; heights are the browser's.
  await page.goto('/simple.html#library');
  await expect(page.getByRole('article').first()).toBeVisible({ timeout: 60_000 });
  const tall = async () => (await page.getByRole('article').first().boundingBox())!.height;
  const compact = await tall();
  await page.getByRole('group', { name: 'Show crafts' }).getByRole('button', { name: 'Detailed' }).click();
  // Since the item-frame cards (PR 173), Compact keeps the plate and centred picture and only shortens the mod list.
  await expect.poll(tall).toBeGreaterThan(compact);
});

test('S51 — the map of the whole plan at phone width: the map fills the screen and a step\'s results come up over it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = pageErrors(page);
  await openSimple(page);
  await tryExample(page, 'caster-wand');
  await answered(page, 240_000);
  await results(page).getByRole('button', { name: /^Map of (the whole plan|this part)$/ }).first().click();
  const map = page.getByRole('dialog', { name: /^Map of (the whole plan|this part)$/ });
  await expect(map).toBeVisible();
  // Nothing scrolls sideways outside the map itself.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await map.locator('.pm-card[data-card]').first().click();
  await expect(map.getByText('Every result')).toBeInViewport();
  await map.getByRole('button', { name: 'Close this step' }).click();
  await map.getByRole('button', { name: 'Close the map' }).click();
  await expect(map).toBeHidden();
  expect(errors).toEqual([]);
});

// S54 and S55 retired 2026-12-18: SimpleApp.everyLink.test.tsx follows every "Go on to goal" and "go on with it: <mod>"
// link of a two-step craft in jsdom and checks the card each opens (the item, its note "starts from the item you
// finished step 1 with", the "for part 2" mods), which is all these two checked on one ending each. S59 still walks
// S54's craft here, where step 2 can desecrate.

/** A card's mod lines as drawn: side, words (no tier tag, no "new"), and the marks that say a currency was spent on it. */
interface CardLine { side: string; text: string; fractured: boolean; desecrated: boolean; essence: boolean; junk: boolean }
async function cardLines(card: import('@playwright/test').Locator): Promise<CardLine[]> {
  return card.locator('ul.mc-mods > li[class*="mc-"]').evaluateAll((els) => els
    .filter((el) => /\bmc-(prefix|suffix)\b/.test(el.className) && !el.classList.contains('mc-removed'))
    .map((el) => {
      const c = el.cloneNode(true) as HTMLElement;
      c.querySelectorAll('.mc-tag, .mc-new, .mc-gone').forEach((x) => x.remove());
      const text = (c.textContent ?? '').trim();
      return {
        side: el.classList.contains('mc-prefix') ? 'prefix' : 'suffix', text,
        fractured: el.classList.contains('mc-fractured'), desecrated: el.classList.contains('mc-desecrated'),
        essence: /\(essence\)/.test(text), junk: !el.classList.contains('mc-want'),
      };
    }));
}

/**
 * Every "Go on to goal" of a plan, checked against the card it opens: the next goal starts on the item the last one
 * ended on. A mod drawn fractured, desecrated or from an essence on the next goal's first card must be so on the
 * finished item too: a mark nothing before put there means a step card that spends its currency is missing (a
 * player's report, 2026-12-10: fracture first's goal 2 opened with the mod gold, and no card used a Fracturing Orb).
 * Junk counts match side by side ("for part 2" lines are junk to the next goal). Returns how many hand-offs it checked.
 */
async function checkHandoffs(page: Page, most = 6): Promise<number> {
  const sections = results(page).locator('.s-result').filter({ has: page.locator('ol.lv') });
  const parts = await sections.count();
  let checked = 0;
  for (let i = 0; i + 1 < parts; i++) {
    const section = sections.nth(i), nextSection = sections.nth(i + 1);
    const here = section.locator('ol.lv').first(), next = nextSection.locator('ol.lv').first();
    const whole = section.getByRole('button', { name: 'Show the whole plan' });
    if (await whole.count()) await whole.first().click();
    const ends = here.locator('li.fl-out').filter({ has: page.getByRole('button', { name: /go on to part/i }) });
    const n = Math.min(most, await ends.count());
    expect(n, `part ${i + 1} has a result that goes on to the next goal`).toBeGreaterThan(0);
    for (let k = 0; k < n; k++) {
      const end = ends.nth(k);
      const before = await cardLines(end);
      await end.getByRole('button', { name: /go on to part/i }).first().click();
      // Step 2 may have no route from this ending: it says so and draws its own start (not this check's to judge).
      const status = (await nextSection.getByRole('status').allTextContents()).join(' ');
      if (/has no plan drawn from the item/.test(status)) continue;
      const opened = next.locator('.lv-one .fl-from').first();
      await expect(opened).toBeVisible();
      const after = await cardLines(opened);
      const where = `part ${i + 1} → ${i + 2}, ending ${k + 1}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`;
      for (const mark of ['fractured', 'desecrated', 'essence'] as const) {
        for (const l of after.filter((x) => x[mark])) {
          expect(before.some((b) => b[mark] && b.side === l.side && (b.text === l.text || (b.junk && l.junk))),
            `${mark} "${l.text}" on goal ${i + 2}'s first card with no card before it making it so (${where})`).toBe(true);
        }
        for (const b of before.filter((x) => x[mark])) {
          expect(after.some((l) => l[mark] && l.side === b.side), `${mark} "${b.text}" lost between goals (${where})`).toBe(true);
        }
      }
      for (const side of ['prefix', 'suffix']) {
        expect(after.filter((l) => l.side === side).length, `${side} count (${where})`).toBe(before.filter((b) => b.side === side).length);
      }
      checked++;
      // "If the suffix marked 'for part 2' is one you want, go on with it: …": each of those links opens the next goal
      // on the same item with that mod wanted. They opened a card with other mods (a player's report, 2026-12-17: a
      // Gold Amulet's 2.6 went on to 4.1, holding a junk prefix and two junk suffixes the item did not have).
      const yours = end.locator('.fl-yours:not([data-low]) button');
      for (let y = 0; y < Math.min(3, await yours.count()); y++) {
        const mod = ((await yours.nth(y).textContent()) ?? '').trim();
        await yours.nth(y).click();
        const said = (await nextSection.getByRole('status').allTextContents()).join(' ');
        if (/has no plan drawn from the item/.test(said)) continue;
        // The mod was the last one wanted: the step's finished item opens, counting them all.
        const done = next.locator('.lv-one.lv-done');
        await expect(opened.or(done).first()).toBeVisible();
        if (await done.count()) {
          const need = Number(/(\d+) of \1 wanted mods/.exec((await done.textContent()) ?? '')?.[1]);
          expect(before.filter((b) => !b.junk).length + 1, `"${mod}" finishes the item (part ${i + 1}, ending ${k + 1})`).toBe(need);
          checked++;
          continue;
        }
        const got = await cardLines(opened);
        const at = `part ${i + 1} → ${i + 2}, ending ${k + 1} with "${mod}" yours: ${JSON.stringify(before)} → ${JSON.stringify(got)}`;
        for (const side of ['prefix', 'suffix']) {
          expect(got.filter((l) => l.side === side).length, `${side} count (${at})`).toBe(before.filter((b) => b.side === side).length);
        }
        expect(got.filter((l) => !l.junk).length, `wanted mods (${at})`).toBe(before.filter((b) => !b.junk).length + 1);
        // Step 2 may name the mod by its group ("+X to Level of all Melee Skills or …"): words compared without numbers.
        const words = (t: string) => t.replace(/\(?[\d.]+(?:–[\d.]+)?\)?|\bX\b/g, '#');
        expect(got.some((l) => !l.junk && words(l.text).includes(words(mod))), `"${mod}" wanted on the card it opens (${at})`).toBe(true);
        checked++;
      }
    }
  }
  return checked;
}

test('S58 — fracture first: every goal starts on the item the last goal ended on, the fractured mod with a card that fractured it', async ({ page }) => {
  // A saved fracture-first plan for the caster wand (the unit test's, SimpleApp.fracture.test.tsx: its costs are scaled
  // so fracture first wins), served as the share server would. Nothing is solved: the plan is drawn as saved.
  test.setTimeout(240_000);
  const errors = pageErrors(page);
  await oneStepView(page);
  const { craft, saved } = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/fracture-first-wand.json.gz', import.meta.url))).toString('utf8')) as { craft: string; saved: string };
  await page.route('**/api/share/FractureFirstWandPlan1', (r) => r.fulfill({ contentType: 'application/json', body: saved }));
  await page.goto(`/simple.html?c=${craft}&p=FractureFirstWandPlan1`);
  await expect(results(page).locator('.s-zero')).toBeVisible({ timeout: 120_000 });
  expect(await checkHandoffs(page)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('S59 — split crafts: every goal starts on the item the last goal ended on, junk and desecrated marks included', async ({ page }) => {
  // Daggerfoot Shoes, prefixes first (the craft of the retired S54): step 2 can desecrate, and a step 1 ending with junk on it opens
  // step 2's card for that item. Its desecrated-junk card once took the plain junk for its own (partEnter.ts).
  test.setTimeout(400_000);
  const errors = pageErrors(page);
  await oneStepView(page);
  await openSimple(page);
  const base = page.getByRole('combobox', { name: /Base, by its in-game name/ });
  await base.fill('Daggerfoot Shoes');
  await page.getByRole('option', { name: /Daggerfoot Shoes/ }).first().click();
  for (const q of ['movement speed', 'increased evasion and energy shield', 'cold resistance']) await want(page, q);
  await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Prefixes first, then suffixes' });
  await find(page).click();
  await answered(page, 300_000);
  expect(await checkHandoffs(page)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('S65 — the overlay: a card taller than the window lands under the strip, its step number and orb in sight', async ({ page }) => {
  const errors = pageErrors(page);
  // The app's window: its own 30 px bar over the page, as scroll padding (overlay-app/preload.cjs).
  await page.setViewportSize({ width: 760, height: 200 });
  await page.addInitScript(() => window.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.setProperty('--ov-bar', '30px');
    document.documentElement.style.scrollPaddingTop = '30px';
    document.body.style.paddingTop = '30px';
  }));
  const { craft, saved } = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/fracture-first-wand.json.gz', import.meta.url))).toString('utf8')) as { craft: string; saved: string };
  await page.route('**/api/share/FractureFirstWandPlan1', (r) => r.fulfill({ contentType: 'application/json', body: saved }));
  await page.goto(`/simple.html?c=${craft}&p=FractureFirstWandPlan1&overlay=1`);
  await expect(page.locator('.ov-step').first()).toBeVisible({ timeout: 120_000 });
  // A result of the part below: its next card is jumped to.
  await page.locator('ol.lv').last().locator('.ov-pick').first().click();
  await page.waitForTimeout(2500); // the scroll, and the check after it (jump.ts)
  const [head, strip] = await page.evaluate(() => [document.querySelector('.sc-flash .ov-head')!.getBoundingClientRect().top, document.querySelector('.ov-strip')!.getBoundingClientRect().bottom]);
  expect(head!).toBeGreaterThanOrEqual(strip!);
  expect(head!).toBeLessThan(strip! + 60);
  expect(errors).toEqual([]);
});

test('S66 — the overlay: “Back” leaves the item on a lock-in card in sight', async ({ page }) => {
  const errors = pageErrors(page);
  await page.setViewportSize({ width: 760, height: 300 });
  const { craft, saved } = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/fracture-first-wand.json.gz', import.meta.url))).toString('utf8')) as { craft: string; saved: string };
  await page.route('**/api/share/FractureFirstWandPlan1', (r) => r.fulfill({ contentType: 'application/json', body: saved }));
  await page.goto(`/simple.html?c=${craft}&p=FractureFirstWandPlan1&overlay=1`);
  await expect(page.locator('.ov-step').first()).toBeVisible({ timeout: 120_000 });
  // The mod is rolled, with three more: the next card is the Fracturing Orb's.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('overlay:copy', { detail: [
    'Item Class: Wands', 'Rarity: Rare', 'Doom Song', 'Acrid Wand', '--------', 'Item Level: 82', '--------',
    '{ Prefix Modifier "Occultist\'s" (Tier: 4) }', '38% more Spell Damage', '{ Prefix Modifier "Opalescent" (Tier: 5) }', '+85 to maximum Mana',
    '{ Suffix Modifier "of the Student" (Tier: 7) }', '+10 to Intelligence', '{ Suffix Modifier "of Absorption" (Tier: 8) }', 'Gain 3 Mana per enemy killed',
  ].join('\n') })));
  const card = page.locator('.lv-lock');
  await expect(card).toBeVisible();
  for (const width of [420, 760, 1000]) { // the narrow layout, the app's own width, and the wide layout
    await page.setViewportSize({ width, height: 300 });
    const [back, item] = await card.evaluate((c) => [c.querySelector('.lv-stepnav-top .lv-big')!.getBoundingClientRect().bottom, c.querySelector('.fl-from .mc')!.getBoundingClientRect().top]);
    expect(item!).toBeGreaterThanOrEqual(back!);
  }
  expect(errors).toEqual([]);
});

test('S67 — a phone: the box an orb’s name opens stays on the screen', async ({ page }) => {
  const errors = pageErrors(page);
  await page.addInitScript(() => localStorage.setItem('simple-plan-view2', 'cards'));
  const { craft, saved } = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/fracture-first-wand.json.gz', import.meta.url))).toString('utf8')) as { craft: string; saved: string };
  await page.route('**/api/share/FractureFirstWandPlan1', (r) => r.fulfill({ contentType: 'application/json', body: saved }));
  await page.goto(`/simple.html?c=${craft}&p=FractureFirstWandPlan1`);
  const orb = page.locator('ol.lv').last().locator('.fl-orb .why-wrap:visible').first();
  await expect(orb).toBeVisible({ timeout: 120_000 });
  for (const width of [360, 390, 760, 1200]) {
    await page.mouse.move(0, 0);
    await page.setViewportSize({ width, height: 844 });
    await expect(orb.locator('.why-pop')).toBeHidden();
    await orb.scrollIntoViewIfNeeded();
    await orb.hover();
    await expect(orb.locator('.why-pop')).toBeVisible();
    const [left, right] = await orb.locator('.why-pop').evaluate((e) => [e.getBoundingClientRect().left, e.getBoundingClientRect().right]);
    expect(left!, `left at ${width}`).toBeGreaterThanOrEqual(0);
    expect(right!, `right at ${width}`).toBeLessThanOrEqual(width);
  }
  expect(errors).toEqual([]);
});

// S64 (several Forgemarks reforged at once) retired 2026-12-16: one mark per reforge, the maintainer's call; the move is
// kept, inactive, and tested in markovForgemark.test.ts.

