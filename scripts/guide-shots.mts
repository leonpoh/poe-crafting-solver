/**
 * The how-to guide's pictures (public/guide/*.png), taken from the built home page so they show what players see.
 * Run after `npm run build`: `npx tsx scripts/guide-shots.mts`. It serves dist/ (e2e/serve-dist.mjs), opens the page
 * with a sample craft (speed boots, tier 1 to 4), works out its plan in the page, and crops each panel.
 * Retake them whenever a panel the guide shows changes.
 */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import { encodeCraft, SHARE_PARAM } from '../src/simple/share.ts';

const PORT = 4179;
const OUT = new URL('../public/guide/', import.meta.url).pathname;
const craft = encodeCraft({
  startMode: 'white', baseId: 'Boots_dex_int', baseName: 'Bladed Shoes', level: 82, startText: '',
  targets: [
    { modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 4 },
    { modId: 'Boots_dex_int/IncreasedLife', tierDisplay: 4 },
    { modId: 'Boots_dex_int/FireResistance', tierDisplay: 4 },
  ],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto',
});

const server = spawn('node', ['e2e/serve-dist.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch();
try {
  // Phone-ish width, so the panels stack at their own height and the plan reads in one column.
  const page = await browser.newPage({ viewport: { width: 560, height: 1000 }, deviceScaleFactor: 1.5 });
  // The walkthrough would sit over the panels: mark both as seen first.
  await page.goto(`http://localhost:${PORT}/simple.html`);
  await page.evaluate(() => { localStorage.setItem('poe2htc.simple.tour.intro.v1', '1'); localStorage.setItem('poe2htc.simple.tour.follow.v1', '1'); });
  await page.goto(`http://localhost:${PORT}/simple.html?${SHARE_PARAM}=${craft}`);
  await page.locator('[data-tour="start"]').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  // Item and currency art that could not load (a machine with no route to the art host) is left out, not drawn broken.
  // eslint-disable-next-line no-undef -- runs in the page, not in Node
  const hideBroken = () => page.evaluate(() => { for (const i of document.images) if (i.complete && i.naturalWidth === 0) i.style.visibility = 'hidden'; });
  /** A shot of the page from the top of `from` to the bottom of `to`, full width of `from`. */
  async function between(path: string, from: string, to: string, extra = 16): Promise<void> {
    await hideBroken();
    // eslint-disable-next-line no-undef -- runs in the page, not in Node
    const y0 = await page.locator(from).first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
    const x0 = await page.locator(from).first().evaluate((e) => e.getBoundingClientRect().left);
    const w = await page.locator(from).first().evaluate((e) => e.getBoundingClientRect().width);
    // eslint-disable-next-line no-undef -- runs in the page, not in Node
    const y1 = await page.locator(to).first().evaluate((e) => e.getBoundingClientRect().bottom + window.scrollY);
    await page.screenshot({ path, fullPage: true, clip: { x: x0, y: y0, width: w, height: y1 - y0 + extra } });
  }
  await between(`${OUT}start.png`, '[data-tour="start"]', '[data-tour="start"] .s-cardwrap');
  await between(`${OUT}mods.png`, '[data-tour="want"]', '[data-tour="want"] table.s-targets');
  await page.locator('[data-tour="run"]').click();
  const start = page.locator('[data-tour="start-crafting"]');
  await start.waitFor({ timeout: 600_000 });
  await page.waitForTimeout(1000);
  await between(`${OUT}cost.png`, '.s-headline', '.s-headline');
  // The first step's card: its heading down to the first move under How to do it.
  await page.locator('[data-tour="how"]').first().evaluate((how) => {
    // eslint-disable-next-line no-undef -- runs in the page, not in Node
    let e: Element | null = how.parentElement;
    while (e && !e.querySelector(':scope > h2')) e = e.parentElement;
    e?.setAttribute('data-shot', 'step');
  });
  await between(`${OUT}plan.png`, '[data-shot="step"]', '[data-tour="how"]', 420);
  await start.click();
  await page.getByText('What did you get?').waitFor();
  await page.waitForTimeout(600);
  await hideBroken();
  // The craft-along card itself, not the dimmed page around it.
  await page.locator('.f-card').screenshot({ path: `${OUT}follow.png` });
} finally {
  await browser.close();
  server.kill();
}
console.log('guide pictures written to', OUT);
