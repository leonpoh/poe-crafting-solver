// The translated page forgets elements the page dropped (2026-12-19).
//
// The layer keeps every text node and element attribute it has said, with its English, so a change of language can
// start from the English again. It forgot dropped TEXT nodes once it held more than its limit, but never dropped
// ELEMENTS: each step card, item box or table row with a translated title or aria-label stayed in its map for the whole
// visit, and with it the whole subtree the page had removed.
import { describe, it, expect, afterEach } from 'vitest';
import { sayPage, keptCounts, forgetAll } from './GameTextLayer.tsx';
import type { TextTranslator } from '../lib/gameText.ts';

const upper: TextTranslator = { say: (s) => s.toUpperCase(), mod: () => undefined, name: () => undefined };
/** Lets the MutationObserver run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('sayPage', () => {
  afterEach(() => { forgetAll(); document.body.innerHTML = ''; });

  it('forgets elements the page dropped once it holds more than its limit', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const stop = sayPage(root, upper, 5);
    for (let i = 0; i < 8; i++) {
      const b = document.createElement('button');
      b.setAttribute('aria-label', `card ${i}`);
      root.append(b);
    }
    await settle();
    expect(root.querySelector('button')?.getAttribute('aria-label')).toBe('CARD 0');
    expect(keptCounts().attrs).toBe(8);
    root.replaceChildren();
    const b = document.createElement('button');
    b.setAttribute('aria-label', 'next card');
    root.append(b);
    await settle();
    stop();
    // Only the element still on the page is kept.
    expect(keptCounts().attrs).toBe(1);
    expect(b.getAttribute('aria-label')).toBe('NEXT CARD');
  });

  it('forgets dropped text nodes the same way', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const stop = sayPage(root, upper, 5);
    for (let i = 0; i < 8; i++) root.append(document.createElement('p'));
    root.querySelectorAll('p').forEach((p, i) => { p.textContent = `line ${i}`; });
    await settle();
    expect(keptCounts().texts).toBe(8);
    root.replaceChildren();
    const p = document.createElement('p');
    p.textContent = 'last line';
    root.append(p);
    await settle();
    stop();
    expect(keptCounts().texts).toBe(1);
  });
});
