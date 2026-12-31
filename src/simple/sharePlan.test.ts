import { describe, it, expect, vi, afterEach } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { LEFT_OUT, asSaved, loadPlan, readPlan, savePlan, stageKey, type SharedPlan } from './sharePlan.ts';

// OPENING A SHARED LINK fetches its saved plan before the page does anything else (SimpleApp: the plan, or else
// the craft worked out here). So a fetch that never settles holds the whole page: no plan and no solve.

const ID = 'abcdefghijklmnopqrstuv';
const plan = {
  v: 1, craft: 'c', rates: { divine: 100 },
  stages: [{ req: { kind: 'lab' }, result: { markov: { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: [], edges: [] } } }],
};
const text = JSON.stringify(plan);

/** A body that sends `parts` one every `everyMs`, then (unless `end`) goes quiet. Aborting the request errors it,
 *  as a real fetch does. */
function body(parts: readonly string[], everyMs: number, end: boolean, signal?: AbortSignal | null): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      signal?.addEventListener('abort', () => { try { c.error(new DOMException('aborted', 'AbortError')); } catch { /* closed */ } });
      parts.forEach((p, i) => setTimeout(() => {
        try { c.enqueue(enc.encode(p)); if (end && i === parts.length - 1) c.close(); } catch { /* errored */ }
      }, everyMs * (i + 1)));
    },
  });
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("a step saved before its new bases' quality was counted", () => {
  const was = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [], baseCost: 10 } as const;
  const now = { ...was, perBase: { key: 'catalyst:flesh', n: 12 } };
  it('is still the same step, and is read as it was solved', () => {
    expect(stageKey(now)).toBe(stageKey(was));
    const result = {} as SharedPlan['stages'][number]['result'];
    expect(asSaved(now, [{ req: was, result }])).toEqual(was);
    const other = { ...was, perBase: { key: 'catalyst:flesh', n: 9 } };
    expect(asSaved(now, [{ req: other, result }])).toEqual(other);
  });
});

describe('loading a shared plan', () => {
  it('reads a plan the server sends', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(text, { status: 200 }))));
    expect((await loadPlan(ID))?.stages).toHaveLength(1);
  });

  it('gives up on a server that sends the headers and then stalls mid-plan, so the page works the craft out instead', async () => {
    vi.useFakeTimers();
    // Half the plan, then nothing: the clock used to stop once the headers were in, and the link never opened.
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(new Response(body([text.slice(0, 20)], 1_000, false, init?.signal), { status: 200 }))));
    let settled = false;
    const load = loadPlan(ID).then((p) => { settled = true; return p; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(true);
    await expect(load).resolves.toBeNull();
  });

  it('keeps reading a big plan that arrives slowly but steadily, however long it takes in all', async () => {
    vi.useFakeTimers();
    // Ten pieces 10 s apart: 100 s in all, never 15 s without a byte.
    const n = 10;
    const size = Math.ceil(text.length / n);
    const parts = Array.from({ length: n }, (_, i) => text.slice(i * size, (i + 1) * size));
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(new Response(body(parts, 10_000, true, init?.signal), { status: 200 }))));
    const load = loadPlan(ID);
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await load)?.craft).toBe('c');
  });

  it('gives nothing for a bad id, a missing plan or a server out of reach', async () => {
    const f = vi.fn(() => Promise.resolve(new Response('{}', { status: 404 })));
    vi.stubGlobal('fetch', f);
    expect(await loadPlan('not-an-id')).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(await loadPlan(ID)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))));
    expect(await loadPlan(ID)).toBeNull();
  });
});

// A plan saved before 2026-12-23 may play a Necromancy omen on the Mark of the Abyssal Lord, which the game refuses:
// it is no plan, so its link works the craft out again. The labels are the ones the page draws (`actionLabel`).
describe('a saved plan with a move the game refuses', () => {
  const withNode = (node: object): unknown => ({
    ...plan, stages: [...plan.stages, { ...plan.stages[0]!, result: { markov: { ...plan.stages[0]!.result.markov, nodes: [{ action: 'Annul' }, node] } } }],
  });
  it.each([
    { action: 'Desecrate (Sinistral, on the Mark)' },
    { action: 'Desecrate (Ancient, Dextral, Omen of Abyssal Echoes, on the Mark)' },
    { action: 'Annul', nextBest: { action: 'Desecrate (Omen of the Liege, Dextral, on the Mark)', expectedCost: 1 } },
    // An Essence of the Abyss on an item holding a desecrated modifier (played for some hours of 2026-12-31).
    { action: 'Essence of the Abyss (Sinistral)', desecratedJunk: 'prefix' },
    { action: 'Essence of the Abyss', desecratedTarget: 'Cold Damage' },
    // A Perfect Essence on an item holding a crafted modifier (the same hours).
    { action: 'Perfect Essence (Dextral)', present: [], obstacles: [{ text: '% increased Strength', essence: true }] },
    { action: 'Essence of the Abyss', present: [{ text: 'Cast Speed', essence: true }] },
  ])('is not opened: %o', (node) => { expect(readPlan(withNode(node))).toBeNull(); });
  it.each([
    { action: 'Desecrate (on the Mark)' },
    { action: 'Desecrate (Omen of the Liege, Omen of Abyssal Echoes, on the Mark)' },
    { action: 'Desecrate (Sinistral)' },
    { action: 'Essence of the Abyss (Dextral)' },
    { action: 'Annul (Sinistral)', desecratedJunk: 'prefix' },
    { action: 'Perfect Essence', present: [{ text: 'Life' }] },
    { action: 'Annul (Dextral)', present: [{ text: 'Cast Speed', essence: true }] },
  ])('is opened without one: %o', (node) => { expect(readPlan(withNode(node))?.stages).toHaveLength(2); });
});

// The library's Energy shield helmet with 5 mods: "about 43 div" on its card, then minutes of working it out, as two of the
// plan's ways the page does not show played the move. The way it does show is whole and is what the card's cost is.
describe('a saved plan whose refused move is in a way it does not show', () => {
  const stage = (req: object, expectedCost: number, ...nodes: object[]): object => ({ req, result: { markov: { ...plan.stages[0]!.result.markov, expectedCost, nodes, routes: {}, replay: {} } } });
  const white = { kind: 'lab', from: { baseId: 'B' } };
  const item = { prefixes: [], suffixes: [] };
  const bad = { action: 'Desecrate (Sinistral, on the Mark)' };
  const two = (cost: number): unknown => ({ ...plan, stages: [stage(white, 10, { action: 'Annul' }), stage({ kind: 'item', item }, cost, bad), stage(white, 5, { action: 'Annul' }), stage({ kind: 'item', item }, 95, { action: 'Annul' })] });
  it('opens with that way alone, the other as one that can\'t be made', () => {
    const read = readPlan(two(190))!;
    expect(read.stages.map((s) => s.result.markov.feasible)).toEqual([false, false, true, true]);
    expect(read.stages.map((s) => s.result.markov.expectedCost)).toEqual([Infinity, Infinity, 5, 95]);
    expect(read.stages.map((s) => s.result.markov.nodes.length)).toEqual([0, 0, 1, 1]);
    expect(read.stages[1]!.result.markov.routes).toBeUndefined();
    expect(read.stages.map((s) => s.result.markov.reason)).toEqual([LEFT_OUT, LEFT_OUT, undefined, undefined]);
  });
  it('is not opened where that way is the cheapest, or near it', () => {
    expect(readPlan(two(20))).toBeNull();
    expect(readPlan(two(100))).toBeNull();
  });
  it('is not opened where a step able to start over makes that way the cheapest', () => {
    const p = two(190) as { stages: object[] };
    p.stages.splice(2, 0, stage({ kind: 'lab', rebuyable: true, from: { item } }, 30, { action: 'Annul' }));
    expect(readPlan(p)).toBeNull();
  });
});

// COPYING A LINK to a worked-out craft saves its plan first, and the share button reads "Saving…" (disabled)
// until the save settles (SimpleApp `copyLink`). A save that never settles left the button stuck there for
// good: no link at all, not even the craft-only one the page falls back to when a save fails.
describe('saving a shared plan', () => {
  const toSave = plan as unknown as SharedPlan;
  // Only the save's own clock is faked: the gzip the plan is sent through runs on Node's real streams, which
  // stall under fake immediates.
  const SAVE_CLOCK: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['setTimeout', 'clearTimeout'] };
  /**
   * Until the plan, zipped on real streams, has gone to `fetch`: only then is the clock moved on. Bounded by real
   * time, not by turns of the event loop: on a loaded machine a thousand turns passed before the gzip was done, the
   * clock moved on before `fetch` set its own timer, and the four-minute answer below never came (a 30 s timeout).
   */
  const untilSent = async (): Promise<void> => {
    const until = Date.now() + 20_000;
    while (!vi.mocked(fetch).mock.calls.length && Date.now() < until) await new Promise((ok) => setImmediate(ok));
  };
  /** Until `done()`, or a thousand turns of the real event loop: the give-up runs through real streams too. */
  const until = async (done: () => boolean): Promise<void> => {
    for (let i = 0; i < 1000 && !done(); i++) await new Promise((ok) => setImmediate(ok));
  };

  it('gives the plan up on a server that never answers, so the link still carries the craft', async () => {
    vi.useFakeTimers(SAVE_CLOCK);
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_ok, fail) => {
      init?.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')));
    })));
    let settled = false;
    const save = savePlan(toSave).then((id) => { settled = true; return id; });
    await untilSent();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await until(() => settled);
    expect(settled).toBe(true);
    await expect(save).resolves.toBeNull();
  });

  it('gives up on an answer whose body stalls after the headers', async () => {
    vi.useFakeTimers(SAVE_CLOCK);
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(new Response(body(['{"id":'], 1_000, false, init?.signal), { status: 200 }))));
    let settled = false;
    const save = savePlan(toSave).then((id) => { settled = true; return id; });
    await untilSent();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await until(() => settled);
    expect(settled).toBe(true);
    await expect(save).resolves.toBeNull();
  });

  it('waits for a big plan that is slow to go up, as long as the server itself would', async () => {
    vi.useFakeTimers(SAVE_CLOCK);
    // Four minutes to answer: inside the server's own five-minute clock on a request, so not given up on.
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((ok, fail) => {
      init?.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')));
      setTimeout(() => ok(new Response(JSON.stringify({ id: ID }), { status: 200 })), 4 * 60_000);
    })));
    const save = savePlan(toSave);
    await untilSent();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await save).toBe(ID);
  });

  it('sends the plan gzipped, which the server takes up to far past its plain limit', async () => {
    let sent: { headers: Record<string, string>; bytes: Buffer } | null = null;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      sent = { headers: init?.headers as Record<string, string>, bytes: Buffer.from(init?.body as ArrayBuffer) };
      return Promise.resolve(new Response(JSON.stringify({ id: ID }), { status: 200 }));
    }));
    expect(await savePlan(toSave)).toBe(ID);
    expect(sent!.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(sent!.bytes).toString('utf8')).toBe(text);
  });

  it('gives no id for a refusal or an answer that is not one', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 413 }))));
    expect(await savePlan(toSave)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ id: 'short' }), { status: 200 }))));
    expect(await savePlan(toSave)).toBeNull();
  });
});
