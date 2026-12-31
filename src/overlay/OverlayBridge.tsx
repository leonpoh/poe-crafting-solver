// The in-game overlay's strip above the step cards: what it read from the last item the player copied, and what
// the player can do about it. Shown only inside the overlay app (`?overlay=1`, overlayEvents.ts).
//
// Each copy is read by matchItem.ts against the plan on the page. An item on the plan moves the step cards to its
// card (Undo goes back); a plain Ctrl+C the overlay can't be sure of moves to the likeliest card and asks for
// Ctrl+Alt+C; an item the plan doesn't list gets the three choices of the mockup; another item is ignored.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { useI18n } from '../simple/I18n.tsx';
import { matchItem, type FluxLeft, type MatchStage, type Place } from './matchItem.ts';
import { drawnStages, endedAs, finishedBy, thrownOut, type Ended, type OverlayStage } from './ownRoute.ts';
import { lockPlace, lockRead } from './lockIn.ts';
import { gotoCard, onCopy, type LockPlace, type PlanGoto } from './overlayEvents.ts';
import { overlayCheckKey } from './checkKey.ts';
import { PART_DONE, RESTART, type PartDone } from '../simple/LevelLadder.tsx';
import { StartWhite } from '../simple/ladderContext.ts';
import { modWords, wrongLock } from '../simple/words.ts';
import { START_OVER } from '../lib/stateWords.ts';
import './overlay.css';

type Status =
  | { readonly kind: 'wait' }
  | { readonly kind: 'moved'; readonly goal: boolean; readonly sure: boolean; readonly undo: boolean; readonly flux?: FluxLeft | undefined }
  /** The plan gives this item up. `again`: it takes a new white base, and the cards are back on the first one. */
  | { readonly kind: 'over'; readonly again: boolean; readonly undo: boolean; readonly lock?: boolean }
  /** A white base, copied on the plan of an item the player owns: that base has a plan of its own. */
  | { readonly kind: 'white' }
  | { readonly kind: 'off'; readonly extra: readonly string[] }
  | { readonly kind: 'unsure' }
  | { readonly kind: 'unrevealed' }
  | { readonly kind: 'dead' }
  | { readonly kind: 'other' };

/** Send the step cards to a place. A step 2 drawn per case switches case first, so it is sent again once drawn. */
function go(to: PlanGoto): void {
  gotoCard(to);
  if (to.plan > 0) requestAnimationFrame(() => gotoCard(to));
}

type At = Place & {
  readonly goal: boolean; readonly text?: string; readonly lock?: LockPlace;
  /** Finished but for a Flux. */
  readonly flux?: FluxLeft;
  /** On a finished part: where the next part's cards were opened, on this very item. */
  next?: Place & { readonly goal: boolean };
};

/** The state a place names. */
const nodeAt = (stages: readonly MatchStage[], p: Place) => stages[p.stage]?.plans[p.plan ?? 0]?.nodes.find((n) => n.key === p.key);

/** Whether the plan starts over from this item, so it has no card for it (words.ts `walkthrough`). */
const gaveUp = (stages: readonly MatchStage[], p: Place): boolean => nodeAt(stages, p)?.action === START_OVER;
/** Given up because a mod it can't keep got locked, as its result's card says it (LevelLadder.tsx `anewWords`). */
const lockedWrong = (stages: readonly MatchStage[], p: Place): boolean => wrongLock(nodeAt(stages, p)) && !wrongLock(stages[p.stage]?.plans[p.plan ?? 0]?.nodes.find((n) => n.isStart));

/** The craft's first card, where that is a white base: what a start over takes. An item the player owns is not one. */
function fresh(stages: readonly MatchStage[]): (Place & { goal: boolean }) | undefined {
  const start = stages[0]?.plans[0]?.nodes.find((n) => n.isStart);
  return start?.rarity === 'normal' ? { stage: 0, plan: 0, key: start.key, goal: false } : undefined;
}

/**
 * The craft's first card again, for an item the plan gives up: every part's cards go back to their first one, as the cards' own
 * "Start over" does. A later part stayed on the item set aside until the next copy (2026-12-30). Sent before the strip notes
 * where it is: it hears it too, and forgets its place.
 */
const allAnew = (): void => { window.dispatchEvent(new Event(RESTART)); };

export function OverlayBridge({ data, stages, base }: { data: PatchData; stages: readonly OverlayStage[]; base: string }) {
  const T = useI18n();
  const [status, setStatus] = useState<Status>({ kind: 'wait' });
  // The key the overlay app copies on (0.3.0 on), read each draw: the player may change it in the app's settings.
  const key = overlayCheckKey();
  // Where the player is, in matchItem's terms (a plan's index among its stage's plans).
  const at = useRef<At | undefined>(undefined);
  const before = useRef<At | undefined>(undefined);
  /** The step cards' name for a place: a cased stage's ladders count their cases from 1 (SimpleApp's StageView). */
  const cards = (p: At): PlanGoto => ({
    stage: p.stage, plan: plan.current.stages[p.stage]?.cased ? (p.plan ?? 0) + 1 : 0, key: p.key, goal: p.goal, text: p.text, ...(p.lock ? { lock: p.lock } : {}),
  });
  /** The part finished last: the next one is drawn from the item it finished as (ownRoute.ts). */
  const ended = useRef<Ended | undefined>(undefined);
  // The plan can change under the strip (a share link loads, step 2's case is picked): the listener reads it here.
  /** Opens the plan from a new white base, on the plan of an owned item: its cards' own button (SimpleApp's `startWhite`). */
  const startWhite = useContext(StartWhite);
  const plan = useRef({ data, stages, startWhite });
  /** The owned item copied last is one its plan gives up: the next white base copied is the one to go on with. */
  const setAside = useRef(false);
  const toWhite = (): void => {
    at.current = undefined; before.current = undefined; ended.current = undefined; loose.current = undefined; setAside.current = false;
    setStatus({ kind: 'wait' });
    plan.current.startWhite?.();
  };
  /** The other mods of the item last read in fracture first's lock-in: an Annulment only takes some of them away. */
  const loose = useRef<readonly string[] | undefined>(undefined);
  useLayoutEffect(() => { plan.current = { data, stages, startWhite }; });
  // The strip sticks over the cards: one jumped to lands below it (`--jump-clear`, simple.css). A card taller than the
  // window went to the top instead, its step number and the orb to use under the strip (2026-12-29).
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { document.documentElement.style.setProperty('--ov-strip', `${strip.current?.offsetHeight ?? 0}px`); }, [status, T]);

  useEffect(() => {
    const on = (text: string) => {
      const { data: d, stages: all } = plan.current;
      if (all.length === 0) return;
      const drawn = drawnStages(all, ended.current);
      // Fracture first: the parts after Part 0 are of an item with its mod locked, and Part 0's own cards of one without.
      const lock = all[0]?.lockIn ? lockRead(d, all[0], text) : undefined;
      const s = !lock ? drawn : drawn.map((x, i) => ((i === 0) === (lock.locked === undefined) ? x : { ...x, plans: [] }));
      const next = drawn[1]?.plans[0]?.nodes.find((n) => n.isStart);
      const from: Place | undefined = lock?.locked && at.current?.stage === 0 && next ? { stage: 1, plan: 0, key: next.key } : at.current;
      const r = matchItem(d, s, text, from);
      const finished = all[0]?.plans[0]?.nodes.find((n) => n.isGoal);
      if (lock && finished && (r.kind === 'match' || r.kind === 'off')) {
        const taking = lock.locked === 'wanted' && lock.others.length > 0 && loose.current !== undefined && lock.others.every((x) => loose.current!.includes(x));
        if (lock.locked === 'other') {
          const again = fresh(all);
          const was = at.current;
          if (again) allAnew();
          before.current = was;
          at.current = again;
          loose.current = undefined;
          setStatus({ kind: 'over', again: again !== undefined, undo: was !== undefined, lock: true });
          return;
        }
        if (taking || (lock.locked === undefined && lock.rolled && (r.kind === 'off' || r.goal || at.current?.lock))) {
          const to: At = { stage: 0, plan: 0, key: finished.key, goal: true, text, lock: lockPlace(lock) };
          if (at.current?.text !== text) before.current = at.current;
          at.current = to;
          loose.current = lock.others;
          go(cards(to));
          setStatus({ kind: 'moved', goal: false, sure: r.kind === 'off' || r.sure, undo: before.current !== undefined });
          return;
        }
        loose.current = undefined;
      }
      if (r.kind === 'off' && r.white && plan.current.startWhite) {
        if (setAside.current) toWhite(); else setStatus({ kind: 'white' });
        return;
      }
      if (r.kind === 'match') setAside.current = false;
      switch (r.kind) {
        case 'match': {
          const to: At = { stage: r.stage, plan: r.plan, key: r.key, goal: r.goal, text, ...(r.flux ? { flux: r.flux } : {}) };
          const same = at.current && at.current.stage === to.stage && at.current.plan === to.plan && at.current.key === to.key;
          // A part is done: the next part's cards, under this one, open on the card holding this item, as a click on its
          // "Go on to part 2" opens them. They stood on that part's usual first card, which draws another item.
          const more = to.goal && to.stage + 1 < s.length;
          const next = more ? matchItem(d, s, text, to) : undefined;
          const held = next?.kind === 'match' && next.stage === to.stage + 1 ? next : undefined;
          // On no card of the next part as drawn: draw it from this item, as that click does (heard below, too).
          // Nor on the card that calls its low roll of a mod that part wants plain junk, with another orb to use (2026-12-30).
          const own = more ? endedAs(d, held ? s : all, text, to, r.rest ?? { jp: 0, js: 0 }, from, held) : undefined;
          // The next part knows the item and starts over from it: that has no card either. The strip said "Done", and the next
          // part's first card stood there, another item with an orb to use (2026-12-30).
          const givenUp = own ? gaveUp(drawnStages(all, own.ended), own.next) : held !== undefined && gaveUp(s, held);
          const over = more && (givenUp || (!held && !own && thrownOut(d, all, text, to, r.rest ?? { jp: 0, js: 0 }, from)));
          // No drawing of the next part holds it either: a wrong orb used in that part leaves such an item. The strip said "Done",
          // and the next part's cards stayed on the item before, with an orb to use on it (2026-12-30).
          if (more && !held && !own && !over && all[to.stage + 1]?.fromEnding) { setStatus(r.sure ? { kind: 'off', extra: [] } : { kind: 'unsure' }); return; }
          const was = same ? before.current : at.current;
          before.current = was;
          at.current = to;
          if (over || gaveUp(s, to)) {
            // The plan has no card for an item it gives up: its next card is the first one, where there is a base to take again.
            const again = fresh(s);
            if (again) { allAnew(); before.current = was; at.current = to; go(cards(again)); } else setAside.current = true;
            setStatus({ kind: 'over', again: again !== undefined, undo: before.current !== undefined, lock: lockedWrong(s, to) });
            return;
          }
          if (own) { window.dispatchEvent(new CustomEvent<PartDone>(PART_DONE, { detail: own.ended.how })); before.current = was; at.current = to; to.next = own.next; go(cards({ ...own.next, text })); }
          else if (held) { to.next = held; go(cards({ ...held, text })); }
          // A new white base: the later parts' cards stood on the item it replaces.
          else if (!same && fresh(s)?.key === to.key && to.stage === 0) { allAnew(); before.current = was; at.current = to; }
          // Sent for the same place too: it may be another roll of the same mods, or a click on a result moved the cards on since.
          go(cards(to));
          setStatus({ kind: 'moved', goal: r.goal, sure: r.sure, undo: before.current !== undefined, flux: r.flux });
          return;
        }
        case 'off': setStatus({ kind: 'off', extra: r.extra }); return;
        case 'unsure': setStatus({ kind: 'unsure' }); return;
        case 'unrevealed': setStatus({ kind: 'unrevealed' }); return;
        case 'dead': setStatus({ kind: 'dead' }); return;
        case 'other': setStatus({ kind: 'other' }); return;
        case 'none': return;
      }
    };
    // An item copied while the plan was still loading is read now (overlayEvents.ts `watchCopies`).
    return onCopy(on);
  }, []);

  // The player clicked on instead: a result that finished a part (the next copy is of the part after it), or a start over.
  // Read from the part before, a copy of an item well into the next one was called that part's finished item.
  useEffect(() => {
    const done = (e: Event) => {
      const { stages: s } = plan.current;
      const end = finishedBy(s, (e as CustomEvent<PartDone>).detail);
      const goal = end && s[end.stage]?.plans[0]?.nodes.find((n) => n.isGoal);
      if (!goal) return;
      ended.current = end;
      at.current = { stage: end.stage, plan: 0, key: goal.key, goal: true };
      before.current = undefined;
    };
    const anew = () => { at.current = undefined; before.current = undefined; loose.current = undefined; };
    window.addEventListener(PART_DONE, done);
    window.addEventListener(RESTART, anew);
    return () => { window.removeEventListener(PART_DONE, done); window.removeEventListener(RESTART, anew); };
  }, []);

  const undo = () => {
    const back = before.current;
    if (!back) return;
    before.current = undefined;
    at.current = back;
    setAside.current = false;
    // Back to an item the plan gives up: it has no card, so it is said again, as its own copy said it.
    const s = drawnStages(plan.current.stages, ended.current);
    if (gaveUp(s, back)) {
      const again = fresh(s);
      if (again) { allAnew(); at.current = back; go(cards(again)); } else setAside.current = true;
      setStatus({ kind: 'over', again: again !== undefined, undo: false, lock: lockedWrong(s, back) });
      return;
    }
    // Back to a finished part: the next part's cards go back to that item too. They stayed on the one just undone (2026-12-29).
    // Finished by a click, that part is drawn from the item, so its first card is the one.
    if (back.goal && !back.lock) {
      const after = s[back.stage + 1];
      const drawn = after?.cased && ended.current && !ended.current.how.spent ? 1 : 0;
      const start = back.next ? undefined : after?.plans[drawn]?.nodes.find((n) => n.isStart);
      const next = back.next ?? (start && { stage: back.stage + 1, plan: drawn, key: start.key, goal: start.isGoal });
      if (next) go(cards({ ...next, ...(back.text === undefined ? {} : { text: back.text }) }));
    }
    go(cards(back));
    setStatus({ kind: 'moved', goal: back.goal && !back.lock, sure: true, undo: false, flux: back.flux });
  };

  /** A resistance as the Flux's own card names it (QualityCards.tsx `FluxCard`). */
  const resist = (id: string): string => {
    const name = modWords(data.mods.get(id)?.text ?? id).replace(/^\+?X% to /, '');
    return T.lang === 'en' ? name : T.game(`+X% to ${name}`);
  };

  return (
    <div ref={strip} className={`ov-strip ov-${status.kind}`} role="status" aria-live="polite">
      {status.kind === 'wait' && (key
        ? <p className="ov-say"><b>{T.t('ov.waitKey', { base, key })}</b> <span className="ov-fine">{T.t('ov.waitKeyTip', { key })}</span></p>
        : <p className="ov-say"><b>{T.t('ov.wait', { base })}</b> <span className="ov-fine">{T.t('ov.waitTip')}</span></p>)}
      {status.kind === 'moved' && (
        <p className="ov-say">
          <b>{status.flux ? T.t('flux.useNow', { flux: status.flux.name, held: resist(status.flux.held), wanted: resist(status.flux.wanted) }) : T.t(status.goal ? 'ov.done' : 'ov.moved')}</b>
          {!status.sure && <span className="ov-fine"> {T.t('ov.maybe')}</span>}
          {status.undo && <button type="button" className="sc-link ov-undo" onClick={undo}>{T.t('ov.undo')}</button>}
        </p>
      )}
      {status.kind === 'over' && (
        <p className="ov-say">
          {/* The step cards' own sentences (LevelLadder.tsx), each a text of its own: they are translated by their words. */}
          <b>{status.lock ? 'Another mod got locked. The plan starts over from here.' : 'Starting over is cheaper than fixing this item.'}</b>
          {!status.again && startWhite && <>{' '}<b>{`Take a new white ${base}.`}</b> <button type="button" className="sc-link ov-undo" onClick={toWhite}>Start over on a new base</button></>}
          {status.again && <>{' '}<b>{status.lock ? `Set this item aside and take a new white ${base}.` : `Take a new white ${base}.`}</b></>}
          {status.undo && <button type="button" className="sc-link ov-undo" onClick={undo}>{T.t('ov.undo')}</button>}
        </p>
      )}
      {status.kind === 'white' && (
        <p className="ov-say">
          <b>{T.t('ov.white', { base })}</b> <button type="button" className="sc-link ov-undo" onClick={toWhite}>Start over on a new base</button>
        </p>
      )}
      {status.kind === 'unsure' && <p className="ov-say"><b>{T.t('ov.unsure')}</b></p>}
      {status.kind === 'unrevealed' && <p className="ov-say"><b>{T.t('ov.unrevealed')}</b></p>}
      {status.kind === 'dead' && <p className="ov-say"><b>{T.t('ov.dead')}</b></p>}
      {status.kind === 'other' && <p className="ov-say"><span className="ov-fine">{T.t('ov.notYours', { base })}</span></p>}
      {status.kind === 'off' && (
        <div className="ov-off">
          <p className="ov-say"><b>{T.t('ov.offTitle')}</b></p>
          <p className="ov-fine">
            {status.extra.length > 0 ? T.t('ov.offHas', { mods: status.extra.join(' · ') }) : T.t('ov.offShape')} {T.t('ov.offWhy')}
          </p>
          <div className="ov-choices">
            <a className="s-primary ov-choice" href="/" target="_blank" rel="noreferrer">{T.t('ov.offPlan')}</a>
            <button type="button" className="ov-choice" onClick={() => setStatus({ kind: 'wait' })}>{T.t('ov.offWrong')}</button>
            <button type="button" className="ov-choice" onClick={() => setStatus({ kind: 'wait' })}>{T.t('ov.offPick')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
