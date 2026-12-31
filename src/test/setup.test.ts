// The stand-in Worker of setup.ts stops where the real one does: a solve nobody waits for any more never runs.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran = vi.hoisted(() => [] as unknown[]);
vi.mock('../lib/engine', () => ({ loadEngine: () => Promise.resolve({}) }));
vi.mock('../lib/solve', () => ({ runSolve: (_eng: unknown, req: unknown) => { ran.push(req); return {}; } }));

const post = (req: string): { worker: Worker; done: Promise<unknown> } => {
  const worker = new Worker('engine.worker.ts');
  const done = new Promise((resolve) => { worker.onmessage = (e: MessageEvent<{ type: string }>) => { if (e.data.type === 'done') resolve(e.data); }; });
  worker.postMessage({ id: 1, req });
  return { worker, done };
};

describe("the tests' stand-in Worker", () => {
  beforeEach(() => { ran.length = 0; });

  it('answers a solve asked in the same test', async () => {
    await post('asked').done;
    expect(ran).toEqual(['asked']);
  });

  it('never runs a solve whose worker was terminated', async () => {
    post('cancelled').worker.terminate();
    await post('after it').done;
    expect(ran).toEqual(['after it']);
  });

  // Two tests on purpose: the first ends with its solve still to come, as a page test does.
  it('leaves a solve behind when it ends', () => { post('left behind'); });
  it('does not run what the test before it left behind', async () => {
    await post('its own').done;
    expect(ran).toEqual(['its own']);
  });
});
