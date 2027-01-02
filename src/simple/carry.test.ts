import { describe, it, expect, vi } from 'vitest';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { encodeState, flagTarget, fracTarget, withFrac, FLAG_NONE, FLAG_JUNK_SUFFIX, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import { routeFrom } from '../../packages/optimizer/src/markovRoute.ts';
import { gunzipSync } from 'node:zlib';
import { unpack } from '../lib/pack.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { sendPlan } from './serverCache.ts';
import { carriedCost, carriedIndex, carriedValues, carryValues, drawable, endingsInTurns, endingsOf, endingsOnce, indexEndings, knownEndings, nextTask, okayEndings, AND, AT_ONCE_MOVES, taking } from './carry.ts';

// STEP 2 STARTS WHERE STEP 1 ENDS: with its Desecration spent or not, and with any junk it left behind.

/** A table from rows: state key, whether it is a goal, its value, and its outcomes (index, odds). */
function table(rows: { key: StateKey; goal?: boolean; value?: number; out?: [number, number][] }[], positions: string[][], slotMasks?: number[], suffixes?: number): RouteTable {
  const outStart: number[] = [];
  const outTo: number[] = [];
  const outProb: number[] = [];
  for (const r of rows) {
    outStart.push(outTo.length);
    for (const [to, p] of r.out ?? []) { outTo.push(to); outProb.push(p); }
  }
  outStart.push(outTo.length);
  return {
    keys: rows.map((r) => r.key), value: Float64Array.from(rows, (r) => r.value ?? 0),
    act: Int32Array.from(rows, (r) => (r.out ? 0 : -1)), actions: [{ currency: 'annul' }], actCost: new Float64Array(rows.length),
    outStart: Int32Array.from(outStart), outTo: Int32Array.from(outTo), outProb: Float64Array.from(outProb),
    goal: Uint8Array.from(rows, (r) => (r.goal ? 1 : 0)), goalIdx: rows.findIndex((r) => r.goal),
    restartIdx: 0, canRestart: true, rerollAbove: new Float64Array(rows.length).fill(NaN),
    positions, slotMasks: slotMasks ?? positions.map((_, i) => 1 << i), obstacles: { prefix: 0, suffix: 0 },
    ...(suffixes === undefined ? {} : { suffixes }),
  };
}

describe('carrying step 1 into step 2', () => {
  // Step 1 wants prefix A. From the bare Rare: half the time the bone lands A (spent), a quarter of the
  // time an Exalt lands A with junk on the suffix side, and a quarter it starts over.
  const step1 = table([
    { key: encodeState(0, 0, 0, 0), out: [[1, 0.5], [2, 0.25], [0, 0.25]] },
    { key: encodeState(1, 0, 0, 0, flagTarget(0)), goal: true },
    { key: encodeState(1, 0, 0, 1), goal: true },
  ], [['A']]);

  it('reads how often each ending happens, ignoring the starts over', () => {
    const ends = endingsOf(step1);
    expect(ends.map((e) => [e.flag, e.js, +e.prob.toFixed(9)])).toEqual([['target:A', 0, 0.666666667], ['none', 1, 0.333333333]]);
  });

  it('finds each ending in step 2, whatever order its positions are in', () => {
    // Step 2 holds A and wants suffix S; its positions are listed the other way round.
    const step2 = table([
      { key: encodeState(2, 0, 0, 0), value: 10 }, // clean: A held, Desecration free
      { key: encodeState(2, 0, 0, 0, flagTarget(1)), value: 40 }, // A placed by the bone
      { key: encodeState(2, 0, 0, 1), value: 25 }, // junk suffix
      { key: encodeState(2, 0, 0, 1, FLAG_JUNK_SUFFIX), value: 99 }, // a desecrated junk suffix: not an ending here
    ], [['S'], ['A']]);
    const ends = endingsOf(step1);
    const at = indexEndings(step2, ends)!;
    expect(at).toEqual([1, 2]);
    const cost = ends.reduce((a, e, k) => a + e.prob * step2.value[at[k]!]!, 0);
    expect(cost).toBeCloseTo((2 / 3) * 40 + (1 / 3) * 25, 9);
  });

  it('finds the item a step-1 card finishes as in step 2, not step 1\'s most likely ending (2026-12-10)', () => {
    // Step 1 wants prefix A. From a Rare with three junk suffixes the move lands A (most of the time, the likely
    // ending); from a Rare with no suffixes it lands A with nothing on the suffix side. The drawn route folds both
    // finishes onto one goal, so the card's own state is what tells them apart.
    const s1 = table([
      { key: encodeState(0, 0, 0, 3), out: [[2, 0.9], [0, 0.1]] }, // three junk suffixes
      { key: encodeState(0, 0, 0, 0), out: [[3, 0.02], [1, 0.98]] }, // clean
      { key: encodeState(1, 0, 0, 3), goal: true },
      { key: encodeState(1, 0, 0, 0), goal: true },
    ], [['A']]);
    const s2 = table([
      { key: encodeState(2, 0, 0, 3), value: 50 }, // A held, three junk suffixes
      { key: encodeState(2, 0, 0, 0), value: 10 }, // A held, nothing else
    ], [['S'], ['A']]);
    expect(carriedIndex(s1, s1.keys[1]!, s2)).toBe(1);
    expect(carriedIndex(s1, s1.keys[0]!, s2)).toBe(0);
    // No finish holds one junk suffix: the likeliest is read in its place, and never where that very junk is asked for.
    expect(carriedIndex(s1, s1.keys[1]!, s2, undefined, { jp: 0, js: 1 })).toBe(1);
    expect(carriedIndex(s1, s1.keys[1]!, s2, undefined, { jp: 0, js: 1 }, true)).toBeNull();
    expect(carriedIndex(s1, s1.keys[1]!, s2, undefined, { jp: 0, js: 0 }, true)).toBe(1);
    // A finished state is read as itself.
    expect(carriedIndex(s1, s1.keys[3]!, s2)).toBe(1);
    // Another plan's state: not ours. A finish step 2 has no state for: none.
    expect(carriedIndex(s1, encodeState(0, 0, 1, 1), s2)).toBeUndefined();
    expect(carriedIndex(s1, s1.keys[1]!, table([{ key: encodeState(2, 0, 0, 3), value: 50 }], [['S'], ['A']]))).toBeNull();
  });

  it('finds the state that holds a low roll of a mod step 2 wants, where the item is known to have one (2026-12-30)', () => {
    const s1 = table([{ key: encodeState(0, 0, 0, 1), out: [[1, 1]] }, { key: encodeState(1, 0, 0, 1), goal: true }], [['A']]);
    const s2 = { ...table([{ key: encodeState(1, 0, 0, 1), value: 50 }, { key: encodeState(1, 2, 0, 0), value: 70 }], [['A'], ['Fire']]), suffixes: 2 };
    const from = (low?: readonly string[], to = s2) => carriedIndex(s1, s1.keys[0]!, to, undefined, { jp: 0, js: 1, ...(low ? { low } : {}) });
    expect(from()).toBe(0);
    expect(from(['Fire'])).toBe(1);
    // A mod step 2 has no place for, or no state with it low: plain junk, as every ending is read.
    expect(from(['Cold'])).toBe(0);
    expect(from(['Fire'], { ...table([{ key: encodeState(1, 0, 0, 1), value: 50 }], [['A'], ['Fire']]), suffixes: 2 })).toBe(0);
  });

  it('reads several of step 2\'s mods on the finished item as such, not as junk (2026-12-29)', () => {
    const s1 = table([{ key: encodeState(0, 0, 0, 3), out: [[1, 1]] }, { key: encodeState(1, 0, 0, 3), goal: true }], [['A']]);
    // A, then with Fire, then with Fire and Cold: the junk beside them falls as they are counted.
    const s2 = { ...table([{ key: encodeState(1, 0, 0, 3), value: 50 }, { key: encodeState(3, 0, 0, 2), value: 30 }, { key: encodeState(7, 0, 0, 1), value: 10 }], [['A'], ['Fire'], ['Cold']]), suffixes: 6 };
    expect(carriedIndex(s1, s1.keys[0]!, s2)).toBe(0);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'Fire')).toBe(1);
    expect(carriedIndex(s1, s1.keys[0]!, s2, `Fire${AND}Cold`)).toBe(2);
  });

  it('reads an okay Essence\'s mod, and "any okay prefix" picked by the player, as the next stand-in (2026-12-29)', () => {
    // A belt of "Anything except mods I don't want": step 1 can end with an okay Essence's Fire Resistance, and step 2 names only
    // stand-ins. No ending was found, so step 2 was priced and drawn from a clean Rare: 98 of 138 "Go on" links opened a wrong card.
    const ok = (k: string, n: number) => Array.from({ length: n }, (_, i) => [`B/Okay_${k}_${i + 1}`]);
    const s1 = table([{ key: encodeState(0b001, 0, 1, 0), out: [[1, 1]] }, { key: encodeState(0b101, 0, 1, 0), goal: true }],
      [...ok('suffix', 2), ['B/Essence_FireResistance']], [0b111], 0b111);
    const s2 = table([
      { key: encodeState(0b0011, 0, 0, 0), value: 30 }, { key: encodeState(0b0011, 0, 1, 0), value: 40 }, { key: encodeState(0b0111, 0, 0, 0), value: 20 },
    ], [...ok('suffix', 2), ...ok('prefix', 2)], [0b0011, 0b1100], 0b0011);
    expect(indexEndings(s2, endingsOf(s1))).toEqual([1]);
    expect(carriedIndex(s1, s1.keys[0]!, s2)).toBe(1);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'B/Okay_prefix_1')).toBe(2);
    // One is on already: the next one is the second.
    const one = { present: ['B/Okay_prefix_1'], blocked: [], blockedIlvl: [], jp: 1, js: 0, flag: 'none', frac: 'none', mask: 0n } as unknown as Parameters<typeof taking>[0];
    expect(taking(one, 'B/Okay_prefix_1', s2)?.present).toEqual(['B/Okay_prefix_1', 'B/Okay_prefix_2']);
  });

  it('counts what step 1 left on the other side as okay as often as it is, not all of it as junk (2026-12-29)', () => {
    // The same belt's step 2, once carried, was priced at taking off every such mod: 4.4 div for a craft of 3.4.
    const s2 = table([{ key: encodeState(1, 0, 0, 2), value: 30 }, { key: encodeState(0b011, 0, 0, 1), value: 20 }, { key: encodeState(0b111, 0, 0, 0), value: 5 }],
      [['A'], ['B/Okay_suffix_1'], ['B/Okay_suffix_2']], [0b001, 0b110], 0b110);
    const end = { prob: 1, present: ['A'], jp: 0, js: 2, flag: 'none', frac: 'none' } as const;
    const got = okayEndings([end], s2, 'suffix', 0.75);
    expect(got.map((e) => [e.present.length, e.js, e.prob])).toEqual([[3, 0, 0.5625], [2, 1, 0.375], [1, 2, 0.0625]]);
    expect(indexEndings(s2, got)).toEqual([2, 1, 0]);
    // No room for it in step 2, none of them okay, or a mod on step 1's own side: as it was.
    expect(okayEndings([{ ...end, js: 3 }], s2, 'suffix', 1).map((e) => [e.present.length, e.js, e.prob])).toEqual([[3, 1, 1]]);
    expect(okayEndings([end], s2, 'suffix', 0)).toEqual([end]);
    expect(okayEndings([{ ...end, jp: 1, js: 0 }], s2, 'suffix', 0.75).map((e) => [e.jp, e.prob])).toEqual([[1, 1]]);
  });

  it('finds step 2 for a mod of a group the solver keeps under another one\'s name (2026-12-29)', () => {
    // "Any 2 of Fire, Cold, Lightning" on gloves: Fire and Lightning roll alike, so step 2 has no state with the Lightning alone.
    // "Go on with it: Lightning" found no plan and opened the card of an item with four suffixes more than the player's.
    const s1 = table([{ key: encodeState(0, 0, 0, 1), out: [[1, 1]] }, { key: encodeState(1, 0, 0, 1), goal: true }], [['A']]);
    const rows = [{ key: encodeState(1, 0, 0, 1), value: 40 }, { key: encodeState(1 | 2, 0, 0, 0), value: 20 }, { key: encodeState(1 | 2 | 4, 0, 0, 0), value: 5 }];
    const ids = [['A'], ['Fire'], ['Lightning']];
    const s2 = table(rows, ids, [0b001, 0b110], 0b110);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'Fire')).toBe(1);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'Lightning')).toBe(1);
    // Mods the table does tell apart are never read as each other.
    const apart = table([...rows, { key: encodeState(1 | 4, 0, 1, 0), value: 9 }], ids, [0b001, 0b110], 0b110);
    expect(carriedIndex(s1, s1.keys[0]!, apart, 'Lightning')).toBeNull();
  });

  it('reads the mod step 1 left "for step 2" as the wanted mod the player says it is (2026-12-17)', () => {
    // Step 1 wants prefix A and finishes with one suffix it does not aim for. Step 2 wants suffix S (any of its
    // tiers, or a group's members merged) and suffix F. "Go on with it: F" must open step 2 from A + F, not from A
    // with a junk suffix, nor from step 2's usual start: it opened a card with other mods.
    const s1 = table([
      { key: encodeState(0, 0, 0, 1), out: [[1, 1]] },
      { key: encodeState(1, 0, 0, 1), goal: true },
    ], [['A']]);
    const s2 = table([
      { key: encodeState(2, 0, 0, 1), value: 40 }, // A held, one junk suffix
      { key: encodeState(2 | 4, 0, 0, 0), value: 20 }, // A and F held
      { key: encodeState(1 | 2, 0, 0, 0), value: 25 }, // S and A held
      { key: encodeState(2, 0, 1, 1), value: 45 }, // A held, a junk prefix, a junk suffix
    ], [['S1', 'S2'], ['A'], ['F']], undefined, 0b101);
    expect(carriedIndex(s1, s1.keys[0]!, s2)).toBe(0);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'F')).toBe(1);
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'S2')).toBe(2);
    // A mod step 2 does not want, or one already held: no such item.
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'X')).toBeNull();
    expect(carriedIndex(s1, s1.keys[0]!, s2, 'A')).toBeNull();
    // No junk on the mod's side to be it: none either.
    const prefixOnly = table([{ key: encodeState(0, 0, 1, 0), out: [[1, 1]] }, { key: encodeState(1, 0, 1, 0), goal: true }], [['A']]);
    expect(carriedIndex(prefixOnly, prefixOnly.keys[0]!, s2, 'F')).toBeNull();
  });

  it('opens the finish the card\'s result shows where the move finishes more ways than one (2026-12-17)', () => {
    // A Perfect Essence adds A and takes a random mod off: the junk prefix (likelier) or the junk suffix. Both finish.
    const s1 = table([
      { key: encodeState(0, 0, 1, 1), out: [[1, 0.6], [2, 0.4]] },
      { key: encodeState(1, 0, 0, 1), goal: true },
      { key: encodeState(1, 0, 1, 0), goal: true },
    ], [['A']]);
    const s2 = table([
      { key: encodeState(2, 0, 0, 1), value: 40 },
      { key: encodeState(2, 0, 1, 0), value: 30 },
    ], [['S'], ['A']]);
    expect(carriedIndex(s1, s1.keys[0]!, s2)).toBe(0);
    expect(carriedIndex(s1, s1.keys[0]!, s2, undefined, { jp: 0, js: 1 })).toBe(0);
    expect(carriedIndex(s1, s1.keys[0]!, s2, undefined, { jp: 1, js: 0 })).toBe(1);
    // A count no finish has: the likeliest, as before.
    expect(carriedIndex(s1, s1.keys[0]!, s2, undefined, { jp: 2, js: 2 })).toBe(0);
  });

  it('gives up rather than guess when an ending is not a state of step 2', () => {
    const step2 = table([{ key: encodeState(2, 0, 0, 0, FLAG_NONE), value: 10 }], [['S'], ['A']]);
    expect(indexEndings(step2, endingsOf(step1))).toBeNull();
  });

  it('works the endings out in turns, letting the page answer between them, and gets the same ones', async () => {
    // A long chain that keeps a little mass moving for many rounds: a white Quarterstaff with seven T1 mods
    // walked its step 1 for 49 s in one go and froze the page (2026-11-19).
    const n = 400;
    const rows: { key: StateKey; goal?: boolean; out?: [number, number][] }[] = [{ key: encodeState(0, 0, 0, 0), out: [[1, 1]] }];
    for (let i = 1; i < n; i++) rows.push({ key: encodeState(0, 0, i % 4, (i >> 2) % 4, FLAG_NONE), out: [[i + 1 < n ? i + 1 : 1, 0.999], [n, 0.001]] });
    rows.push({ key: encodeState(1, 0, 0, 0), goal: true });
    const slow = table(rows, [['A']]);
    let turns = 0;
    const timer = setInterval(() => { turns++; }, 0);
    const got = await endingsInTurns(slow, () => true, 1);
    clearInterval(timer);
    expect(turns).toBeGreaterThan(0);
    expect(got).toEqual(endingsOf(slow, 19_999));
    expect(await endingsInTurns(table(rows, [['A']]), () => false, 0)).toBeUndefined();
  });

  /** A small table that takes thousands of rounds to walk: `n` states in a ring, one in ten thousand finishing. */
  const longWalk = (n = 400): RouteTable => {
    const rows: { key: StateKey; goal?: boolean; out?: [number, number][] }[] = [{ key: encodeState(0, 0, 0, 0), out: Array.from({ length: n - 1 }, (_, i): [number, number] => [i + 1, 1 / (n - 1)]) }];
    for (let i = 1; i < n; i++) rows.push({ key: encodeState(0, 0, i % 4, (i >> 2) % 4, FLAG_NONE), out: [[i + 1 < n ? i + 1 : 1, 0.9999], [n, 0.0001]] });
    rows.push({ key: encodeState(1, 0, 0, 0), goal: true });
    return table(rows, [['A']]);
  };

  it('takes a table as quick by how long its walk is, not by its size', async () => {
    // A white Greatsword's step 1: under the old limit on a table's own moves, and walked at once it froze the page
    // for 5 s while the player pressed "Fill in the price" (2026-12-27).
    const t = longWalk();
    expect(t.outTo.length).toBeLessThan(AT_ONCE_MOVES / 100);
    expect(knownEndings(t)).toBeUndefined();
    expect(knownEndings(step1)).toEqual(endingsOf(step1));
    const ends = await endingsOnce(t, () => true);
    expect(ends!.length).toBeGreaterThan(0);
    expect(knownEndings(t)).toBe(ends); // known from here on
  });

  it('walks a table once for all who ask, and again for one still waiting when the first stops', async () => {
    const t = longWalk();
    let going = true;
    const first = endingsOnce(t, () => going);
    const second = endingsOnce(t, () => true);
    going = false;
    expect(await first).toBeUndefined();
    const ends = await second;
    expect(ends!.length).toBeGreaterThan(0);
    const [x, y] = await Promise.all([endingsOnce(t, () => true), endingsOnce(t, () => true)]);
    expect(x).toBe(ends);
    expect(y).toBe(ends);
  });

  it('sends a plan up without walking step 1 at once: the page answers in between', async () => {
    // The note a sent plan carries holds step 1's endings, and working them out in one go was the 5 s freeze.
    const routes = longWalk(2_000);
    const req = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'A', tierDisplay: 1 }] } as unknown as SolveRequest;
    const markov = { applicable: true, feasible: true, bound: 'exact', converged: true, expectedCost: 7, nodes: [], edges: [], routes };
    let body: Uint8Array | undefined;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => { body = new Uint8Array(init?.body as ArrayBuffer); return Promise.resolve(new Response('{}')); }));
    try {
      const sending = sendPlan(req, { kind: 'lab', markov } as unknown as SolveResult);
      // The turns the page gets before the walk is done: all at once, it had the one or two between the other parts.
      let turns = 0;
      while (knownEndings(routes) === undefined && turns < 1_000) { await nextTask(); turns++; }
      expect(turns).toBeGreaterThan(5);
      expect(await sending).toBe(true);
    } finally { vi.unstubAllGlobals(); }
    const sent = unpack(new Uint8Array(gunzipSync(body!))) as { note: { carry: { endings: unknown } } };
    expect(sent.note.carry.endings).toEqual(endingsOf(routes));
  });

  it('does not wait on timers between turns: Chrome slows those to once a minute in a background tab', async () => {
    // The chime that says a craft is worked out (doneSound.ts) waits for this walk, and the player is in the game
    // window (2026-12-09). A setTimeout that never fires stands for a tab Chrome is throttling.
    const n = 400;
    const rows: { key: StateKey; goal?: boolean; out?: [number, number][] }[] = [{ key: encodeState(0, 0, 0, 0), out: [[1, 1]] }];
    for (let i = 1; i < n; i++) rows.push({ key: encodeState(0, 0, i % 4, (i >> 2) % 4, FLAG_NONE), out: [[i + 1 < n ? i + 1 : 1, 0.999], [n, 0.001]] });
    rows.push({ key: encodeState(1, 0, 0, 0), goal: true });
    const slow = table(rows, [['A']]);
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (() => 0) as unknown as typeof setTimeout;
    try {
      expect(await endingsInTurns(slow, () => true, 0)).toEqual(endingsOf(slow, 19_999));
    } finally {
      globalThis.setTimeout = real;
    }
  }, 20_000);

  it('draws no route from an ending that stops at a move with no outcomes listed', () => {
    // Step 2 from the clean Rare reaches the goal; from step 1's ending (junk on this side) its plan reaches a
    // state whose move has no outcomes in the table: a locked state past a Fracturing Orb that the solve
    // opened only for its own start (white Quarterstaff, 2026-11-20). That route has no finished item.
    const t = table([
      { key: encodeState(1, 0, 0, 0, FLAG_NONE), value: 10, out: [[1, 1]] },
      { key: encodeState(3, 0, 0, 0, FLAG_NONE), goal: true },
      { key: encodeState(1, 0, 1, 0, FLAG_NONE), value: 12, out: [[3, 1]] },
      { key: encodeState(1, 0, 0, 1, FLAG_NONE), value: 11, out: [] },
    ], [['S'], ['A']]);
    expect(drawable(routeFrom(t, 0))).not.toBeNull();
    expect(routeFrom(t, 2).nodes.some((n) => n.isGoal)).toBe(false);
    expect(drawable(routeFrom(t, 2))).toBeNull();
  });

  it('prices step 2 from the fractured item when step 1 fractured a wanted mod', () => {
    // Step 1 plays the Fracturing Orb (a split step 1 may): a third of its finished items hold A fractured.
    // That item takes no second orb and never loses A, so step 2 must read it at its fractured state — read
    // as the unfractured one, step 2 was priced and drawn as if A could still be fractured (2026-11-24).
    const fractured = table([
      { key: encodeState(0, 0, 0, 0), out: [[1, 2 / 3], [2, 1 / 3]] },
      { key: encodeState(1, 0, 0, 0), goal: true },
      { key: withFrac(encodeState(1, 0, 0, 0), fracTarget(0)), goal: true },
    ], [['A']]);
    const ends = endingsOf(fractured);
    expect(ends.map((e) => [e.frac, +e.prob.toFixed(9)])).toEqual([['none', 0.666666667], ['target:A', 0.333333333]]);
    const step2 = table([
      { key: encodeState(2, 0, 0, 0), value: 30 }, // A held, nothing fractured
      { key: withFrac(encodeState(2, 0, 0, 0), fracTarget(1)), value: 12 }, // A held and fractured
    ], [['S'], ['A']]);
    expect(indexEndings(step2, ends)).toEqual([0, 1]);
  });
});

describe('step 1 finishing with an essence\'s copy of a mod step 2 holds rolled (2026-12-10)', () => {
  // Step 1 wants A, asked as "A or its essence twin" (one slot holding both). Step 2 holds the rolled A only.
  const s1 = table([
    { key: encodeState(0, 0, 0, 0), out: [[1, 0.6], [2, 0.4]] },
    { key: encodeState(0b10, 0, 0, 1), goal: true }, // the essence's A and a junk suffix
    { key: encodeState(0b01, 0, 0, 0), goal: true }, // the rolled A
  ], [['A'], ['A_ess']], [0b11]);
  const s2 = table([
    { key: encodeState(0b10, 0, 0, 0), value: 10 }, // A held
    { key: encodeState(0b10, 0, 0, 1), value: 30 }, // A held, a junk suffix
  ], [['S'], ['A']]);

  it('finds the essence ending at step 2\'s state for the rolled mod, so step 2 is carried', () => {
    expect(indexEndings(s2, endingsOf(s1))).toEqual([1, 0]);
    expect(carriedCost({ bound: 'exact', routes: s1 }, { bound: 'exact', routes: s2 })).toBeCloseTo(0.6 * 30 + 0.4 * 10, 9);
    expect(carriedIndex(s1, s1.keys[1]!, s2)).toBe(1);
    // A kept plan costed again at today's prices is carried the same: its table says what its own moves cost (2027-01-02). No other ceiling is.
    const again = { bound: 'upper', recosted: true };
    expect(carriedCost({ ...again, routes: s1 }, { ...again, routes: s2 })).toBeCloseTo(0.6 * 30 + 0.4 * 10, 9);
    expect(carriedCost({ bound: 'upper', routes: s1 }, { bound: 'exact', routes: s2 })).toBeNull();
  });

  it('carries it the same from the notes the server keeps', () => {
    const cost = carriedCost({ bound: 'exact', carry: { endings: endingsOf(s1), values: null } }, { bound: 'exact', carry: { endings: null, values: carryValues(s2) } });
    expect(cost).toBeCloseTo(0.6 * 30 + 0.4 * 10, 9);
  });

  it('reads a fractured essence copy as the rolled mod both where it is held and where it is fractured', () => {
    // Step 1 fractured the essence's A. Its ending names A_ess twice: among the mods held and as the fractured
    // one. Both must read as step 2's rolled A; reading the first used A up, so the fractured one stayed A_ess,
    // no state of step 2 matched, and step 2 was priced from a clean Rare.
    const t1 = table([
      { key: encodeState(0, 0, 0, 0), out: [[1, 1]] },
      { key: withFrac(encodeState(0b10, 0, 0, 0), fracTarget(1)), goal: true },
    ], [['A'], ['A_ess']], [0b11]);
    const t2 = table([
      { key: encodeState(0b10, 0, 0, 0), value: 30 }, // A held, nothing fractured
      { key: withFrac(encodeState(0b10, 0, 0, 0), fracTarget(1)), value: 12 }, // A held and fractured
    ], [['S'], ['A']]);
    const ends = endingsOf(t1);
    expect(ends.map((e) => e.frac)).toEqual(['target:A_ess']);
    expect(indexEndings(t2, ends)).toEqual([1]);
    expect(carriedIndex(t1, t1.keys[1]!, t2)).toBe(1);
    expect(carriedCost({ bound: 'exact', routes: t1 }, { bound: 'exact', routes: t2 })).toBeCloseTo(12, 9);
    expect(carriedCost({ bound: 'exact', carry: { endings: ends, values: null } }, { bound: 'exact', carry: { endings: null, values: carryValues(t2) } })).toBeCloseTo(12, 9);
  });

  it('in a group, reads an essence copy as the rolled copy of that very mod, and a second copy as junk, never as another mod of the group (2026-12-29)', () => {
    const F = 'Rings/FireResistance', C = 'Rings/ColdResistance', EF = 'Rings/Essence_FireResistance', EC = 'Rings/Essence_ColdResistance';
    const t1 = table([
      { key: encodeState(0, 0, 0, 0), out: [[1, 0.5], [2, 0.5]] },
      { key: encodeState(0b0100, 0, 0, 0), goal: true }, // the essence's Fire
      { key: encodeState(0b0101, 0, 0, 0), goal: true }, // the rolled Fire and the essence's beside it
    ], [[F], [C], [EF], [EC]], [0b1111], 0b1111);
    const t2 = table([
      { key: encodeState(0b010, 0, 0, 0), value: 5 }, // Fire
      { key: encodeState(0b010, 0, 0, 1), value: 7 }, // Fire and a junk suffix
      { key: encodeState(0b110, 0, 0, 0), value: 9 }, // Fire and Cold
    ], [['S'], [F], [C]]);
    expect(carriedIndex(t1, t1.keys[1]!, t2)).toBe(0);
    expect(carriedIndex(t1, t1.keys[2]!, t2)).toBe(1);
  });

  it('never guesses between two mods of one slot', () => {
    // "Any 1 of A, B" with both twins: step 2 holds A and B both, so the essence's B could be either.
    const t1 = table([
      { key: encodeState(0, 0, 0, 0), out: [[1, 1]] },
      { key: encodeState(0b1000, 0, 0, 0), goal: true },
    ], [['A'], ['B'], ['A_ess'], ['B_ess']], [0b1111]);
    const t2 = table([{ key: encodeState(0b110, 0, 0, 0), value: 5 }], [['S'], ['A'], ['B']]);
    expect(indexEndings(t2, endingsOf(t1))).toBeNull();
  });
});

describe('step 1 finishing with BOTH copies of a mod, the rolled one and the essence\'s (2026-12-10)', () => {
  // An essence's mod is crafted, and excludes only crafted mods of its family (engine pool.ts `familiesOf`), so a
  // Magic item holding the rolled A takes an Essence for A too: step 1 ("A or its essence twin") can end holding both.
  // Step 2 holds the rolled A only: the essence's copy is one more suffix it never asked for, junk on its side.
  const s1 = table([
    { key: encodeState(0, 0, 0, 0), out: [[1, 0.75], [2, 0.25]] },
    { key: encodeState(0b01, 0, 0, 0), goal: true }, // the rolled A
    { key: encodeState(0b11, 0, 0, 0), goal: true }, // the rolled A and the essence's A
  ], [['A'], ['A_ess']], [0b11], 0b11);
  const s2 = table([
    { key: encodeState(0b10, 0, 0, 0), value: 10 }, // A held
    { key: encodeState(0b10, 0, 0, 1), value: 30 }, // A held, a junk suffix
  ], [['P'], ['A']], undefined, 0b10);

  it('reads the second copy as a junk suffix in step 2, so step 2 is still carried', () => {
    expect(indexEndings(s2, endingsOf(s1))).toEqual([0, 1]);
    expect(carriedCost({ bound: 'exact', routes: s1 }, { bound: 'exact', routes: s2 })).toBeCloseTo(0.75 * 10 + 0.25 * 30, 9);
    expect(carriedIndex(s1, s1.keys[2]!, s2)).toBe(1);
  });

  it('carries it the same from the notes the server keeps', () => {
    const cost = carriedCost({ bound: 'exact', carry: { endings: endingsOf(s1), values: null } }, { bound: 'exact', carry: { endings: null, values: carryValues(s2) } });
    expect(cost).toBeCloseTo(0.75 * 10 + 0.25 * 30, 9);
  });

  it('gives up, as before, on a table that does not say which side its mods are on (an answer kept before this)', () => {
    const old = table([
      { key: encodeState(0, 0, 0, 0), out: [[1, 1]] },
      { key: encodeState(0b11, 0, 0, 0), goal: true },
    ], [['A'], ['A_ess']], [0b11]);
    expect(indexEndings(s2, endingsOf(old))).toBeNull();
  });

});

describe('a jewel whose wanted mod a liquid emotion made (2026-12-26)', () => {
  const made = (key: StateKey): StateKey => `${key}:3` as StateKey;
  const step1 = table([
    { key: encodeState(0, 0, 0, 0), out: [[1, 0.75], [2, 0.25]] },
    { key: made(encodeState(1, 0, 0, 0)), goal: true },
    { key: encodeState(1, 0, 0, 0), goal: true },
  ], [['A']]);
  const held = encodeState(1, 0, 0, 0);
  const step2 = table([{ key: made(held), value: 70 }, { key: held, value: 10 }], [['A'], ['S']]);

  it('is carried to the state that holds it as the crafted one, not the rolled one', () => {
    const ends = endingsOf(step1);
    expect(ends.map((e) => e.crafted)).toEqual(['A', undefined]);
    expect(indexEndings(step2, ends)).toEqual([0, 1]);
  });

  it('is carried the same from the notes the server keeps', () => {
    const ends = endingsOf(step1);
    expect(carriedCost({ bound: 'exact', carry: { endings: ends, values: null } }, { bound: 'exact', carry: { endings: null, values: carryValues(step2) } })).toBeCloseTo(0.75 * 70 + 0.25 * 10, 9);
  });
});

describe('a Flux part 1 paid for and part 2 pays for again', () => {
  const step2 = table([{ key: encodeState(0b10, 0, 0, 0), value: 90 }, { key: encodeState(0b11, 0, 0, 0), value: 50 }], [['Essence_Fire'], ['Cold']]);
  const step1 = (key: StateKey): RouteTable => table([{ key: encodeState(0, 0, 0, 0), out: [[1, 1]] }, { key, goal: true }], [['Essence_Fire'], ['Cold']]);
  const flux = { price: 30, wanted: 'Fire', members: ['Cold'], kept: ['Essence_Fire'] };
  const from = (key: StateKey, f = flux): number[] => { const ends = endingsOf(step1(key)); return carriedValues(step2, ends, indexEndings(step2, ends)!, f); };

  it('comes off once, and not where the held item\'s own Essence copy finished part 1 without one (2026-12-30)', () => {
    expect(from(encodeState(0b10, 0, 0, 0))).toEqual([60]);
    expect(from(encodeState(0b11, 0, 0, 0))).toEqual([50]);
    // Without knowing of the copy, a Flux nobody paid came off part 2.
    const { kept: _k, ...blind } = flux;
    expect(from(encodeState(0b11, 0, 0, 0), blind as typeof flux)).toEqual([20]);
  });
});
