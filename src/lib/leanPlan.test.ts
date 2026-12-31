// A big plan's graph crosses from the solver thread packed and is unpacked on the page when read (leanPlan.ts): the
// tab's JavaScript memory is shared by every thread, and ~7 kept answers of a held amulet's step 2 held 1.4 GB of the
// page's as objects (2026-12-19). Read back, it must be the graph the solve drew.
import { afterEach, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from './solve.ts';
import { routeFor } from './engine.ts';
import { LEAN_KEPT, isLean, leanAt, leanKeep, leanGraph, leanReads, leanResult, openResult, stillPacked, withFields, withGraph } from './leanPlan.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const };
const wand = (id: string) => ({ modId: `Wands/${id}`, tierDisplay: 1 });
const held: SolveRequest = {
  kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 },
  item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [wand('WandMoreSpellDamage')], suffixes: [] },
  targets: [wand('WandMoreSpellDamage'), wand('IncreasedCastSpeed')],
};
const min = leanAt.min;
const keepItems = leanKeep.items;
/** Whether `o[k]` is read only when asked for (a getter), not held. */
const readLater = (o: object, k: string): boolean => 'get' in (Object.getOwnPropertyDescriptor(o, k) ?? {});
afterEach(() => { leanAt.min = min; leanKeep.items = keepItems; });

describe('a big plan\'s graph, packed across to the page', () => {
  const solved = runSolve({ data, prices }, held);

  it('leaves a small graph as it is', () => {
    expect(solved.markov.nodes.length + solved.markov.edges.length).toBeLessThan(min);
    const { result, transfer } = leanResult(solved);
    expect(result).toBe(solved);
    expect(transfer).toEqual([]);
  });

  it('crosses as bytes alone, and reads back as the graph the solve drew', () => {
    leanAt.min = 0;
    const { result, transfer } = leanResult(solved);
    expect(isLean(result.markov)).toBe(true);
    expect('nodes' in result.markov).toBe(false);
    expect('edges' in result.markov).toBe(false);
    expect(transfer).toHaveLength(2); // the states, and the arrows between them
    // As a worker's message carries it, its bytes moved rather than copied.
    const crossed = structuredClone(result, { transfer });
    const opened = openResult(crossed);
    expect(opened.markov.nodes.length).toBeGreaterThan(0);
    expect(opened.markov.nodes).toEqual(solved.markov.nodes);
    expect(opened.markov.edges).toEqual(solved.markov.edges);
    // Everything else is the answer's own.
    expect(opened.markov.expectedCost).toBe(solved.markov.expectedCost);
    expect(opened.markov.routes?.keys).toEqual(solved.markov.routes?.keys);
    // A spread reads the graph, as it read it before.
    expect({ ...opened.markov }.edges).toEqual(solved.markov.edges);
  });

  it('keeps the last few read unpacked, and unpacks one again past them', () => {
    leanAt.min = 0;
    const open = (): ReturnType<typeof openResult> => {
      const { result, transfer } = leanResult(solved);
      return openResult(structuredClone(result, { transfer }));
    };
    const first = open();
    const before = leanReads.unpacked;
    const nodes = first.markov.nodes;
    expect(first.markov.nodes).toBe(nodes); // read again: the same arrays, not unpacked again
    expect(leanReads.unpacked).toBe(before + 1); // the states alone: the arrows wait until they are read
    expect(first.markov.edges).toBe(first.markov.edges);
    expect(leanReads.unpacked).toBe(before + 2);
    for (let i = 0; i < LEAN_KEPT; i++) { const { nodes: _n, edges: _e } = open().markov; }
    expect(leanReads.unpacked).toBe(before + 2 + 2 * LEAN_KEPT);
    expect(first.markov.nodes).toEqual(nodes); // past the kept few: unpacked again, the same graph
    expect(leanReads.unpacked).toBe(before + 3 + 2 * LEAN_KEPT);
  });

  // The page copies a plan to change its cost (carryOver, SimpleApp.tsx): a spread read the graph and kept it
  // unpacked inside the copy for as long as the plan was shown, ~200 MB a copy on the held amulet.
  it('copies a plan without reading its graph, and keeps a new graph packed', () => {
    leanAt.min = 0;
    const { result, transfer } = leanResult(solved);
    const opened = openResult(structuredClone(result, { transfer }));
    const before = leanReads.unpacked;
    const copy = withFields(opened.markov, { expectedCost: 7 }, ['replay']);
    expect(leanReads.unpacked).toBe(before);
    expect(readLater(copy, 'nodes')).toBe(true);
    expect(copy.expectedCost).toBe(7);
    expect('replay' in copy).toBe(false);
    expect(copy.routes).toBe(opened.markov.routes);
    expect(copy.nodes).toEqual(solved.markov.nodes);

    const other = withGraph(solved.markov, { nodes: solved.markov.nodes, edges: [] }, { expectedCost: 3 });
    expect(readLater(other, 'nodes')).toBe(true);
    expect(other.nodes).toEqual(solved.markov.nodes);
    expect(other.edges).toEqual([]);
    expect(other.expectedCost).toBe(3);
    const alone = leanGraph(solved.markov);
    expect(readLater(alone, 'edges')).toBe(true);
    expect(alone.edges).toEqual(solved.markov.edges);
  });

  it('has a route drawn from another item without its graph being read, labelled the same', () => {
    leanAt.min = 0;
    const { result, transfer } = leanResult(solved);
    const opened = openResult(structuredClone(result, { transfer }));
    const start = solved.markov.nodes.find((n) => n.isStart)!.key;
    const before = leanReads.unpacked;
    const drawn = routeFor({ data, prices }, opened.markov, start)!;
    expect(leanReads.unpacked).toBe(before);
    expect(drawn.nodes).toEqual(routeFor({ data, prices }, solved.markov, start)!.nodes);
    expect(drawn.nodes.some((n) => n.present.some((p) => p.tier !== undefined))).toBe(true);
  });

  it('goes to the browser\'s disk packed, never read, and opens from it as the same plan', () => {
    leanAt.min = 0;
    const { result, transfer } = leanResult(solved);
    const opened = openResult(structuredClone(result, { transfer }));
    const before = leanReads.unpacked;
    const stored = structuredClone(stillPacked(opened)); // as IndexedDB copies what it is given
    expect(leanReads.unpacked).toBe(before);
    const back = openResult(stored);
    expect(back.markov.nodes).toEqual(solved.markov.nodes);
    expect(back.markov.edges).toEqual(solved.markov.edges);
    expect(back.markov.expectedCost).toBe(solved.markov.expectedCost);
    expect(stillPacked(solved)).toBe(solved); // never packed: stored as it is
  });

  it('keeps a small graph as plain arrays', () => {
    const other = withGraph(solved.markov, solved.markov, { expectedCost: 3 });
    expect(other.nodes).toBe(solved.markov.nodes);
    expect(leanGraph(solved.markov).edges).toBe(solved.markov.edges);
  });

  it('keeps only the last graph read once the kept ones pass the size allowance', () => {
    leanAt.min = 0;
    const open = (): ReturnType<typeof openResult> => {
      const { result, transfer } = leanResult(solved);
      return openResult(structuredClone(result, { transfer }));
    };
    leanKeep.items = solved.markov.nodes.length + solved.markov.edges.length; // room for one
    const first = open();
    const second = open();
    const read = (m: ReturnType<typeof open>['markov']): unknown => [m.nodes, m.edges];
    read(first.markov);
    read(second.markov);
    const before = leanReads.unpacked;
    read(second.markov); // the last read: kept
    expect(leanReads.unpacked).toBe(before);
    void first.markov.nodes; // pushed out by the second: unpacked again
    expect(leanReads.unpacked).toBe(before + 1);
  });
});
