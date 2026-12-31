// A jump to a card scrolls again once it has settled (jump.ts): only the newest one may.
import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { jumpTo, GLOW } from './jump.ts';

beforeEach(() => { vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'clearTimeout', 'performance', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

/** A card that sits far from where a jump puts it, so every check scrolls it again. */
const card = (scrolled: string[], name: string): HTMLElement => {
  const el = document.createElement('div');
  el.scrollIntoView = () => { scrolled.push(name); };
  document.body.append(el);
  return el;
};

it('a jump while the one before is still settling leaves the page on the newer card', () => {
  const scrolled: string[] = [];
  const a = card(scrolled, 'a'), b = card(scrolled, 'b');
  jumpTo(a);
  vi.advanceTimersByTime(100);
  expect(scrolled).toEqual(['a']);
  jumpTo(b);
  vi.advanceTimersByTime(100);
  expect(scrolled).toEqual(['a', 'b']);
  // The first jump's own check, 1.5 s after it, or as the newer scroll ends: it took the page back to the card left.
  window.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(3000);
  expect(scrolled.slice(2)).not.toContain('a');
  expect(scrolled.at(-1)).toBe('b');
  expect(b).toHaveClass(GLOW);
});

it('two jumps at once go to the last one alone', () => {
  const scrolled: string[] = [];
  jumpTo(card(scrolled, 'a'));
  jumpTo(card(scrolled, 'b'));
  vi.advanceTimersByTime(3000);
  expect(scrolled).not.toContain('a');
  expect(document.documentElement).not.toHaveClass('jump-measure');
});

it('a player who scrolls by hand is not pulled back to the card', () => {
  for (const by of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    const scrolled: string[] = [];
    jumpTo(card(scrolled, 'a'));
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new Event(by));
    vi.advanceTimersByTime(3000);
    expect(scrolled, by).toEqual(['a']);
  }
});

it('the keyboard goes on from the card jumped to, not from the button of the part left behind', () => {
  const left = document.createElement('button');
  document.body.append(left);
  const to = card([], 'a'), back = document.createElement('button');
  to.append(back);
  left.focus();
  jumpTo(to);
  vi.advanceTimersByTime(100);
  expect(document.activeElement).toBe(to);
  // Back pressed twice in a row: its own card's button keeps the focus.
  back.focus();
  jumpTo(to);
  vi.advanceTimersByTime(100);
  expect(document.activeElement).toBe(back);
  // Nor out of a box being typed in.
  const box = document.createElement('input');
  document.body.append(box);
  box.focus();
  jumpTo(to);
  vi.advanceTimersByTime(100);
  expect(document.activeElement).toBe(box);
});

it('goes straight to a card far down a list whose cards are not drawn yet, instead of gliding past them all', () => {
  const how: unknown[] = [];
  const to = card([], 'a');
  to.scrollIntoView = (o) => { how.push((o as ScrollIntoViewOptions).behavior); };
  to.getBoundingClientRect = () => new DOMRect(0, 100 * window.innerHeight, 100, 100);
  jumpTo(to);
  vi.advanceTimersByTime(20);
  vi.advanceTimersByTime(20);
  expect(how[0]).toBe('smooth');
  const late = document.createElement('li');
  late.className = 'fl-late';
  document.body.append(late);
  how.length = 0;
  jumpTo(to);
  vi.advanceTimersByTime(40);
  expect(how[0]).toBe('auto');
});
