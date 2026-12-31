import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The whole plan on a phone (2026-12-29): each result was half the row less its gap, but at least 150 px. Two of those
// and their gap missed a 390 px phone by 8 px, so every result stood alone in the left half. jsdom lays nothing out, so
// this reads the rule: the columns share the row (`1fr`), and a result has no least width of its own.
describe('a phone draws the whole plan\'s results across the whole row', () => {
  const css = readFileSync('src/simple/simple.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const phone = /@media \(max-width: 900px\) \{([\s\S]*?)\n\}/.exec(css)![1]!;
  it('shares the row out among the columns that fit', () => {
    expect(phone).toMatch(/\.fl-outs\s*\{[^}]*display:\s*grid[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*\d+px\),\s*1fr\)\)/);
    expect(/\.fl-out\s*\{([^}]*)\}/.exec(phone)![1]).toMatch(/min-width:\s*0/);
  });
});

describe('what a narrow box cuts', () => {
  const read = (f: string) => readFileSync(`src/simple/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // German's "neu anfangen 17%" ran out of its map card: the words shorten, the chance never does.
  it('is not a chance on the plan map: the words before it shorten', () => {
    const map = read('planMap.css');
    expect(/\.pm-chips \.pm-chip\s*\{([^}]*)\}/.exec(map)?.[1]).toMatch(/display:\s*flex.*min-width:\s*0/);
    expect(/\.pm-chip-word\s*\{([^}]*)\}/.exec(map)?.[1]).toMatch(/text-overflow:\s*ellipsis/);
    expect(readFileSync('src/simple/PlanMap.tsx', 'utf8')).toMatch(/pm-chip-word">start over<\/span> \{pct\(restart\)\}/);
  });
});

// "Show the whole plan" took a tap on 22px of text (a scan on a phone, 2026-12-29): the area around it takes the tap too.
describe('what a finger can hit', () => {
  it('is about 44px around the plan\'s plain links, on a screen with no mouse', () => {
    const css = readFileSync('src/simple/simple.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const touch = [...css.matchAll(/@media \(hover: none\) \{([\s\S]*?)\n\}/g)].map((x) => x[1]).join('');
    for (const link of ['.lv-mode .sc-link', '.lv-pill .sc-link', '.lv-next .sc-link', '.rc-clear', '.rc-buy-link']) expect(touch).toContain(`${link}::after`);
    expect(touch).toMatch(/\.rc-buy-link::after \{[^}]*position: absolute; inset: -11px/);
  });
});
