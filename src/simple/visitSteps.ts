// How far a visit gets (the maintainer's call, 2026-12-23): where players leave before they craft. The page notes the
// furthest step a visit reached, how long it was on screen since then, how long each search ran and how it ended, and a
// few things that went wrong, then sends that with the browser's random id (visitId.ts) each time the page is hidden or
// closed. Never the craft: no item, modifier, price or typed text (words that failed go
// apart from it, with no id: failedText.ts). The server keeps it for the owner's page only
// (server/visitSteps.mjs). Players see nothing (the maintainer chose the private page alone, no question under a plan).
// As visitId.ts: nothing is sent before the page has been on screen VISIBLE_MS, nor from a scripted browser, and only
// from the real site.
import { useEffect, useState } from 'react';
import { VISIBLE_MS } from './creatorRef.ts';
import { visitId, newId } from './visitId.ts';

/** The steps, in order. A step reached counts every step before it as reached. */
export const STEP = { opened: 0, form: 1, modifier: 2, search: 3, plan: 4, followed: 5 } as const;
export type Step = (typeof STEP)[keyof typeof STEP];
/** What went wrong: the modifier search found nothing, a pasted line or item was not read, a pasted item was read but can't be
 *  crafted on (`refused`: Corrupted, Unique…), Stop pressed, a search failed. */
export type Problem = 'nomod' | 'unread' | 'refused' | 'stop' | 'failed';
/** How a search ended; `open` while it runs, so a visit that ends on `open` left while waiting. */
type End = 'open' | 'plan' | 'stopped' | 'failed';
/** Where the visit began: the planner's own form, or a craft opened by a link or another page of the site. */
export type Landing = 'planner' | 'link' | 'other';

const KEEP_KEY = 'poecs.visitSteps.v1';
/** A page loaded again in the same tab within this time carries the visit on. */
const SAME_VISIT_MS = 30 * 60_000;
const MAX_SEARCHES = 10;

interface Visit {
  readonly v: string; readonly k: Landing; readonly r: string; readonly d: 'phone' | 'computer';
  q: number; s: Step; shown: number; w: [number, End][]; p: Problem[];
}

export interface StepsEnv {
  readonly send: (url: string, body: string) => boolean;
  readonly automated: boolean;
  readonly visible: () => boolean;
  readonly now: () => number;
  readonly referrer: () => string;
  readonly phone: () => boolean;
  readonly id: () => string | null;
}

const browserEnv = (): StepsEnv => ({
  send: (u, b) => navigator.sendBeacon(u, b),
  automated: navigator.webdriver === true,
  visible: () => document.visibilityState === 'visible',
  now: () => Date.now(),
  referrer: () => document.referrer,
  phone: () => window.matchMedia?.('(pointer: coarse) and (max-width: 760px)').matches ?? false,
  id: () => visitId(),
});

/** The site a visit came from, as one of a few names: the address itself is never sent. */
export function sourceOf(referrer: string, own = 'poecraftingsolver.com'): string {
  let host: string;
  if (!referrer) return 'direct';
  try { host = new URL(referrer).hostname; } catch { return 'other'; }
  const is = (d: string): boolean => host === d || host.endsWith(`.${d}`);
  if (is(own)) return 'own';
  if (/(^|\.)google\.[a-z.]{2,6}$/.test(host)) return 'google';
  if (is('reddit.com')) return 'reddit';
  if (is('youtube.com') || is('youtu.be')) return 'youtube';
  if (is('discord.com') || is('discordapp.com')) return 'discord';
  return 'other';
}

export function visitRecorder(over: Partial<StepsEnv> = {}) {
  const e = { ...browserEnv(), ...over };
  let visit: Visit | null = null;
  /** When the page last came on screen, null while hidden; `shown` holds the time before that. */
  let since: number | null = null;
  let onScreen = 0;
  let searchAt: number | null = null;

  const settle = (): void => {
    const t = e.now();
    if (visit && since !== null) { visit.shown += t - since; onScreen += t - since; since = t; }
    const last = visit?.w.at(-1);
    if (last && searchAt !== null) last[0] = Math.round((t - searchAt) / 1000);
  };
  const keep = (): void => {
    try { sessionStorage.setItem(KEEP_KEY, JSON.stringify({ at: e.now(), onScreen, visit })); } catch { /* this page load only */ }
  };
  const resumed = (): boolean => {
    try {
      const o = JSON.parse(sessionStorage.getItem(KEEP_KEY) ?? 'null') as { at: number; onScreen: number; visit: Visit } | null;
      if (!o?.visit || !Array.isArray(o.visit.w) || !Array.isArray(o.visit.p) || e.now() - o.at > SAME_VISIT_MS) return false;
      visit = o.visit;
      onScreen = o.onScreen;
      return true;
    } catch { return false; }
  };
  const send = (): void => {
    if (!visit) return;
    settle();
    keep();
    if (onScreen < VISIBLE_MS) return;
    const id = e.id();
    if (id === null) return;
    visit.q++;
    const { v, q, k, s, shown, w, p, r, d } = visit;
    keep();
    try { e.send('/api/steps', JSON.stringify({ id, v, q, k, s, t: Math.round(shown / 1000), w, p, r, d })); } catch { /* no beacon: not counted */ }
  };

  return {
    /** The page opened. Calling it again does nothing. */
    start(landing: Landing): void {
      if (visit || e.automated) return;
      if (!resumed()) visit = { v: newId(), k: landing, r: sourceOf(e.referrer()), d: e.phone() ? 'phone' : 'computer', q: 0, s: STEP.opened, shown: 0, w: [], p: [] };
      if (e.visible()) since = e.now();
    },
    /** The page was shown or hidden, or is closing (`closing`). */
    change(closing = false): void {
      if (!visit) return;
      if (closing || !e.visible()) { send(); since = null; } else since ??= e.now();
    },
    reach(step: Step): void {
      // A step card followed is one of a plan seen: the tablet plans draw the same cards.
      if (!visit || step <= visit.s || (step === STEP.followed && visit.s < STEP.plan)) return;
      settle();
      visit.s = step;
      visit.shown = 0;
    },
    /** The furthest step this visit got to. */
    at: (): Step => visit?.s ?? STEP.opened,
    /** Whether this visit is being noted at all. */
    recording: (): boolean => visit !== null,
    problem(p: Problem): void { if (visit && !visit.p.includes(p)) visit.p.push(p); },
    searchStarted(): void {
      if (!visit) return;
      if (searchAt !== null) this.searchEnded('stopped');
      this.reach(STEP.search);
      visit.w.push([0, 'open']);
      if (visit.w.length > MAX_SEARCHES) visit.w.shift();
      searchAt = e.now();
    },
    searchEnded(end: Exclude<End, 'open'>): void {
      const last = visit?.w.at(-1);
      if (!visit || !last || searchAt === null) return;
      settle();
      last[1] = end;
      searchAt = null;
      if (end === 'failed') this.problem('failed');
      // Ended while the player was in another window: said now, or a tab closed from there would read as left waiting.
      if (!e.visible()) send();
    },
  };
}

/** The page's own recorder: does nothing until `useVisitSteps` starts it, so tests and previews record nothing. */
export const visitSteps = visitRecorder();

/** How long a modifier search must stand empty before it counts as having found nothing: past half-typed words. */
const NO_MOD_MS = 1500;
/** …and a paste unread, past one still being typed or replaced. */
const UNREAD_MS = 1500;

/** The form's part: starts the visit, and notes the first change to the form, the first modifier added and what was not read. */
export function useVisitSteps({ on, landing, craft, modifiers, typed, noModifier, unread, refused = false }: {
  on: boolean; landing: Landing;
  /** The craft on the form as one string, only compared with what it was when the page opened. */
  craft: string; modifiers: number; typed: boolean; noModifier: boolean; unread: boolean; refused?: boolean;
}, rec = visitSteps): void {
  const [atOpen] = useState(craft);
  useEffect(() => {
    if (!on) return undefined;
    rec.start(landing);
    const change = (): void => rec.change();
    const close = (): void => rec.change(true);
    document.addEventListener('visibilitychange', change);
    window.addEventListener('pagehide', close);
    return () => { document.removeEventListener('visibilitychange', change); window.removeEventListener('pagehide', close); };
  }, [on, landing, rec]);
  const changed = craft !== atOpen;
  useEffect(() => {
    if (changed || typed) rec.reach(STEP.form);
    if (changed && modifiers > 0) rec.reach(STEP.modifier);
  }, [changed, typed, modifiers, rec]);
  useEffect(() => {
    if (!unread) return undefined;
    const t = setTimeout(() => rec.problem('unread'), UNREAD_MS);
    return () => clearTimeout(t);
  }, [unread, rec]);
  useEffect(() => { if (refused) rec.problem('refused'); }, [refused, rec]);
  useEffect(() => {
    if (!noModifier) return undefined;
    const t = setTimeout(() => rec.problem('nomod'), NO_MOD_MS);
    return () => clearTimeout(t);
  }, [noModifier, rec]);
}
