// The Rust solve's improvement passes on several threads (packages/optimizer/src/rustThreads.ts): the speed bench's
// coverage crafts, which between them play every move, solved with the sweeps in TypeScript and then in Rust with
// three helper threads: the same cost, bound, plan and every state's value, bit for bit. Its own file: the threaded
// module must be the first this file's thread makes.

import { afterAll, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { setRustSolve } from '../../packages/optimizer/src/rustSolve.ts';
import { rustThreadCount, rustThreadCounts, startRustThreads, stopRustThreads } from '../../packages/optimizer/src/rustThreads.ts';
import { startRustThreadsNode } from '../../packages/optimizer/src/rustThreadsNode.ts';
import { planPrint } from '../../scripts/speed-bench-plan.mts';
import { runSolve } from './solve.ts';
import { CASES } from '../../scripts/speed-bench-cases.mts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const div = prices.currency.divine!;

afterAll(() => { setRustSolve(undefined); stopRustThreads(); });

const bitsOf = (v: Float64Array): string => {
  const u = new Uint32Array(v.buffer, v.byteOffset, v.length * 2);
  let h = 2166136261;
  for (let j = 0; j < u.length; j++) h = Math.imul(h ^ u[j]!, 16777619);
  return `${v.length}:${(h >>> 0).toString(16)}`;
};

describe('the Rust passes on several threads', () => {
  it('a helper that never comes up leaves one thread, and nothing switched', async () => {
    const dead = { post: () => undefined, terminate: () => undefined };
    expect(await startRustThreads(2, () => dead, 50)).toBe(false);
    expect(rustThreadCount()).toBe(1);
  });

  it('solve every coverage craft as the TypeScript does, bit for bit', async () => {
    expect(await startRustThreadsNode(3)).toBe(true);
    expect(rustThreadCount()).toBe(4);
    const solveAll = (rust: boolean): string[] => {
      setRustSolve(rust);
      return CASES.map((c) => {
        const r = runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov;
        const plan = r.routes ? planPrint(r.routes, r.routes.restartIdx) : undefined;
        return `${c.name} ${r.expectedCost} ${r.bound} ${r.routes ? bitsOf(r.routes.value) : '-'} ${JSON.stringify(plan)}`;
      });
    };
    const ts = solveAll(false);
    const before = rustThreadCounts.passes;
    const rust = solveAll(true);
    // The threads engaged: a run that never reached them would pass by comparing one thread with the TypeScript.
    expect(rustThreadCounts.passes).toBeGreaterThan(before);
    expect(rust).toEqual(ts);
  }, 600_000);
});
