// The in-game overlay's step card (the maintainer's design, 2026-12-14): one small card with only what a player
// needs mid-craft. Their item on the left, the orb to use, then one tile per result. The player uses the orb in
// game and clicks the tile they got, and the overlay moves to that result's card, as a click on a result does on
// the website. Every tile keeps the item's picture, sockets and runes included (MiniCard), and lists only what the
// roll changed: the NEW mod, or the one it took off.
//
// LevelLadder draws this in place of its usual step card when the page runs in the overlay app (`?overlay=1`).
import { Fragment, type ReactNode } from 'react';
import { inRow } from '../lib/gameText.ts';
import type { MiniLine } from '../simple/MiniCard.tsx';

/** How a result reads at a glance: it lands a mod you asked for, only junk, finishes, or starts over. */
export type OutTone = 'wanted' | 'junk' | 'done' | 'over' | 'plain';

export interface OverlayOut {
  readonly key: string;
  /** "16%", "≈59%". */
  readonly pct: string;
  /** 0 to 1, for the bar. */
  readonly p: number;
  readonly tone: OutTone;
  /** The result's item, drawn by the caller (MiniCard with only the lines the roll changed). */
  readonly card: ReactNode;
  /** The result's kind of item in a word or two: "Magic", "Rare", or the new base a start-over begins from. */
  readonly label: string;
  /** Said to a screen reader on the tile's button: what the roll gave. */
  readonly words: string;
  /** Where clicking the tile goes; none when the plan says to use the same orb again. */
  readonly act?: (() => void) | undefined;
  /** Behind Hinekora's Lock: the heading of the group it is in, said once before the group's first tile. */
  readonly group?: string;
}

const LABEL: Record<OutTone, string> = { wanted: 'Wanted', junk: 'Junk', done: 'Done', over: 'Start over', plain: '' };

/** A result's tone, from what its roll changed on the item. */
export function toneOf(kind: string, overCard: boolean, changed: readonly MiniLine[]): OutTone {
  if (overCard) return 'over';
  if (kind === 'done') return 'done';
  const added = changed.filter((l) => l.added);
  if (added.some((l) => l.k === 'want' && !l.extra)) return 'wanted';
  if (added.length > 0 && added.every((l) => (l.k === 'junk' || l.k === 'low') && !l.later)) return 'junk';
  return 'plain';
}

/** The lines a result's card shows in the overlay: what the roll changed, or the whole item if it changed nothing. */
export function changedLines(shown: readonly MiniLine[]): readonly MiniLine[] {
  const delta = shown.filter((l) => l.added || l.removed);
  return delta.length > 0 ? delta : shown;
}

/** A tile's mods for its button's label, kept apart: joined by hand, French said the junk suffix beside a low roll was the low one. */
export const tileWords = (lines: readonly MiniLine[]): string => inRow(lines.map((l) => l.t), ', ');

export function OverlayStep({ num, from, orb, use, outs }: {
  num: string; from: ReactNode; orb: ReactNode; use: string; outs: readonly OverlayOut[];
}) {
  const clickable = outs.some((o) => o.act);
  return (
    <div className="ov-step">
      <p className="ov-head">
        <span className="ov-num">Step {num}</span>
        <span className="ov-use">Use: <b>{use}</b></span>
        {clickable && <span className="ov-hint">Click the result you got</span>}
      </p>
      <div className="ov-row">
        <div className="ov-from">
          <span className="ov-yours">Your item</span>
          {from}
        </div>
        <div className="ov-orb">
          <span className="ov-orb-pic">{orb}</span>
          <svg viewBox="0 0 34 10" width="34" height="10" aria-hidden="true"><path d="M1 5h28M25 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
        </div>
        <ul className="ov-outs">
          {outs.map((o, i) => (
            <Fragment key={o.key}>
            {o.group && o.group !== outs[i - 1]?.group && <li className="ov-group">{o.group}</li>}
            <li className={`ov-out ov-${o.tone}${o.act ? ' ov-can' : ''}`}>
              <div className="ov-pct">
                <b>{o.pct}</b>
                {LABEL[o.tone] && <span className="ov-tone">{LABEL[o.tone]}</span>}
              </div>
              <span className="ov-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(2, o.p * 100))}%` }} /></span>
              {o.card}
              <span className="ov-label">{o.label}</span>
              {o.act && <button type="button" className="ov-pick" aria-label={`Got this: ${o.pct}, ${o.words}`}
                onClick={(e) => { e.currentTarget.blur(); o.act?.(); }} />}
            </li>
            </Fragment>
          ))}
        </ul>
      </div>
    </div>
  );
}
