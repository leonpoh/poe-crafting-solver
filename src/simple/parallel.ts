import { EN_T, type Msg } from '../lib/i18n.ts';
import { onPhone, type DeviceHints } from '../lib/phone.ts';

/**
 * How many solves the home page runs at once. Its steps don't need one another's answers (carry.ts links
 * them only when shown), so each can have its own worker on its own core: the wait becomes the longest
 * step rather than the sum of them, with the same answers. One core is left for the page, at most four
 * run, and each is allowed about 2 GB of the device's memory (`deviceMemory`, Chrome only, in GB and
 * capped at 8) — a big solve holds several hundred MB of moves (MOVE_BYTE_BUDGET).
 * A phone or tablet runs one at a time: its browser ends a page long before the device is full (2026-12-30, players'
 * "the solver crashed" on phones; an iPhone says nothing of its memory and used to get four).
 */
export function parallelSolvers(jobs: number, nav: { hardwareConcurrency?: number; deviceMemory?: number } & DeviceHints = navigator): number {
  if (onPhone(nav)) return 1;
  const cores = nav.hardwareConcurrency || 2;
  const byMemory = nav.deviceMemory === undefined ? 4 : Math.floor(nav.deviceMemory / 2);
  return Math.max(1, Math.min(jobs, cores - 1, 4, byMemory));
}

/** How one attempt at a step ended: answered (or failed for good), or stopped to make way for a heavy solve. */
export type Attempt = 'done' | 'yielded' | 'stop';

/** What an attempt is handed: `heavy()` before its heavy part; `onYield` for the pool to stop it early. */
export interface LaneCtx {
  /** True: go ahead. False: another step's heavy part runs, so stop the solve and return 'yielded'. */
  readonly heavy: () => boolean;
  /** The pool calls `stop` when another step's heavy part starts: stop the solve and return 'yielded'. */
  readonly onYield: (stop: () => void) => void;
}

/** Work the player waits for just now (`first`), and what each search under way does to make way for it. */
let ahead = 0;
const searches = new Set<() => void>();

/**
 * Run `work` ahead of every search under way (`runInLanes`, unless it is `work`'s own): their solves stop, as for a heavy one,
 * and start again when it is done. The prices typed on "Which base should you start with?" are answered while the white base's
 * plan is still being checked, which takes minutes on a big craft; both at once would need the memory twice (2027-01-01).
 */
export async function first<T>(work: () => Promise<T>): Promise<T> {
  ahead++;
  for (const stop of searches) stop();
  try { return await work(); } finally { ahead--; }
}
/** How often a search that made way looks whether it may go on, in ms. */
const LOOK_AGAIN = 100;

/**
 * Run `keys` on `lanes` solvers side by side, except while a step's HEAVY part runs: then it runs alone, as
 * if the steps went one after another. A solve announces its heavy part by calling `heavy()` (the home page
 * does on a preview, sent just before the second solve, the one with the Omen of Whittling and the
 * Fracturing Orb: markovGate.ts). The other steps in flight are stopped (`onYield`) and tried again once it
 * ends, and none starts meanwhile. A held Quarterstaff's steps ran their heavy parts beside other solves and
 * the page ran out of memory three times; one at a time it finished (2026-11-18). Each step's answer is the
 * one it gets alone; only the light parts overlap. `waits`: makes way for what the player waits for (`first`).
 */
export async function runInLanes<R>(
  keys: readonly number[], lanes: readonly R[],
  attempt: (key: number, lane: R, ctx: LaneCtx) => Promise<Attempt>,
  stopped: () => boolean,
  waits = false,
): Promise<void> {
  const queue = [...keys];
  let heavyKey: number | undefined;
  let waiting: (() => void)[] = [];
  const inFlight = new Map<number, () => void>();
  let halted = false;
  const wake = (): void => {
    const w = waiting;
    waiting = [];
    for (const r of w) r();
  };
  const free = (): Promise<void> => (heavyKey === undefined ? Promise.resolve() : new Promise<void>((r) => { waiting.push(r); }));
  const lane = async (r: R): Promise<void> => {
    for (;;) {
      while (waits && ahead > 0 && !halted && !stopped()) await new Promise<void>((res) => { setTimeout(res, LOOK_AGAIN); });
      await free();
      if (halted || stopped()) return;
      if (heavyKey !== undefined) continue; // another lane went heavy while this one woke
      const key = queue.shift();
      if (key === undefined) {
        // Nothing queued, but a step in flight may yet yield back to the queue.
        if (inFlight.size === 0) return;
        await new Promise<void>((res) => { waiting.push(res); });
        continue;
      }
      let ended: Attempt;
      inFlight.set(key, () => {});
      try {
        ended = await attempt(key, r, {
          heavy: () => {
            if (heavyKey !== undefined && heavyKey !== key) return false;
            if (heavyKey === undefined) {
              heavyKey = key;
              for (const [k, stop] of inFlight) if (k !== key) stop();
            }
            return true;
          },
          onYield: (stop) => { inFlight.set(key, stop); },
        });
      } finally {
        inFlight.delete(key);
        if (heavyKey === key) heavyKey = undefined;
      }
      if (ended === 'yielded') queue.push(key);
      else if (ended === 'stop') halted = true;
      wake();
      if (halted) return;
    }
  };
  const makeWay = (): void => { for (const stop of inFlight.values()) stop(); };
  if (waits) searches.add(makeWay);
  try { await Promise.all(lanes.map(lane)); } finally { searches.delete(makeWay); }
}

/** Where the home page's steps stand, as its progress bar shows them. */
export interface StepsProgress {
  /** Steps whose final answer is back. */
  readonly done: number;
  /** The words before the bar, in English. */
  readonly label: string;
  /** The same words, as catalog keys for the page's language. */
  readonly words: readonly Msg[];
  /** The bar, from 0 to 1. */
  readonly fraction: number;
}

/**
 * A step is done when its final answer is back. A preview (the plan without the Fracturing Orb and the Omen of
 * Whittling, shown while they are weighed) is on screen but not done: counting it as done showed "4 of 4 steps
 * done · 100%" for the half hour a held Quarterstaff's gated solve still ran (2026-11-19). The bar never reaches
 * its end before the last answer: a step's share stops at 99% until that step is done.
 */
export function stepsProgress(finals: readonly boolean[], weighing: readonly boolean[], fractions: readonly number[],
  /** The words while a step is still weighed: they name the orbs the craft weighs (orbOptions.ts `weighingKey`). */
  weighingWords = 'run.weighing'): StepsProgress {
  const n = finals.length;
  const done = finals.filter(Boolean).length;
  const still = weighing.some((w, k) => w && !finals[k]);
  const words: Msg[] = [...(n > 1 ? [{ k: 'run.steps', p: { done, count: n } }] : []), ...(still ? [{ k: weighingWords }] : [])];
  const label = words.map((m) => `${EN_T.say(m)} · `).join('');
  const part = (k: number): number => (finals[k] ? 1 : Math.min(fractions[k] ?? 0, 0.99));
  const sum = n ? finals.reduce((a, _, k) => a + part(k), 0) / n : 0;
  // The whole bar stops at 99% too: six of seven steps back and the last at 99% is 6.99 / 7, which rounded to
  // "100%" for most of an hour on a white Quarterstaff with seven T1 mods (2026-11-21).
  return { done, label, words, fraction: done === n && n > 0 ? 1 : Math.min(sum, MOST) };
}

/** The most the bar shows before the last answer is back. */
const MOST = 0.99;

/** The bar as the page writes it, in whole percent: rounded down, so it reads 100% only once it is. */
export const barPercent = (fraction: number): number => Math.floor(Math.min(1, Math.max(0, fraction)) * 100 + 1e-9);

/**
 * The whole search's bar, both rounds on one bar. Round two (restartStep.ts: may step 2 start over on a new base)
 * is only known once round one ends, so round one takes its share of the steps it expects (`guess`: round two's
 * likely count), and round two fills the rest. Before this the bar dropped from 99% to 0% when round two started,
 * which read as the craft starting again (a 6-mod Vaal Greaves, 2026-12-16). `roundFrom` is round two's first step,
 * 0 while round one runs. The caller still keeps the bar from going back (`never back`): a wrong guess moves the
 * share, which may only hold the bar still, never pull it back.
 */
export function searchFraction(
  finals: readonly boolean[], weighing: readonly boolean[], fractions: readonly number[], roundFrom: number, guess: number,
): number {
  const n1 = roundFrom || finals.length;
  const one = stepsProgress(finals.slice(0, n1), weighing.slice(0, n1), fractions.slice(0, n1)).fraction;
  const n2 = roundFrom ? finals.length - roundFrom : Math.max(0, guess);
  const share = n1 + n2 > 0 ? n1 / (n1 + n2) : 1;
  if (!roundFrom) return n2 > 0 ? Math.min(one * share, MOST) : one;
  const two = stepsProgress(finals.slice(roundFrom), weighing.slice(roundFrom), fractions.slice(roundFrom)).fraction;
  return two >= 1 ? 1 : Math.min(share + (1 - share) * two, MOST);
}

/**
 * A step's bar once its quick answer (the preview, without the Fracturing Orb and the Omen of Whittling) is in and
 * the second solve starts from 0: it carries on from where the step stood rather than going back to 0 (the bar
 * fell from 99% to 88% on 2026-12-16). `from` is where the step stood when the preview came; `p` the second solve's
 * own 0 to 1.
 */
export const afterPreview = (from: number, p: number): number => from + (1 - from) * Math.min(1, Math.max(0, p));

/** How long the search has run, as the page writes it: 0:07, 3:40, 1:02:05. */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
