// "Try an example" picks one of the examples (src/simple/examples.ts: the recipes with an example grade) at random;
// tryExample loads the one with `id`. The home page's own example buttons moved into the Craft library (2026-12-04).
import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const recipes = (JSON.parse(readFileSync(new URL('../data/simple/recipes.json', import.meta.url), 'utf8')) as {
  recipes: { id: string; example?: string }[];
}).recipes;
const EXAMPLE_IDS = recipes.filter((r) => r.example !== undefined).map((r) => r.id);

export async function tryExample(page: Page, id: string): Promise<void> {
  const at = EXAMPLE_IDS.indexOf(id);
  expect(at, `${id} is an example`).toBeGreaterThanOrEqual(0);
  const button = page.getByRole('button', { name: 'Try an example' });
  await expect(button).toBeEnabled({ timeout: 60_000 });
  // The next Math.random() lands on this example, then the page's own comes back.
  await page.evaluate((v) => { const real = Math.random; Math.random = () => { Math.random = real; return v; }; }, (at + 0.5) / EXAMPLE_IDS.length);
  await button.click();
}
