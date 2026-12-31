// A card of a long list of cards (the whole plan, the recipe's fold for other rolls), drawn as it nears the screen. A plan
// can hold thousands of cards: a belt's part 2 at a 30 ex base had 3,426, and "Recipe" froze the page for over a minute
// drawing them all, folded away (2026-12-29). Until then its place is an empty row with the card's id, so a link still finds it.
import { useEffect, useRef, useState, type LiHTMLAttributes, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { DRAW_CARD } from './jump.ts';

/** The first cards of a list, drawn at once: most plans have fewer. */
export const DRAWN_AT_ONCE = 40;

/** How far outside the screen a card is drawn, so scrolling at reading speed never meets an empty row. */
const NEAR = '1500px 0px';

export function LateCard({ at, name, row, draw }: {
  /** Its place in the list. */
  at: number;
  /** The card's own key: the empty row carries it too, so the card is drawn into that same row and a jump on its way keeps its target. */
  name: string;
  /** The row's own id and marks, on the empty row as on the card. */
  row: LiHTMLAttributes<HTMLLIElement> & { readonly [data: `data-${string}`]: string | number | undefined };
  /** The card itself: an `<li>` with that same id. */
  draw: () => ReactNode;
}) {
  const [drawn, setDrawn] = useState(() => at < DRAWN_AT_ONCE || typeof IntersectionObserver === 'undefined');
  const el = useRef<HTMLLIElement>(null);
  useDrawWhenNear(el, drawn, setDrawn);
  return drawn ? draw() : <li key={name} {...row} ref={el} className="fl-step fl-late" aria-busy="true" />;
}

function useDrawWhenNear(el: RefObject<HTMLLIElement | null>, drawn: boolean, setDrawn: (v: true) => void): void {
  useEffect(() => {
    const li = el.current;
    if (drawn || !li) return;
    // A jump asks for its card before it measures where to scroll (jump.ts).
    const now = () => flushSync(() => setDrawn(true));
    const near = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setDrawn(true); }, { rootMargin: NEAR });
    near.observe(li);
    li.addEventListener(DRAW_CARD, now);
    return () => { near.disconnect(); li.removeEventListener(DRAW_CARD, now); };
  }, [el, drawn, setDrawn]);
}
