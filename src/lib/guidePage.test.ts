// The how-to guide (public/guide/index.html) quotes the home page's buttons and labels by name. It is plain HTML,
// so nothing else notices when one is renamed: this checks each quoted name is still in the English catalog, and
// that every picture it shows is in the build.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { EN } from './i18n.ts';

const html = readFileSync('public/guide/index.html', 'utf8');
const words = Object.values(EN).join('\n');

describe('the how-to guide', () => {
  it('quotes only names the page still shows', () => {
    const quoted = [...html.matchAll(/<b class="ui">([^<]+)<\/b>/g)].map((m) => m[1]!.trim());
    expect(quoted.length).toBeGreaterThan(20);
    const missing = quoted.filter((q) => !words.includes(q));
    expect(missing, 'renamed on the page? update public/guide/index.html').toEqual([]);
  });

  it('shows only pictures that ship, each with words for a screen reader', () => {
    const imgs = [...html.matchAll(/<img src="([^"]+)" alt="([^"]*)"/g)];
    expect(imgs.length).toBeGreaterThan(0);
    for (const [, src, alt] of imgs) {
      expect(existsSync(`public${src}`), src).toBe(true);
      if (src !== '/icon.svg') expect(alt!.length, src).toBeGreaterThan(10);
    }
  });

  it('names itself canonical on this site', () => {
    expect(html).toContain('<link rel="canonical" href="https://poecraftingsolver.com/guide/" />');
  });
});
