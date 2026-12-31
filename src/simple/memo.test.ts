import { describe, it, expect } from 'vitest';
import { solveMemo, MEMO_MS } from './memo.ts';

describe('crafts solved in this tab', () => {
  let t = 0;
  const memo = solveMemo<{ kind: string; targets: string[]; effort?: number; playOut?: boolean }, { done: boolean }>(
    JSON.stringify, (r) => r.done, () => t);

  it('answer the same craft again, whatever the solve was paced at', () => {
    memo.set({ kind: 'lab', targets: ['a'], effort: 1 }, { done: true });
    expect(memo.get({ kind: 'lab', targets: ['a'], effort: 99, playOut: true })).toEqual({ done: true });
    expect(memo.get({ kind: 'lab', targets: ['b'] })).toBeNull();
  });

  it('never keep an unfinished answer', () => {
    memo.set({ kind: 'lab', targets: ['c'] }, { done: false });
    expect(memo.get({ kind: 'lab', targets: ['c'] })).toBeNull();
  });

  it('forget an answer after an hour', () => {
    t = 0;
    memo.set({ kind: 'item', targets: ['d'] }, { done: true });
    t = MEMO_MS;
    expect(memo.get({ kind: 'item', targets: ['d'] })).toEqual({ done: true });
    t = MEMO_MS + 1;
    expect(memo.get({ kind: 'item', targets: ['d'] })).toBeNull();
  });
});

describe('crafts solved in this tab, as much as the tab may hold', () => {
  // A session of big crafts kept every answer its hour, hundreds of MB a step (2026-12-19).
  const memo = solveMemo<{ kind: string; targets: string[] }, { done: boolean; weight: number }>(
    JSON.stringify, (r) => r.done, () => 0, MEMO_MS, (r) => r.weight, 10);
  const ask = (t: string) => ({ kind: 'item', targets: [t] });

  it('lets the answers used longest ago go once they hold more than the most, and always keeps the newest', () => {
    memo.set(ask('a'), { done: true, weight: 4 });
    memo.set(ask('b'), { done: true, weight: 4 });
    expect(memo.get(ask('a'))).not.toBeNull(); // used again: b is now the one used longest ago
    memo.set(ask('c'), { done: true, weight: 4 });
    expect(memo.get(ask('b'))).toBeNull();
    expect(memo.get(ask('a'))).not.toBeNull();
    expect(memo.get(ask('c'))).not.toBeNull();
    memo.set(ask('d'), { done: true, weight: 50 });
    expect(memo.get(ask('d'))).not.toBeNull();
    expect(memo.get(ask('a'))).toBeNull();
    expect(memo.get(ask('c'))).toBeNull();
  });

  it('counts an answer solved again once, not twice', () => {
    memo.set(ask('e'), { done: true, weight: 6 });
    memo.set(ask('e'), { done: true, weight: 6 });
    memo.set(ask('f'), { done: true, weight: 4 });
    expect(memo.get(ask('e'))).not.toBeNull();
    expect(memo.get(ask('f'))).not.toBeNull();
  });
});

describe('crafts solved in this tab, past their hour', () => {
  it('are let go when another answer is kept, not only when asked again', () => {
    let t = 0;
    const memo = solveMemo<{ kind: string; targets: string[] }, { done: boolean; weight: number }>(
      JSON.stringify, (r) => r.done, () => t, MEMO_MS, (r) => r.weight, 10);
    memo.set({ kind: 'item', targets: ['old'] }, { done: true, weight: 1 });
    t = MEMO_MS + 1;
    memo.set({ kind: 'item', targets: ['new'] }, { done: true, weight: 1 });
    t = 0; // (were it still held, it would answer at this clock)
    expect(memo.get({ kind: 'item', targets: ['old'] })).toBeNull();
  });
});
