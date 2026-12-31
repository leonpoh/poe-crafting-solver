import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Part 0's two bought ways (2026-12-30): the row went by the screen's width, but the plan's column is narrow on a laptop
// (side panels both sides), so the price box left the words 0 px on a 1280 px screen and 54 px on a 1366 px one: one word
// a line. jsdom lays nothing out, so this reads the rule: the row goes by its own width, the price box under the words.
it('puts the price box of a bought way under its words where the plan\'s column is narrow', () => {
  const css = readFileSync('src/simple/stepZeroWays.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.zw\s*\{[^}]*container:\s*zw \/ inline-size/);
  const narrow = /@container zw \(max-width: (\d+)px\) \{([\s\S]*?)\n {2}\}/.exec(css);
  // The words' column is what the price box (420), the cost (152), two gaps and the padding leave: 800 - 652 = 148 px.
  expect(Number(narrow?.[1])).toBeGreaterThanOrEqual(800);
  expect(narrow?.[2]).toMatch(/\.zw-list > li\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\) 9\.5em/);
  expect(narrow?.[2]).toMatch(/\.fb-price\s*\{\s*grid-column:\s*1;\s*grid-row:\s*2/);
});
