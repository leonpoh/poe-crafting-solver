import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { OTHER_TOKENS, TOKEN_GROUPS } from './tokens.ts';

// The design reference (design.html) explains every token the site's stylesheets define at :root. A new colour added
// to the site without a line on the reference would leave the next mockup guessing what it is for.

const DIR = 'src/simple';
const rootTokens = (): Set<string> => {
  const out = new Set<string>();
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.css'))) {
    const css = readFileSync(`${DIR}/${f}`, 'utf8');
    for (const block of css.matchAll(/:root\s*{([^}]*)}/g)) {
      for (const m of block[1]!.matchAll(/(--[\w-]+)\s*:/g)) out.add(m[1]!);
    }
  }
  return out;
};
const listed = (): Set<string> => new Set([...TOKEN_GROUPS.flatMap((g) => g.tokens), ...OTHER_TOKENS].map((t) => t.name));

describe('the design reference lists every site token', () => {
  it('every :root token in src/simple/*.css has a line on the reference', () => {
    const missing = [...rootTokens()].filter((t) => !listed().has(t));
    expect(missing).toEqual([]);
  });

  it('every token the reference lists still exists', () => {
    const gone = [...listed()].filter((t) => !rootTokens().has(t));
    expect(gone).toEqual([]);
  });
});

describe('the design reference wears the site\'s stylesheets', () => {
  it('imports the same stylesheets, in the same order, as the simple page', () => {
    const sheets = (f: string): string[] => [...readFileSync(f, 'utf8').matchAll(/import '\.{1,2}\/(?:simple\/)?([\w]+\.css)';/g)].map((m) => m[1]!);
    expect(sheets('src/design/main.tsx').filter((s) => s !== 'design.css')).toEqual(sheets('src/simple/main.tsx'));
  });
});

// The build puts a stylesheet in a CSS file by WHICH pages import it. When one page imported simple.css alone (the
// visitors page, 2026-12-18), simple.css went into a file of its own that the simple page loads AFTER polish.css, and
// every polish.css rule of equal weight lost: step cards' name plates went back to the old font and background.
describe('every page that wears the site\'s stylesheets wears all of them', () => {
  it('a page importing any src/simple stylesheet imports the simple page\'s whole list, in the same order', () => {
    const own = (f: string): string[] => [...readFileSync(f, 'utf8').matchAll(/import '\.\.\/simple\/([\w]+\.css)';/g)].map((m) => m[1]!);
    const site = [...readFileSync('src/simple/main.tsx', 'utf8').matchAll(/import '\.\/([\w]+\.css)';/g)].map((m) => m[1]!);
    const pages = readdirSync('src').filter((d) => d !== 'simple').map((d) => `src/${d}/main.tsx`)
      .filter((f) => { try { return own(f).length > 0; } catch { return false; } });
    expect(pages).toContain('src/visitors/main.tsx');
    for (const f of pages) expect({ page: f, sheets: own(f) }).toEqual({ page: f, sheets: site });
  });
});
