import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

// A background pinned to the window (`background-attachment: fixed`, or `fixed` in the `background` shorthand) makes
// the browser repaint the whole element on every scroll frame. On the body that is the whole page: a long recipe
// scrolled at ~8 frames a second (2026-12-18). A fixed backdrop goes on a `position: fixed` layer of its own instead
// (`body::before` in simple.css), which the browser moves without repainting.

const DIR = 'src/simple';
const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('no stylesheet pins a background to the window', () => {
  it('no background in src/simple/*.css is attached `fixed`', () => {
    const found: string[] = [];
    for (const f of readdirSync(DIR).filter((x) => x.endsWith('.css'))) {
      const css = stripComments(readFileSync(`${DIR}/${f}`, 'utf8'));
      for (const m of css.matchAll(/background(?:-attachment)?\s*:([^;}]*)/g)) {
        if (/\bfixed\b/.test(m[1]!)) found.push(`${f}: ${m[0].replace(/\s+/g, ' ').slice(0, 80)}`);
      }
    }
    expect(found).toEqual([]);
  });
});

// A row off screen keeps the size it had when it was last drawn (`content-visibility: auto`), its width too: a plan opened on a
// phone lying down stayed as wide once the phone was upright, and the page scrolled sideways (390 px, 2026-12-29).
describe('a plan\'s rows never widen its list', () => {
  it('the list of rows gives its one column the screen\'s width', () => {
    const css = stripComments(readFileSync(`${DIR}/simple.css`, 'utf8'));
    expect(css).toMatch(/\.fl-step\s*\{[^}]*content-visibility:\s*auto/);
    expect(css).toMatch(/\.fl\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
});
