import { describe, it, expect, vi, afterEach } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { serverLookup, lookUp, memoGet, sendPlan, PLAN_BODY_MAX, answerWait, useCheckerForTests, UNCHECKED_MIN_STATES } from './serverCache.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { pack, unpack } from '../lib/pack.ts';

const reported = vi.hoisted(() => [] as { message: string; origin: string | undefined }[]);
vi.mock('../lib/sentry.ts', () => ({ reportError: (e: Error, c?: { tags?: Record<string, string> }) => { reported.push({ message: e.message, origin: c?.tags?.origin }); } }));

// EVERY CRAFT IS SOLVED IN THE BROWSER. The server only checks a plan a browser sent, and hands its checked
// answer to the next player who asks: a look-up never starts a solve there.

const req = (n: number) => ({ kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] }, targets: [{ modId: `m${n}`, tierDisplay: 1 }] }) as unknown as SolveRequest;
const answer = { kind: 'item', markov: { bound: 'exact', expectedCost: 7 } };
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
/** A finished look-up, and the answer it points at, packed as the server sends it (src/lib/pack.ts). */
const done = (key: string, bound = 'exact') => ({ key, status: 'done', bound, expectedCost: 7, bytes: 100, answer: `/api/solve/${key}/answer` });
const packed = (r: unknown) => Promise.resolve(new Response(pack(r) as BlobPart, { status: 200 }));

afterEach(() => { vi.unstubAllGlobals(); });

describe('looking a craft up on the server', () => {
  it('comes back at once when the server has a checked answer, and is remembered in the tab', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed(answer) : reply(done('k')); }));
    expect(await serverLookup(req(1))).toEqual(answer);
    expect(memoGet(req(1))).toEqual(answer);
    expect(urls).toEqual(['/api/solve/peek', '/api/solve/k/answer']); // the look-up, which never starts a solve, then the answer
  });

  it('gives nothing when the server has no answer, or one that is only a bound — the browser solves it', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply({ key: 'k', status: 'unknown' })));
    expect(await serverLookup(req(2))).toBeNull();
    // Still running when the wait is up (a short one here): the browser solves it.
    vi.stubGlobal('fetch', vi.fn(() => reply({ key: 'k', status: 'running' })));
    expect(await serverLookup(req(3), 900)).toBeNull();
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.endsWith('/answer') ? packed({ kind: 'item', markov: { bound: 'upper', expectedCost: 7 } }) : reply(done('k', 'upper')))));
    expect(await serverLookup(req(4))).toBeNull();
    // An answer that is not one (a tab's look-up must never throw on what a server sends).
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.endsWith('/answer') ? reply({ markov: {} }) : reply(done('k')))));
    expect(await serverLookup(req(10))).toBeNull();
    // A look-up from a server that names an answer somewhere else entirely is not followed.
    const f = vi.fn(() => reply({ ...done('k'), answer: 'https://elsewhere.example/x' }));
    vi.stubGlobal('fetch', f);
    expect(await serverLookup(req(11))).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('waits for a plan being checked or re-priced on the server, then takes its answer', async () => {
    const urls: string[] = [];
    let polls = 0;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      urls.push(url);
      if (url === '/api/solve/peek') return reply({ key: 'k7', status: 'running', fraction: 0 });
      if (url.endsWith('/answer')) return packed(answer);
      return reply(++polls < 2 ? { key: 'k7', status: 'running', fraction: 0.5 } : done('k7'));
    }));
    expect(await serverLookup(req(7))).toEqual(answer);
    expect(urls).toEqual(['/api/solve/peek', '/api/solve/k7', '/api/solve/k7', '/api/solve/k7/answer']);
  });

  it('gives a big answer the time it takes to come down, a few seconds on a small one', () => {
    expect(answerWait(100)).toBe(6_000);
    // A held Quarterstaff's step 2, ~25 MB gzipped: well over a minute and a half on a slow line, under ten.
    expect(answerWait(25_000_000)).toBe(105_000);
    expect(answerWait(10 ** 10)).toBe(600_000);
    expect(answerWait(undefined)).toBe(5_000);
  });

  it('gives up on a server that answers and then never finishes, instead of holding the craft back for good', async () => {
    vi.useFakeTimers();
    try {
      // Headers back, body never: a look-up that never settled kept the whole run (and its share button) waiting.
      const stalled = (init?: RequestInit): Promise<Response> => Promise.resolve(new Response(new ReadableStream({
        start(c) { init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); },
      }), { status: 200 }));
      vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => stalled(init)));
      const peek = serverLookup(req(8));
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(peek).resolves.toBeNull();
      // A poll while the server checks a plan that never comes back at all.
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (url === '/api/solve/peek'
        ? reply({ key: 'k9', status: 'running', fraction: 0 })
        : new Promise<Response>((_ok, no) => { init?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))); }))));
      const poll = serverLookup(req(9));
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(poll).resolves.toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('gives nothing when the server can\'t be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))));
    expect(await serverLookup(req(5))).toBeNull();
    vi.stubGlobal('fetch', vi.fn(() => reply({ status: 'error', message: 'not found' }, 404)));
    expect(await serverLookup(req(6))).toBeNull();
  });
});

describe('a big plan the server kept from older prices', () => {
  it('is re-costed here at today\'s prices, and shown as the re-cost draws it; one that will not re-cost is solved here, never dropped', async () => {
    const recosted = { kind: 'item', markov: { bound: 'upper', expectedCost: 9 } } as unknown as SolveResult;
    const asked: (boolean | undefined)[] = [];
    useCheckerForTests(((_r: SolveRequest, _a: SolveResult, recost?: boolean) => { asked.push(recost); return Promise.resolve({ ok: true, ms: 1, states: 1, unproven: 0, answer: recosted }); }) as never);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed({ req: req(30), answer }) : reply({ ...done('k'), unchecked: true, reprice: true }); }));
    expect(await serverLookup(req(30))).toEqual(recosted);
    expect(asked).toEqual([true]);
    expect(memoGet(req(30))).toEqual(recosted);
    // A plan that will not re-cost at today's prices: no answer, and no drop (it was right on its day).
    useCheckerForTests((() => Promise.resolve({ ok: false, ms: 1, reason: 'no' })) as never);
    urls.length = 0;
    expect(await serverLookup(req(31))).toBeNull();
    expect(urls.some((u) => u.endsWith('/drop'))).toBe(false);
  });
});

describe('a plan kept at other prices than this tab was opened with', () => {
  it('is re-costed, not called wrong and dropped for everyone', async () => {
    const asked: (boolean | undefined)[] = [];
    const setChecker = useCheckerForTests; // a test seam, not a React hook
    setChecker(((_r: SolveRequest, _a: SolveResult, recost?: boolean) => { asked.push(recost); return Promise.resolve({ ok: false, ms: 1, reason: 'no' }); }) as never);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed({ req: req(32), answer }) : url.endsWith('/drop') ? reply({}) : reply({ ...done('k32'), unchecked: true, prices: 'new' }); }));
    expect(await serverLookup(req(32), undefined, 'old')).toBeNull();
    expect(asked).toEqual([true]);
    expect(urls.some((u) => u.endsWith('/drop'))).toBe(false);
    // At the same prices it is checked as ever, and a wrong one is dropped.
    expect(await serverLookup(req(33), undefined, 'new')).toBeNull();
    expect(asked).toEqual([true, false]);
    expect(urls.some((u) => u.endsWith('/drop'))).toBe(true);
  });
});

describe('a re-costed plan asked for again in the same tab', () => {
  it('is taken from the tab, not fetched and re-costed again (a minute or more on a big step)', async () => {
    const recosted = { kind: 'item', markov: { bound: 'upper', expectedCost: 9 } } as unknown as SolveResult;
    let checks = 0;
    useCheckerForTests((() => { checks++; return Promise.resolve({ ok: true, ms: 1, states: 1, unproven: 0, answer: recosted }); }) as never);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed({ req: req(32), answer }) : reply({ ...done('k32'), unchecked: true, reprice: true }); }));
    expect(await lookUp(req(32))).toEqual({ result: recosted, here: false });
    expect(checks).toBe(1);
    urls.length = 0;
    // The same craft again (a second Solve, or back then forward): the server has only this plan, at these prices.
    expect(await lookUp(req(32))).toEqual({ result: recosted, here: false });
    expect(checks).toBe(1);
    expect(urls).toEqual([]);
  });
});

describe('a re-costed plan asked for again after a reload', () => {
  it('is taken from this browser\'s disk, not fetched and re-costed again, until the next price refresh', async () => {
    const recosted = { kind: 'item', markov: { bound: 'upper', expectedCost: 9 } } as unknown as SolveResult;
    const { solveDisk } = await import('./solveDisk.ts');
    const map = new Map<string, unknown>();
    const shelf = { get: (k: string) => Promise.resolve(map.get(k)), put: (k: string, v: unknown) => { map.set(k, v); return Promise.resolve(); }, keys: () => Promise.resolve([...map.keys()]), delete: (k: string) => { map.delete(k); return Promise.resolve(); } };
    const tab = async (version: string): Promise<{ lookUp: typeof lookUp; checks: () => number }> => {
      vi.resetModules();
      const m = await import('./serverCache.ts');
      m.useShelfForTests(solveDisk(null, JSON.stringify, () => true));
      m.useRecostShelfForTests(solveDisk(shelf, JSON.stringify, () => true, version));
      let n = 0;
      m.useCheckerForTests((() => { n++; return Promise.resolve({ ok: true, ms: 1, states: 1, unproven: 0, answer: recosted }); }) as never);
      return { lookUp: m.lookUp, checks: () => n };
    };
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed({ req: req(33), answer }) : reply({ ...done('k33'), unchecked: true, reprice: true }); }));
    const first = await tab('prices-1');
    expect(await first.lookUp(req(33))).toEqual({ result: recosted, here: false });
    expect(first.checks()).toBe(1);
    // A reload: a fresh tab over the same disk, at the same prices.
    urls.length = 0;
    const second = await tab('prices-1');
    expect(await second.lookUp(req(33))).toEqual({ result: recosted, here: false });
    expect(second.checks()).toBe(0);
    expect(urls).toEqual([]);
    // After a price refresh the kept copy is no answer: fetched and re-costed again.
    const third = await tab('prices-2');
    expect(await third.lookUp(req(33))).toEqual({ result: recosted, here: false });
    expect(third.checks()).toBe(1);
  });
});

describe('a shared plan a browser refuses', () => {
  it('is reported, so a broken plan is seen and not only solved around: the check and the re-cost both', async () => {
    reported.length = 0;
    useCheckerForTests((() => Promise.resolve({ ok: false, ms: 1, reason: 'the plan leaves out the outcomes of a move it plays' })) as never);
    for (const [n, reprice] of [[40, false], [41, true]] as const) {
      vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/answer') ? packed({ req: req(n), answer })
        : url.endsWith('/drop') ? reply({}) : reply({ ...done(`k${n}`), unchecked: true, ...(reprice ? { reprice: true } : {}) })));
      expect(await serverLookup(req(n))).toBeNull();
    }
    expect(reported).toEqual([
      { message: 'shared plan refused (check): the plan leaves out the outcomes of a move it plays', origin: 'shared-plan-check' },
      { message: 'shared plan refused (re-cost): the plan leaves out the outcomes of a move it plays', origin: 'shared-plan-recost' },
    ]);
    // A plan that passes is not reported.
    useCheckerForTests(((_r: SolveRequest, a: SolveResult) => Promise.resolve({ ok: true, ms: 1, states: 1, unproven: 0, answer: a })) as never);
    vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/answer') ? packed({ req: req(42), answer }) : reply({ ...done('k42'), unchecked: true })));
    expect(await serverLookup(req(42))).not.toBeNull();
    expect(reported.length).toBe(2);
  });

  it('is dropped from the server only when the check found it wrong: never when the check could not finish here', async () => {
    const setChecker = useCheckerForTests; // a test seam, not a React hook
    const drops = async (n: number, checked: object): Promise<string[]> => {
      setChecker((() => Promise.resolve({ ms: 1, ...checked })) as never);
      const urls: string[] = [];
      vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); return url.endsWith('/answer') ? packed({ req: req(n), answer })
        : url.endsWith('/drop') ? reply({}) : reply({ ...done(`k${n}`), unchecked: true }); }));
      expect(await serverLookup(req(n))).toBeNull(); // solved here either way
      return urls.filter((u) => u.endsWith('/drop'));
    };
    // Found wrong: nobody else is handed it.
    expect(await drops(43, { ok: false, reason: 'the plan leaves out the outcomes of a move it plays' })).toEqual(['/api/solve/k43/drop']);
    // Out of time on a slow device, a checker that crashed or never loaded (a tab left open across the daily
    // redeploy): nothing was found wrong, and the next player's browser may well finish the check.
    expect(await drops(44, { ok: false, inconclusive: true, reason: 'the check ran out of time' })).toEqual([]);
    expect(await drops(45, { ok: false, inconclusive: true, reason: 'the checker crashed' })).toEqual([]);
  });
});

describe('a plan solved here, sent up for the next player', () => {
  const routes = { actCost: Float64Array.from([5]), goal: Uint8Array.from([0, 1]), goalIdx: 1, restartIdx: 0, canRestart: false, rerollAbove: Float64Array.from([Infinity, Infinity]), keys: ['a', 'b'], obstacles: { prefix: 0, suffix: 0 }, act: Int32Array.from([0, -1]), actions: [{ kind: 'chaos' }], positions: [['m']], value: Float64Array.from([5, 0]),
    outStart: Int32Array.from([0, 1, 1]), outTo: Int32Array.from([1]), outProb: Float64Array.from([1]) };
  const nodes = [{ id: 'a', isStart: true, isGoal: false }, { id: 'b', isGoal: true, visitRate: 1, rarity: 'rare', junkPrefixes: 0, junkSuffixes: 0, present: ['m'], blocked: [] }];
  const plan = { kind: 'lab', markov: { bound: 'exact', feasible: true, expectedCost: 5, nodes, edges: [], routes, replay: { movesPerCraft: { restart: 3 } } } } as unknown as SolveResult;
  const white = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'm20', tierDisplay: 1 }] } as unknown as SolveRequest;
  type Sent = { req: { targets: { modId: string }[] }; answer: SolveResult; states: number; note: { goals: { isGoal: boolean }[]; carry: { endings: unknown; values: unknown }; bases: unknown } };
  const read = (body: ArrayBuffer): Sent => unpack(new Uint8Array(gunzipSync(new Uint8Array(body)))) as Sent;

  // Since 2026-12-16 the server checks no plan (solveServer.mjs `MAX_JOBS`): every plan goes up whole, cut to its
  // route, for the next player's browser to check, with the craft's size and the note the recipe library reads.
  it('carries the craft, the plan cut to its route, how many states the craft has and its note', async () => {
    const posts: { url: string; type: string; body: ArrayBuffer }[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      posts.push({ url, type: String((init?.headers as Record<string, string>)['content-type']), body: init?.body as ArrayBuffer });
      return reply({ key: 'k', used: true, unchecked: true }, 202);
    }));
    expect(await sendPlan(white, plan)).toBe(true);
    expect(posts.map((p) => p.url)).toEqual(['/api/solve/seed']);
    expect(posts[0]!.type).toBe('application/x-poe2-plan+gzip');
    const body = read(posts[0]!.body);
    expect(body.req.targets[0]!.modId).toBe('m20');
    expect('seed' in body).toBe(false);
    expect(body.states).toBe(2);
    expect([...body.answer.markov.routes!.keys]).toEqual(['a', 'b']);
    // No drawn plan (the checking browser draws it again), but its finished states are in the note.
    expect(body.answer.markov.nodes).toEqual([]);
    expect(body.note.goals).toHaveLength(1);
    expect(body.note.goals[0]).toMatchObject({ isGoal: true, present: ['m'] });
    // A step from a white base keeps its endings, for a step 2 after it (planNote.ts `carryNote`).
    expect(Array.isArray(body.note.carry.endings)).toBe(true);
    expect(body.note.carry.values).toBeNull();
    // How often it starts over, which a library card's quality is counted on (qualityPlan.ts `basesOf`).
    expect(body.note.bases).toEqual({ again: 3, white: false, omen: false });
  });

  it('says which prices it was solved at', async () => {
    const posts: ArrayBuffer[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => { posts.push(init?.body as ArrayBuffer); return reply({ key: 'k', used: true }, 202); }));
    await sendPlan({ ...white, baseCost: 3 } as SolveRequest, plan, undefined, undefined, '0123456789abcdef');
    expect(read(posts[0]!)).toMatchObject({ prices: '0123456789abcdef' });
  });

  it('sends a held step too', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { posts.push(url); return reply({ key: 'k', used: true }, 202); }));
    expect(await sendPlan(req(21), plan)).toBe(true);
    expect(posts).toEqual(['/api/solve/seed']);
  });

  it('still sends only the moves where the server checks plans itself (a server with MAX_JOBS set)', async () => {
    const posts: ArrayBuffer[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => { posts.push(init?.body as ArrayBuffer); return reply({ key: 'k', used: true }, 202); }));
    expect(await sendPlan(white, plan, PLAN_BODY_MAX, 150_000)).toBe(true);
    const body = unpack(new Uint8Array(gunzipSync(new Uint8Array(posts[0]!)))) as { seed: Record<string, unknown> };
    expect(Object.keys(body.seed).sort()).toEqual(['act', 'actions', 'keys', 'positions']);
    expect(UNCHECKED_MIN_STATES).toBe(0);
  });

  it('sends nothing for an answer that is only a bound, a held item priced against a fresh start, or a plan past the server\'s limit', async () => {
    const f = vi.fn(() => reply({}));
    vi.stubGlobal('fetch', f);
    expect(await sendPlan(white, { ...plan, markov: { ...plan.markov, bound: 'upper' } })).toBe(false);
    const orFresh = { kind: 'lab', from: { item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] } }, targets: [], orFresh: true } as unknown as SolveRequest;
    expect(await sendPlan(orFresh, plan)).toBe(false);
    // Past the limit even gzipped: keys that do not repeat, so they do not zip down.
    const noise = (n: number) => Array.from({ length: n }, (_, i) => `${i}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);
    const huge = { ...plan, markov: { ...plan.markov, routes: { ...plan.markov.routes!, keys: noise(20_000) } } } as unknown as SolveResult;
    expect(await sendPlan(white, huge, 200_000)).toBe(false);
    expect(PLAN_BODY_MAX).toBe(256 * 1024 * 1024); // solveServer.mjs MAX_PLAN_BODY, its default
    expect(f).not.toHaveBeenCalled();
  });

  // A plan that plays Hinekora's Lock is shared like any other (the maintainer's call, 2026-12-03): the next player's
  // browser checks it (markovCheckLock.ts, lockShare.test.ts).
  it('sends a plan that plays Hinekora\'s Lock', async () => {
    const posts: ArrayBuffer[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => { posts.push(init?.body as ArrayBuffer); return reply({ key: 'k', used: true }, 202); }));
    const lock = { currency: 'lock', orb: { currency: 'exalt', strength: 'base' }, else: { currency: 'chaos' } };
    const lockRoutes = {
      ...routes, keys: ['a', 'b'], act: Int32Array.from([1, -1]), actions: [{ currency: 'chaos' }, lock], positions: [['m']], value: Float64Array.from([5, 0]),
      outStart: Int32Array.from([0, 1, 1]), outTo: Int32Array.from([1]), outProb: Float64Array.from([1]), lockUsed: Uint8Array.from([1]),
    };
    const locked = { ...plan, markov: { ...plan.markov, routes: lockRoutes } } as unknown as SolveResult;
    expect(await sendPlan(white, locked)).toBe(true);
    expect(read(posts[0]!).answer.markov.routes!.actions.map((a) => (a as { currency: string }).currency)).toEqual(['chaos', 'lock']);
  });
});
