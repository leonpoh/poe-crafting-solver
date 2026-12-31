// Scroll to a card of the plan and light it up until the next jump.
//
// The plan's rows use `content-visibility: auto`: a row that has never been on screen is laid out at a
// 280 px guess until it nears the view. A scroll aimed at a row far away is worked out from those guesses,
// and as the rows on the way render at their real size the page shifts under it, so a jump to 2.1 could
// land on 2.9. Before scrolling, every row on the page is laid out once (`jump-measure` turns the skipping
// off for one frame), which makes the browser remember each row's real size; once the scroll settles it is
// checked and corrected if anything still moved.

/** The class of the card last jumped to. */
export const GLOW = 'sc-flash';

/** Asks a card not drawn yet (LateCard.tsx) to draw itself now. */
export const DRAW_CARD = 'draw-card';

/** The newest jump. One asked for while an older one was still on its way ends that one: the older one's check, 1.5 s on or as
 *  the newer scroll ended, took the page back to the card the player had left (2026-12-29). */
let latest = 0;

/** Scroll `el` to the middle of the view (or its top to the top, `at: 'start'`) and light it up; it stays lit until the
 *  next jump. A card too tall for the middle goes to its top, below the bars that stick there (`--jump-clear`, simple.css):
 *  on a phone nearly every card is, and a jump landed among its results, the item and the orb above the screen (2026-12-29).
 *  Decided here, once every row has its real size: before that a card never yet on screen measured its 280 px guess. */
export function jumpTo(el: HTMLElement, at: 'center' | 'start' = 'center'): void {
  const root = document.documentElement;
  const mine = ++latest;
  el.dispatchEvent(new Event(DRAW_CARD));
  root.classList.add('jump-measure');
  void el.getBoundingClientRect(); // lay every row out at its real size now
  // Two frames: the browser records a row's real size at the end of a rendered frame, after layout.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (mine !== latest) return;
    root.classList.remove('jump-measure');
    takeFocus(el);
    el.style.scrollMarginTop = 'var(--jump-clear, 12px)';
    // The overlay app's bar is scroll padding on the page (overlay-app/preload.cjs): the browser adds it to the margin.
    const clear = (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) + (parseFloat(getComputedStyle(root).scrollPaddingTop) || 0);
    const top = at === 'start' || (window.innerHeight - el.getBoundingClientRect().height) / 2 < clear;
    if (!top) el.style.scrollMarginTop = '';
    // Far down a list of cards not drawn yet, straight there: gliding past thousands draws them on the way, each growing under
    // the scroll, and the jump ended screens away from its card.
    const far = Math.abs(el.getBoundingClientRect().top) > 10 * window.innerHeight && document.querySelector('.fl-late') !== null;
    const smooth = !far && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: top ? 'start' : 'center' });
    settle(el, smooth, () => mine === latest, top ? clear : undefined, far ? 3 : 0);
    glow(el);
  }));
}

/**
 * The keyboard goes with the jump. Enter on "Go on to part 2" left the focus on part 1's button, so the next Tab took the page
 * back to part 1 (2026-12-29). Not out of a box being typed in, nor off a button of the card itself: Back pressed twice in a row.
 */
function takeFocus(el: HTMLElement): void {
  const on = document.activeElement;
  if (on && (el.contains(on) || on.matches('input, textarea, select, [contenteditable]'))) return;
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/** What a player scrolls by hand with. */
const BY_HAND = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;

/**
 * After the scroll ends, put the card back in the middle (or `top` px from the top) if the page moved under it. Never once the
 * player scrolls: where the card already sat in place nothing scrolled, no scroll ended, and the check 1.5 s on pulled the
 * page back from the results they had scrolled down to (2026-12-29).
 * `looks`: how often to look again, for a card whose neighbours are only drawn once it is on screen (LateCard.tsx).
 */
function settle(el: HTMLElement, smooth: boolean, newest: () => boolean, top?: number, looks = 0): void {
  let tries = 0;
  let byHand = false;
  const hand = () => { byHand = true; for (const e of BY_HAND) window.removeEventListener(e, hand); };
  for (const e of BY_HAND) window.addEventListener(e, hand, { passive: true });
  const check = () => {
    if (byHand || !newest()) { hand(); return; }
    const r = el.getBoundingClientRect();
    const off = top === undefined ? r.top + r.height / 2 - window.innerHeight / 2 : r.top - top;
    if (Math.abs(off) > 24 && tries++ < 3) {
      el.scrollIntoView({ behavior: 'auto', block: top === undefined ? 'center' : 'start' });
      requestAnimationFrame(check);
    } else if (looks-- > 0) { tries = 0; window.setTimeout(() => { if (typeof window !== 'undefined') check(); }, 400); } else hand();
  };
  if (!smooth) { requestAnimationFrame(check); return; }
  // Smooth: check when the scroll ends, or after a while if the browser has no scrollend or nothing scrolled.
  let done = false;
  // The timer can outlive the page (a test's jsdom torn down under it): then there is nothing to check.
  const once = () => { if (done || typeof window === 'undefined') return; done = true; window.removeEventListener('scrollend', once); check(); };
  window.addEventListener('scrollend', once);
  window.setTimeout(once, 1500);
}

function glow(el: HTMLElement): void {
  for (const old of document.querySelectorAll(`.${GLOW}`)) old.classList.remove(GLOW);
  void el.offsetWidth; // restart the animation when the same card is picked twice
  el.classList.add(GLOW);
}
