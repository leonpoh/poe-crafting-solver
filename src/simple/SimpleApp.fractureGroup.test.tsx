// A fracture-first plan (fractureFirst.ts) whose first side holds a group ("any 1 of these"): its step 2 starts from
// the item step 1 made, the group's mod included, as a split's step 2 does. Until 2026-12-24 step 2 was asked from an
// item without it, so its card began on an item missing a mod just made and its cost paid to make it again.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as EngineModule from '../lib/engine.ts';
import type * as ClientModule from '../lib/engineClient.ts';
import type * as CacheModule from './serverCache.ts';
import type { ExistingItem } from '../lib/engineTypes.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { openPage, withPrices } from '../test/simplePage.tsx';
import { fromServer, toServerWhole } from './serverCache.ts';
import { stageKey, type SharedPlan } from './sharePlan.ts';
import { encodeCraft, SHARE_PARAM, type SharedTarget } from './share.ts';

// The orbs fracture first spends, priced low, so the way is always worth working out.
const engine = withPrices({ fracturing: 0.01, annul: 0.01 });
const solved: SolveRequest[] = [];
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      solved.push(req);
      try { ok(runSolve(engine, req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof EngineModule>()), loadEngine: () => Promise.resolve(engine) }));
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof ClientModule>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
// Nothing kept between the two halves of the test: what the opened plan doesn't answer is solved, and seen here.
vi.mock('./serverCache.ts', async (orig) => ({ ...(await orig<typeof CacheModule>()), remember: () => Promise.resolve() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const modsOf = (i: ExistingItem) => [...i.prefixes, ...i.suffixes];
/** Fracture first's step 2: a held item with the locked mod on it, for every wanted mod. */
const stepTwos = (): ExistingItem[] => solved.flatMap((r) => (r.kind === 'item' && modsOf(r.item).some((m) => m.fractured) ? [r.item] : []));

async function plan(targets: SharedTarget[]): Promise<string> {
  solved.length = 0;
  const code = encodeCraft({
    startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets, runes: [],
    baseDiv: '0.001', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false,
  });
  await openPage(`/?${SHARE_PARAM}=${code}`);
  await waitFor(() => expect(document.querySelector('.s-results')).not.toBeNull(), { timeout: 240_000 });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Find the cheapest way' })).toBeEnabled(), { timeout: 240_000, interval: 100 });
  return code;
}

describe('fracture first with a group on the side crafted first', () => {
  it('starts step 2 from the item step 1 made, the group\'s mod included; a plan saved without it opens as saved', async () => {
    // Two lone prefixes, the lock among them, and one of three resistances: the resistance is step 1's.
    const code = await plan([
      { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      { modId: 'Rings/IncreasedMana', tierDisplay: 2 },
      { modId: 'Rings/FireResistance', tierDisplay: 5, slot: 1, need: 1 },
      { modId: 'Rings/ColdResistance', tierDisplay: 5, slot: 1, need: 1 },
      { modId: 'Rings/LightningResistance', tierDisplay: 5, slot: 1, need: 1 },
    ]);
    const items = stepTwos();
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) {
      expect(i.prefixes.map((m) => m.fractured)).toEqual([true]);
      expect(i.suffixes).toEqual([{ modId: 'Rings/FireResistance', tierDisplay: 5 }]);
    }

    // The same plan as one saved before then holds it: step 2 asked from an item with the locked mod alone.
    let sent = '';
    vi.stubGlobal('prompt', vi.fn());
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url !== '/api/share') return Promise.reject(new TypeError('offline'));
      sent = init?.body instanceof ArrayBuffer ? gunzipSync(Buffer.from(init.body)).toString('utf8') : typeof init?.body === 'string' ? init.body : '';
      return Promise.resolve(new Response(`{"id":"${ID}"}`, { status: 200 }));
    }));
    await userEvent.setup().click(document.querySelector<HTMLButtonElement>('.s-share button')!);
    // 23 MB of plan, written out and zipped while the page still plays it out: 0.9 s alone, 3 s and more on a busy machine.
    await waitFor(() => expect(sent).not.toBe(''), { timeout: 60_000 });
    const now = fromServer(sent) as SharedPlan;
    const shown = document.querySelector('.s-compare')?.textContent;
    expect(shown).toContain('Fracture first');
    const without = (i: ExistingItem): ExistingItem => (i.prefixes.some((m) => m.fractured) ? { ...i, suffixes: [] } : i);
    const stages = now.stages.map((st) => ({ ...st, req: st.req.kind === 'item' ? { ...st.req, item: without(st.req.item) }
      : 'item' in st.req.from ? { ...st.req, from: { item: without(st.req.from.item) } } : st.req }));
    expect(stages.filter((st, i) => stageKey(st.req) !== stageKey(now.stages[i]!.req)).length).toBeGreaterThan(0);
    cleanup();
    solved.length = 0;
    await openPage(`/?${SHARE_PARAM}=${code}&p=${ID}`, { routes: [[/\/api\/share\//, () => new Response(toServerWhole({ ...now, stages }), { status: 200 })]] });
    await waitFor(() => expect(document.querySelector('.s-compare')).not.toBeNull(), { timeout: 60_000 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Find the cheapest way' })).toBeEnabled(), { timeout: 60_000, interval: 100 });
    expect(document.querySelector('.s-compare')?.textContent).toBe(shown);
    const kept = new Set(stages.map((st) => stageKey(st.req)));
    expect(solved.map(stageKey).filter((k) => !kept.has(k))).toEqual([]);
  }, 300_000);
});
