// The first-visit walkthrough (the maintainer's call, 2026-12-01): a few short notes that light up one part of the
// page at a time, so a new player learns where to start, how to add mods and how to follow a craft.
//
// Two walkthroughs, each shown once per browser: `intro` on the first visit to the plain page (never over a shared
// plan, a library link or a creator's link: that visitor came to see a plan), and `follow`, which no longer starts on
// its own (a line under Start crafting says it instead, 2026-12-05). The menu's "How it works" plays `intro` again at any time.
//
// It only points: it sits over the page, changes nothing under it and solves nothing. A part it can't find on the
// page (a step whose button isn't drawn) is skipped, never pointed at empty space.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from './I18n.tsx';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';

export type TourName = 'intro' | 'follow';

/** One note: the part of the page it lights (`data-tour` on that element) and its catalog keys. */
export interface TourStep { readonly target: string; readonly key: string }

export const TOURS: Readonly<Record<TourName, readonly TourStep[]>> = {
  // Four notes, the example first (2026-12-05 review: five notes opened over the page, and the way in for a player
  // who isn't sure came last). The prices panel explains itself.
  intro: [
    { target: 'example', key: 'tour.example' },
    { target: 'start', key: 'tour.start' },
    { target: 'want', key: 'tour.want' },
    { target: 'run', key: 'tour.run' },
  ],
  follow: [
    { target: 'start-crafting', key: 'tour.follow' },
    { target: 'how', key: 'tour.how' },
  ],
};

const seenKey = (name: TourName): string => `${PREFS_PREFIX}simple.tour.${name}.v1`;

/** Whether this browser has seen (or skipped) a walkthrough. Storage blocked: say seen, so it never nags. */
export function tourSeen(name: TourName): boolean {
  try { return localStorage.getItem(seenKey(name)) === '1'; } catch { return true; }
}
export function markTourSeen(name: TourName): void {
  try { localStorage.setItem(seenKey(name), '1'); } catch { /* storage blocked: tourSeen already says seen */ }
}

const PAD = 6;           // the lit box's margin around its part, px
const NARROW = 640;      // below this the note sits at the bottom of the screen
const GAP = 12;          // between the lit part and the note, px
const NOTE_W = 360;

interface Box { top: number; left: number; width: number; height: number }

const find = (target: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-tour="${target}"]`);

/** The steps whose part is on the page now, in order. */
export const presentSteps = (steps: readonly TourStep[]): TourStep[] => steps.filter((s) => find(s.target) !== null);

export function Walkthrough({ name, onClose }: { name: TourName; onClose: () => void }) {
  const T = useI18n();
  // Read once the page has drawn (this runs after the commit that mounted it, so its parts are in the document).
  const [steps, setSteps] = useState<readonly TourStep[] | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- which parts are drawn is known only after the commit
  useLayoutEffect(() => { setSteps(presentSteps(TOURS[name])); }, [name]);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const next = useRef<HTMLButtonElement>(null);
  const step = steps?.[i];

  const close = useCallback(() => { markTourSeen(name); onClose(); }, [name, onClose]);

  // Nothing to point at (the page isn't drawn yet, or none of its parts are): close quietly, still marked seen.
  useEffect(() => { if (steps?.length === 0) close(); }, [steps, close]);

  const measure = useCallback(() => {
    const el = step ? find(step.target) : null;
    setView({ w: window.innerWidth, h: window.innerHeight });
    if (!el) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD });
  }, [step]);

  // Bring the part into view, then follow it as the page scrolls or resizes.
  useLayoutEffect(() => {
    const el = step ? find(step.target) : null;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    el?.scrollIntoView?.({ block: window.innerWidth < NARROW ? 'start' : 'center', behavior: still ? 'auto' : 'smooth' });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the lit box is the part's size on screen, read after layout
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => { window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure); };
  }, [step, measure]);

  useEffect(() => { next.current?.focus(); }, [i, steps]);

  const last = steps !== null && i === steps.length - 1;
  const forward = useCallback(() => { if (last) close(); else setI((n) => n + 1); }, [last, close]);
  const backward = useCallback(() => setI((n) => Math.max(0, n - 1)), []);

  useEffect(() => {
    if (!steps?.length) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); forward(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); backward(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [steps, close, forward, backward]);

  if (!steps || !step) return null;

  // Where the note goes: the bottom of the screen on a phone. On a wider screen, below the lit part, else above it,
  // else beside it (a part taller than the window), else the bottom corner: never over the part it explains.
  const narrow = view.w < NARROW;
  const noteStyle = narrow || !box ? undefined : placeNote(box, view);
  return (
    <div className="s-tour">
      <div className="s-tour-catch" onClick={(e) => e.stopPropagation()} />
      {/* Placed by transform, not top/left: the box follows its part while the page settles, and a box moved by top/left
          counts as a layout shift each time (it was most of the home page's shift score on a first visit). */}
      {box && <div className="s-tour-lit" style={{ transform: `translate(${box.left}px, ${box.top}px)`, width: box.width, height: box.height }} aria-hidden="true" />}
      <div className={narrow ? 's-tour-note s-tour-sheet' : 's-tour-note'} style={noteStyle} role="dialog" aria-modal="true" aria-labelledby="s-tour-title" aria-describedby="s-tour-body">
        <p className="s-tour-count">{T.t('tour.count', { n: i + 1, total: steps.length })}</p>
        <h2 id="s-tour-title" className="s-tour-title">{T.t(`${step.key}.title`)}</h2>
        <p id="s-tour-body" className="s-tour-body">{T.t(`${step.key}.body`)}</p>
        <div className="s-tour-acts">
          <button type="button" className="s-tour-skip" onClick={close}>{T.t('tour.skip')}</button>
          <span className="s-tour-gap" />
          <button type="button" className="s-secondary" onClick={backward} disabled={i === 0}>{T.t('tour.back')}</button>
          <button type="button" className="s-primary" ref={next} onClick={forward}>{T.t(last ? 'tour.done' : 'tour.next')}</button>
        </div>
      </div>
    </div>
  );
}

const NOTE_H = 260; // room the note needs, px (its height with the longest text)

/** Where a note of NOTE_W x NOTE_H goes beside `box` in a window `view`, as fixed-position CSS. */
export function placeNote(box: Box, view: { w: number; h: number }): CSSProperties {
  const left = Math.min(Math.max(12, box.left), view.w - NOTE_W - 12);
  const top = Math.min(Math.max(12, box.top), view.h - NOTE_H - 12);
  if (box.top + box.height + GAP + NOTE_H <= view.h) return { top: Math.max(12, box.top + box.height + GAP), left };
  if (box.top - GAP - NOTE_H >= 0) return { bottom: view.h - box.top + GAP, left };
  if (box.left + box.width + GAP + NOTE_W <= view.w - 12) return { top, left: box.left + box.width + GAP };
  if (box.left - GAP - NOTE_W >= 12) return { top, left: box.left - GAP - NOTE_W };
  return { bottom: 16, right: 16 };
}
