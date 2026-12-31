// When a search ends, its answer comes into view: the plan is drawn below the form, and a player who pressed Find saw
// only the button come back. It used to be looked for in the frame after the plans were set, often before it was drawn
// (8 of 12 watched runs never moved, 2026-12-29), so this waits for the render that draws it.
import { useEffect, useRef, type RefObject } from 'react';
import { calm } from './Calm.tsx';

/** Keys that scroll the page when no box is being typed in. */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);
/** A box the player types in or picks from: the keyboard is theirs, and so is the place they are in. */
const inBox = (el: Element | null): boolean => !!el && el.matches('textarea, select, input:not([type="checkbox"]):not([type="radio"])');

/**
 * Scrolls to `answer` once, when `searching` turns false with an answer on the page. Not when the player scrolled by
 * themselves during the search or is in a box somewhere, nor when the answer's top is already in the upper part of the view.
 */
export function useAnswerInView(searching: boolean, hasAnswer: boolean, answer: RefObject<HTMLElement | null>): void {
  const waiting = useRef(false);
  const moved = useRef(false);
  useEffect(() => {
    if (!searching) return undefined;
    waiting.current = true;
    moved.current = false;
    const scrolled = (): void => { moved.current = true; };
    const key = (e: KeyboardEvent): void => { if (SCROLL_KEYS.has(e.key) && !inBox(document.activeElement) && !(e.key === ' ' && document.activeElement?.matches('button, a, summary'))) scrolled(); };
    // A press on the page's own scroll bar lands on the root element.
    const bar = (e: PointerEvent): void => { if (e.target === document.documentElement) scrolled(); };
    window.addEventListener('wheel', scrolled, { passive: true });
    window.addEventListener('touchmove', scrolled, { passive: true });
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', bar);
    return () => {
      window.removeEventListener('wheel', scrolled);
      window.removeEventListener('touchmove', scrolled);
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', bar);
    };
  }, [searching]);
  useEffect(() => {
    if (searching || !waiting.current) return;
    waiting.current = false;
    const el = answer.current;
    // Hidden: the player is on the library or another page, over the planner.
    if (!hasAnswer || !el || moved.current || inBox(document.activeElement) || el.closest('[hidden]')) return;
    if (el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  }, [searching, hasAnswer, answer]);
}
