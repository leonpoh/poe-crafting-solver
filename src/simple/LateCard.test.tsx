// The cards of a long list are drawn as they near the screen: a plan of 3,426 cards froze the page for over a minute (2026-12-29).
import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DRAWN_AT_ONCE, LateCard } from './LateCard.tsx';
import { jumpTo } from './jump.ts';

afterEach(() => { vi.unstubAllGlobals(); });

const list = (n: number) => render(
  <ol>{Array.from({ length: n }, (_, i) => (
    <LateCard key={i} name={`k${i}`} at={i} row={{ id: `c-${i}`, 'data-recipe-row': `1.${i + 1}` }}
      draw={() => <li key={`k${i}`} id={`c-${i}`} className="fl-step" data-recipe-row={`1.${i + 1}`}>card {i}</li>} />
  ))}</ol>);

/** A browser that says which rows are near only when told. */
const seeing = () => {
  const near = new Map<Element, () => void>();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly on: (e: { isIntersecting: boolean }[]) => void) {}
    observe(el: Element) { near.set(el, () => this.on([{ isIntersecting: true }])); }
    disconnect() {}
  });
  return near;
};

it('draws the first cards of a long list, and the rest as they near the screen or are jumped to', () => {
  const near = seeing();
  const { container } = list(3426);
  const said = () => [...container.querySelectorAll('li')].filter((l) => l.textContent).length;
  // Every card has its place, so a link still finds it.
  expect(container.querySelectorAll('li[data-recipe-row]')).toHaveLength(3426);
  expect(said()).toBe(DRAWN_AT_ONCE);
  const row = document.getElementById('c-100')!;
  act(() => near.get(row)!());
  expect(document.getElementById('c-100')).toHaveTextContent('card 100');
  const far = document.getElementById('c-3000')!;
  far.scrollIntoView = () => {};
  act(() => jumpTo(far));
  // The same row, drawn: the scroll on its way to it keeps its target.
  expect(document.getElementById('c-3000')).toBe(far);
  expect(far).toHaveTextContent('card 3000');
  expect(said()).toBe(DRAWN_AT_ONCE + 2);
});

it('draws every card at once in a browser that cannot say which are near', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  expect(list(60).container.querySelectorAll('.fl-late')).toHaveLength(0);
});
