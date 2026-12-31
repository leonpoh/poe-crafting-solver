// The page in the player's language down to the step cards (src/lib/gameText.ts, src/simple/GameTextLayer.tsx): the
// planner writes its sentences in English and the page says them in the language as drawn. Presence only, never a cost.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { tryExample } from './examples.ts';

const json = (path: string): Record<string, string> => JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;

test('L1 — languages: a solved plan switched to German shows none of the planner\'s English sentences, and comes back in English', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const [en, de] = [json('data/i18n/phrases/en.json'), json('data/i18n/phrases/de.json')];
  const sentences = new Set(Object.keys(en).filter((k) => !k.startsWith('@') && !k.includes('{') && /\p{L}{3}/u.test(k) && de[k] !== k));
  await page.goto('/simple.html');
  await tryExample(page, 'speed-boots');
  const results = page.getByRole('region', { name: 'Your crafting path' });
  await expect(results.getByRole('button', { name: /^Share this craft$/ })).toBeEnabled({ timeout: 300_000 });
  // By its id: the region's name is said in German too.
  const linesOf = async (): Promise<string[]> => (await page.locator('#plan-result').innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
  // The answer goes on drawing after it can be shared (what to buy, what it lands as): read once it has stopped.
  let last = '';
  await expect.poll(async () => { const was = last; last = (await linesOf()).join('\n'); return last === was; }, { timeout: 120_000, intervals: [3_000] }).toBe(true);
  const english = (await linesOf()).filter((l) => sentences.has(l));
  // A mod's short name on the tier picks and tables ("Life") is English only: another language says the whole mod
  // (finishWords.ts `shortName`), so it is read by its place, not as the planner's sentence of the same word.
  const shortNames = page.locator('#plan-result').locator('li > label[for], th[scope="row"]');
  const shortEnglish = (await shortNames.allInnerTexts()).map((l) => l.trim());
  expect(english.length, 'the planner\'s sentences on the English page').toBeGreaterThan(0);

  await page.locator('.s-lang select').selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  // Said in German: none of those sentences is left, each reads as its German line.
  await expect.poll(async () => (await linesOf()).filter((l) => sentences.has(l)), { timeout: 30_000 }).toEqual([]);
  const german = await linesOf();
  // Or as the page's own wording of it: "Any other suffix" is the page's on an item to buy, the planner's on a card.
  const [pageEn, pageDe] = [json('data/i18n/en.json'), json('data/i18n/de.json')];
  const saidAs = (s: string): (string | undefined)[] => [de[s], ...Object.keys(pageEn).filter((k) => pageEn[k] === s).map((k) => pageDe[k])];
  const shortGerman = (await shortNames.allInnerTexts()).map((l) => l.trim());
  expect(shortGerman.length).toBe(shortEnglish.length);
  shortEnglish.forEach((s, i) => { if (sentences.has(s)) expect(shortGerman[i], `${s} as a mod in German`).toMatch(new RegExp(`\\p{L}+ .*${de[s]}`, 'u')); });
  for (const s of english.filter((l) => !shortEnglish.includes(l))) expect(saidAs(s).some((x) => x !== undefined && german.includes(x)), `${s} in German`).toBe(true);

  // Back to English: the page's own English again.
  await page.locator('.s-lang select').selectOption('en');
  await expect.poll(async () => (await linesOf()).filter((l) => sentences.has(l)).length).toBe(english.length);
  expect(errors).toEqual([]);
});

test('L2 — languages: the top menu stays on one row in every language, from a small window to a wide one', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 800 });
  for (const lang of ['en', 'ko', 'ru', 'pt-BR', 'de', 'zh-CN', 'fr', 'es', 'ja']) {
    await page.goto(`/simple.html?lang=${lang}`);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const width of [1920, 1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.locator('.nav-links .nav-link').evaluateAll((all) => new Set(all.map((a) => (a as HTMLElement).offsetTop)).size), { message: `${lang} at ${width}` }).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang} at ${width} scrolls sideways`).toBe(true);
    }
  }
});
