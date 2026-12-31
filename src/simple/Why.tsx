// A bit of a step card that explains itself: rest the mouse on it (or Tab to it) and a small box opens beside
// it; on a phone, hold a finger on it for about half a second and the same words open in a sheet along the
// bottom of the screen. A plain tap or click still does what it always did. The words stay in the page while
// closed, so a screen reader reads them as the trigger's description.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { WhyText } from './why.ts';

const OPEN_DELAY = 300;
const CLOSE_DELAY = 150;
const HOLD = 450;
/** A finger that moves this far is scrolling, not holding. */
const SLOP = 10;
/** The room left between the box and the card's edge. */
const EDGE = 8;

export function WhyBody({ text }: { text: WhyText }) {
  return (
    <>
      <b className="why-title">{text.title}</b>
      {text.lines.map((l, i) => <span key={i} className="why-line">{l}</span>)}
      {text.rows.length > 0 && (
        <span className="why-rows">
          {text.rows.map((r, i) => (
            <span key={i} className={r.mine ? 'why-row why-mine' : 'why-row'}><span>{r.label}</span><b>{r.cost}</b></span>
          ))}
        </span>
      )}
    </>
  );
}

export function Why({ text, children, className = '' }: { text: WhyText; children: ReactNode; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState<null | 'pop' | 'sheet'>(null);
  const timer = useRef<number | undefined>(undefined);
  const hold = useRef<{ x: number; y: number } | null>(null);
  const swallow = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const gotIt = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const clear = () => { if (timer.current !== undefined) window.clearTimeout(timer.current); timer.current = undefined; };
  const later = (ms: number, f: () => void) => { clear(); timer.current = window.setTimeout(f, ms); };
  useEffect(() => clear, []);
  useEffect(() => {
    if (open !== 'sheet') return;
    gotIt.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  // The card cuts off what sticks out of it (`.lv-one`): on the results at its right edge the box lost its costs (2026-12-30). Moved in by as much.
  useLayoutEffect(() => {
    const box = pop.current;
    if (open !== 'pop' || !box) return;
    box.style.marginLeft = '';
    const card = box.closest('.lv-one')?.getBoundingClientRect();
    const over = box.getBoundingClientRect().right + EDGE - Math.min(card?.right ?? Infinity, document.documentElement.clientWidth);
    if (over > 0) box.style.marginLeft = `${-over}px`;
  }, [open]);
  const closeSheet = () => { setOpen(null); trigger.current?.focus({ preventScroll: true }); };

  const down = (e: RPointerEvent) => {
    if (e.pointerType === 'mouse') return;
    hold.current = { x: e.clientX, y: e.clientY };
    later(HOLD, () => {
      hold.current = null;
      // The release sends a click, and it lands on whatever is under the finger then: the sheet's shade. That one
      // click is eaten, wherever it lands; if none comes (the finger slid off), the next real tap is not.
      swallow.current = true;
      window.setTimeout(() => { swallow.current = false; }, 1000);
      setOpen('sheet');
    });
  };
  const move = (e: RPointerEvent) => {
    const h = hold.current;
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP) { hold.current = null; clear(); }
  };
  const up = () => { if (hold.current) { hold.current = null; clear(); } };

  return (
    <span className={`why-wrap ${className}`}
      onMouseEnter={() => { if (open !== 'sheet') later(open ? 0 : OPEN_DELAY, () => setOpen('pop')); }}
      onMouseLeave={() => { if (open === 'pop' || timer.current !== undefined) later(CLOSE_DELAY, () => setOpen((o) => (o === 'pop' ? null : o))); }}>
      <button ref={trigger} type="button" className="why" aria-describedby={id}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setOpen('pop'); }}
        onBlur={() => setOpen((o) => (o === 'pop' ? null : o))}
        onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(null); } }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        // A hold opens the sheet; the click the finger's release sends must not also follow the result's link.
        onClickCapture={(e) => { if (swallow.current) { swallow.current = false; e.preventDefault(); e.stopPropagation(); } }}
        onContextMenu={(e) => { if (hold.current || swallow.current) e.preventDefault(); }}>
        {children}
      </button>
      <span ref={pop} role="tooltip" id={id} className="why-pop" hidden={open !== 'pop'}><WhyBody text={text} /></span>
      {open === 'sheet' && createPortal(
        <div className="why-sheet-wrap">
          <button type="button" className="why-shade" aria-label="Close" onClick={() => { if (swallow.current) { swallow.current = false; return; } closeSheet(); }} />
          <div className="why-sheet" role="dialog" aria-modal="true" aria-label={text.title}>
            <WhyBody text={text} />
            <button ref={gotIt} type="button" className="why-ok" onClick={closeSheet}>Got it</button>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

/** Whether this screen has no mouse to hover with: the tip then says "hold" instead of "rest your mouse". */
export function touchOnly(): boolean {
  try { return window.matchMedia('(hover: none)').matches; } catch { return false; }
}
