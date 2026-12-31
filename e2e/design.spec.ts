import { test, expect } from '@playwright/test';

/**
 * THE DESIGN REFERENCE (design.html, src/design/): the page every mockup starts from draws the site's own pieces: the
 * site menu, the item box, a step card with its results, the library's cards, and a swatch per colour read from the
 * live stylesheet. Like the other e2e files, this checks that they APPEAR, not how they look.
 */
test('DESIGN-1 — the design reference draws the real menu, item box, step card, library cards and colours', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/design.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Design reference' })).toBeVisible();
  await expect(page.locator('.nav-bar')).toBeVisible();
  await expect(page.locator('#discord .s-discord-join')).toBeVisible();
  await expect(page.locator('#item .ic')).toHaveCount(4);
  // The grouped goal draws its "any N of" groups as framed blocks.
  await expect(page.locator('#item .ic-group-head')).toHaveText(['Any 1 of these 3', 'Any 1 of these 3', 'Any 2 of these 5']);
  await expect(page.locator('#step .lv-one')).toBeVisible();
  await expect(page.locator('#step .fl-out').first()).toBeVisible();
  await expect(page.locator('#buy .bi-offer').first()).toBeVisible({ timeout: 60_000 });
  await page.locator('#bases').getByRole('button', { name: 'Find bases to fracture' }).click({ timeout: 60_000 });
  await page.locator('#bases .fb-price input').first().fill('0.1');
  await page.locator('#bases').getByRole('button', { name: 'Compare 1 base' }).click();
  await expect(page.locator('#bases .fb-best .mc')).toBeVisible();
  await expect(page.locator('#library .lib-card')).toHaveCount(3, { timeout: 60_000 });
  // Every swatch carries the value the stylesheet sets: an empty one means a token the reference names is gone.
  const values = await page.locator('.dr-val').allTextContents();
  expect(values.length).toBeGreaterThan(20);
  expect(values.filter((v) => !/^#[0-9a-f]{3,8}$/i.test(v.trim()))).toEqual([]);
  // A phone draws it without scrolling sideways.
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(errors).toEqual([]);
});
