// A page the browser translates (src/lib/translateGuard.ts). Chrome and Edge translate by swapping every text
// node for <font> elements of their own; React still holds the old text node, and its next update that removes
// one threw "not a child" and left a blank white page. Without the guard this test failed on "Start crafting".
import { test, expect, type Page } from '@playwright/test';

/** What Chrome's translator does to the page: every text node becomes <font><font>…</font></font>, and new text too. */
function translateLikeChrome(): void {
  const skip = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'OPTION', 'TITLE']);
  const swap = (root: Node): void => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p || skip.has(p.tagName) || p.closest('font') || !n.nodeValue?.trim()) continue;
      nodes.push(n as Text);
    }
    for (const n of nodes) {
      const outer = document.createElement('font');
      const inner = document.createElement('font');
      inner.textContent = n.nodeValue; // same words, so the test can still find its buttons
      outer.appendChild(inner);
      n.parentNode!.replaceChild(outer, n);
    }
  };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; swap(document.body); }, 50);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  swap(document.body);
}

const results = (page: Page) => page.getByRole('region', { name: 'Your crafting path' });

test('T1 — a translated page solves a craft and walks its moves without going blank', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/simple.html');
  const search = page.getByPlaceholder(/search for a mod to add/);
  await expect(search).toBeEnabled({ timeout: 60_000 });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.count()) await skip.first().click();
  await page.evaluate(translateLikeChrome);

  for (const q of ['cold resistance', 'life']) {
    await search.fill(q);
    await page.locator('.s-pickrow').first().click();
  }
  await page.getByRole('button', { name: 'Find the cheapest way' }).click();
  const go = page.getByRole('button', { name: 'Start working it out' });
  // The "Before it starts" popup, where the test's saved settings still ask it.
  await page.waitForTimeout(1_000);
  if (await go.isVisible()) await go.click();
  await expect(results(page).getByRole('button', { name: /^Share this craft$/ })).toBeEnabled({ timeout: 240_000 });

  // The first price enables Share while the page still weighs the other plan shapes, and a cheaper one redraws the
  // cards (a click then lands on a card that is gone): wait until the plan has stopped changing for three seconds.
  let last = -1;
  let calm = 0;
  for (let t = 0; t < 180 && calm < 3; t++) {
    const len = await results(page).evaluate((el) => el.innerHTML.length);
    calm = len === last ? calm + 1 : 0;
    last = len;
    await page.waitForTimeout(1_000);
  }
  // Open and close the odds' explanations on the step cards: each shows or hides text React then removes.
  for (let i = 0; i < 4; i++) {
    await results(page).locator('button.why:visible').nth(i % 2).click({ timeout: 5_000 });
    await page.waitForTimeout(300);
  }
  expect(errors).toEqual([]);
  // Then the plan one move at a time: Start crafting goes to the step cards (2026-12-07; it was a window of its own).
  await results(page).getByRole('button', { name: 'Start crafting' }).first().click();
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Click what each move gave, so the card changes under the translator.
  for (let i = 0; i < 4; i++) {
    const answer = results(page).locator('.lv-one .fl-out.fl-go:visible').first();
    if (!(await answer.count())) break;
    await answer.locator('.fl-next').click({ timeout: 5_000 });
    await page.waitForTimeout(300);
  }
  // The page went blank about half a minute after this, when the craft's later work redrew the card under the
  // craft-along window (measured 2026-12-04: about 70 s after Find). Give it 90 s, stopping early on a crash.
  for (let waited = 0; waited < 90_000 && errors.length === 0; waited += 1_000) await page.waitForTimeout(1_000);
  expect(errors).toEqual([]);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

// The simulator is a page of its own (src/simulator/main.tsx) and had no guard: a visitor's Edge hit this 2026-12-26.
test('T2 — a translated simulator keeps rolling orbs without going blank', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/simulator/index.html');
  const use = page.locator('.sim-use').first();
  await expect(use).toBeVisible();
  await page.evaluate(translateLikeChrome);
  for (const key of ['f', 'f', 'q', 'e', 'r', 'f', 'q']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
  }
  expect(errors).toEqual([]);
  await expect(use).toBeVisible();
});
