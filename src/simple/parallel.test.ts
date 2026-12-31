import { describe, expect, it } from 'vitest';
import { afterPreview, barPercent, elapsedText, parallelSolvers, runInLanes, searchFraction, stepsProgress, type Attempt, type LaneCtx } from './parallel.ts';

describe('parallelSolvers', () => {
  it('leaves a core for the page, and never runs more than there are steps or four', () => {
    expect(parallelSolvers(4, { hardwareConcurrency: 8, deviceMemory: 8 })).toBe(4);
    expect(parallelSolvers(4, { hardwareConcurrency: 4, deviceMemory: 8 })).toBe(3);
    expect(parallelSolvers(2, { hardwareConcurrency: 16 })).toBe(2);
    expect(parallelSolvers(8, { hardwareConcurrency: 32 })).toBe(4);
  });
  it('runs one at a time on a small machine, or when nothing says how big it is', () => {
    expect(parallelSolvers(4, { hardwareConcurrency: 2, deviceMemory: 8 })).toBe(1);
    expect(parallelSolvers(4, { hardwareConcurrency: 8, deviceMemory: 2 })).toBe(1);
    expect(parallelSolvers(4, { hardwareConcurrency: 8, deviceMemory: 4 })).toBe(2);
    expect(parallelSolvers(4, {})).toBe(1);
    expect(parallelSolvers(0, { hardwareConcurrency: 8 })).toBe(1);
  });
  it('runs one at a time on a phone or tablet, whatever it says of itself', () => {
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
    expect(parallelSolvers(4, { hardwareConcurrency: 8, deviceMemory: 8, userAgent: android })).toBe(1);
    expect(parallelSolvers(4, { hardwareConcurrency: 6, userAgent: iphone, maxTouchPoints: 5 })).toBe(1);
    // An iPad calls itself a Mac; a Mac has no touch screen.
    expect(parallelSolvers(4, { hardwareConcurrency: 8, userAgent: mac, maxTouchPoints: 5 })).toBe(1);
    expect(parallelSolvers(4, { hardwareConcurrency: 8, userAgent: mac, maxTouchPoints: 0 })).toBe(4);
  });
});

describe('runInLanes', () => {
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1));
  /** Steps with a light part of `light[k]` ticks, then (when `big[k]`) a heavy part they announce. */
  const pool = (light: readonly number[], big: readonly boolean[]) => {
    const log: string[] = [];
    let running = 0;
    let heavyNow = 0;
    let besideHeavy = 0;
    let mostAtOnce = 0;
    const attempt = async (k: number, _lane: number, { heavy, onYield }: LaneCtx): Promise<Attempt> => {
      let stop = false;
      onYield(() => { stop = true; });
      log.push(`start ${k}`);
      running++;
      mostAtOnce = Math.max(mostAtOnce, running);
      try {
        for (let i = 0; i < light[k]!; i++) {
          if (heavyNow > 0) besideHeavy++;
          await tick();
          if (stop) { log.push(`yield ${k}`); return 'yielded'; }
        }
        if (big[k]) {
          if (!heavy()) { log.push(`yield ${k}`); return 'yielded'; }
          heavyNow++;
          for (let i = 0; i < 5; i++) await tick();
          heavyNow--;
        }
        log.push(`done ${k}`);
        return 'done';
      } finally { running--; }
    };
    return { log, attempt, besideHeavy: () => besideHeavy, mostAtOnce: () => mostAtOnce };
  };

  it('runs light parts side by side, a heavy part alone, and finishes every step', async () => {
    // 0 and 1 are light; 2 goes heavy early while 3 is still in its light part, so 3 yields and reruns.
    const p = pool([1, 1, 1, 6], [false, false, true, true]);
    await runInLanes([0, 1, 2, 3], [0, 1, 2], p.attempt, () => false);
    expect(p.mostAtOnce()).toBe(3);
    expect(p.besideHeavy()).toBe(0);
    expect(p.log.filter((l) => l.startsWith('done')).sort()).toEqual(['done 0', 'done 1', 'done 2', 'done 3']);
    expect(p.log).toContain('yield 3');
  });

  it('stops every lane once an attempt says stop, and tries nothing after it', async () => {
    const tried: number[] = [];
    await runInLanes([0, 1, 2, 3], [0, 1], async (k, _l, { heavy, onYield }) => {
      let stop = false;
      onYield(() => { stop = true; });
      tried.push(k);
      await tick();
      if (k === 0) { heavy(); for (let i = 0; i < 3; i++) await tick(); return 'stop'; }
      for (let i = 0; i < 2; i++) { await tick(); if (stop) return 'yielded'; }
      return 'done';
    }, () => false);
    expect(tried).toEqual([0, 1]);
  });
});

describe('stepsProgress', () => {
  it('counts a step showing only its preview as not done, and never shows 100% before the last answer', () => {
    // Four steps, every one with its preview on screen and its first solve's bar full: the Fracturing Orb and
    // the Omen of Whittling are still being weighed in the last one.
    const g = stepsProgress([true, true, true, false], [true, true, true, true], [1, 1, 1, 1]);
    expect(g.done).toBe(3);
    expect(g.label).toBe('3 of 4 steps done · still weighing the Fracturing Orb, the Omen of Whittling and Hinekora\'s Lock · ');
    expect(g.fraction).toBeLessThan(1);
    const end = stepsProgress([true, true, true, true], [true, true, true, true], [1, 1, 1, 1]);
    expect(end).toMatchObject({ done: 4, label: '4 of 4 steps done · ', fraction: 1 });
  });

  it('never READS 100% before the last answer either: the share of the steps left is not rounded up to it', () => {
    // A white Quarterstaff with seven T1 mods (2026-11-21): six of seven steps back, fracture first's step 2
    // at 99% of its bar while its greedy search ran on. 6.99 / 7 rounded to "100%" for most of an hour, with
    // the share button still waiting for the final price.
    const g = stepsProgress([true, true, true, true, true, true, false], Array(7).fill(false), [1, 1, 1, 1, 1, 1, 0.99]);
    expect(barPercent(g.fraction)).toBeLessThan(100);
    expect(g.fraction).toBeLessThanOrEqual(0.99);
    const two = stepsProgress([true, false], [false, true], [1, 0.995]);
    expect(barPercent(two.fraction)).toBeLessThan(100);
    expect(barPercent(stepsProgress([true, true], [false, false], [1, 1]).fraction)).toBe(100);
    expect(barPercent(0.5)).toBe(50);
    expect(barPercent(0.996)).toBe(99); // rounded down: any other bar the page draws never reads 100% early either
    expect(barPercent(0.99)).toBe(99);
  });

  it('says nothing about steps for a one-step craft', () => {
    expect(stepsProgress([false], [false], [0.5])).toMatchObject({ done: 0, label: '', fraction: 0.5 });
  });
});

describe('searchFraction (one bar for both rounds, 2026-12-16)', () => {
  const none = (n: number) => Array<boolean>(n).fill(false);
  it('leaves room for round two while round one runs, so round two never starts the bar at 0', () => {
    // 7 steps in round one, 2 expected in round two: round one fills 7/9 of the bar.
    const r1Done = searchFraction(Array(7).fill(true), none(7), Array(7).fill(1), 0, 2);
    expect(r1Done).toBeCloseTo(7 / 9);
    // Round two starts: its steps are added, none back yet. The bar stays where round one left it.
    const r2Start = searchFraction([...Array(7).fill(true), false, false], none(9), [...Array(7).fill(1), 0, 0], 7, 2);
    expect(r2Start).toBeCloseTo(7 / 9);
    const r2Half = searchFraction([...Array(7).fill(true), true, false], none(9), [...Array(7).fill(1), 1, 0], 7, 2);
    expect(r2Half).toBeGreaterThan(r2Start);
    expect(searchFraction(Array(9).fill(true), none(9), Array(9).fill(1), 7, 2)).toBe(1);
  });
  it('fills the whole bar when no second round is expected', () => {
    expect(searchFraction([true, true], none(2), [1, 1], 0, 0)).toBe(1);
    expect(searchFraction([true, false], none(2), [1, 0.5], 0, 0)).toBeCloseTo(0.75);
  });
  it('a held item (no round two) reads as stepsProgress does', () => {
    const f = [true, false, false];
    expect(searchFraction(f, none(3), [1, 0.4, 0.2], 0, 0)).toBe(stepsProgress(f, none(3), [1, 0.4, 0.2]).fraction);
  });
});

describe('afterPreview', () => {
  it("carries a step's bar on from where it stood when the second solve restarts its own count", () => {
    expect(afterPreview(0.9, 0)).toBe(0.9);
    expect(afterPreview(0.9, 0.5)).toBeCloseTo(0.95);
    expect(afterPreview(0.9, 1)).toBe(1);
    expect(afterPreview(0.4, -1)).toBe(0.4);
  });
});

describe('elapsedText', () => {
  it('writes minutes and seconds, and hours past one', () => {
    expect(elapsedText(7_400)).toBe('0:07');
    expect(elapsedText(220_000)).toBe('3:40');
    expect(elapsedText(3_725_000)).toBe('1:02:05');
    expect(elapsedText(-5)).toBe('0:00');
  });
});
