/// <reference lib="webworker" />
// The worker side of the solve. Deliberately the thinnest thing that will work: load the engine once,
// then for each request run `runSolve` and post what comes back. All the logic worth testing lives in
// solve.ts, because jsdom provides no Worker and so nothing in THIS file can be unit-tested.
//
// Note it loads its own copy of the patch snapshot rather than receiving one. The main thread still
// needs the data for the mod lists it filters synchronously while you type, so a copy has to exist
// there regardless; sending it across would just add a structured-clone of several MB to startup.
// A second parse costs ~10ms (8ms JSON.parse + 2ms indexPatch, measured), which is also what makes
// cancel-by-terminate cheap enough to be the whole cancellation story — see engineClient.ts.

import { loadEngine } from './engine.ts';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from './solve.ts';
import { checkAnswer, recostAnswer, type CheckedAnswer } from './checkAnswer.ts';
import { playFinishes, type Landed, type PlayStep } from './finishes.ts';
import { pieceLanes, startPieceLanes } from './splitLanes.ts';
import { DEFAULT_KERNEL, chooseKernel, kernel, type KernelName } from '../../packages/optimizer/src/linearKernel.ts';
import { rustHelpers, startRustHelpers } from './rustThreadsWeb.ts';
import { bigSolve } from '../../packages/optimizer/src/markovFromItem.ts';
import { releaseAfterSolve } from './workerMemory.ts';
import { leanResult } from './leanPlan.ts';

export type WorkerRequest = (
  | { readonly id: number; readonly req: SolveRequest }
  // Check an answer this page did not solve (checkAnswer.ts), and answer 'checked'.
  | { readonly id: number; readonly check: { readonly req: SolveRequest; readonly answer: SolveResult; readonly recost?: boolean } }
  // Play a finished step out and say what it lands as (finishes.ts), and answer 'played'.
  | { readonly id: number; readonly play: PlayStep }
  // The linear solves to run (src/lib/solverKernel.ts); absent: the default. The split's lanes are handed the same.
) & { readonly kernel?: KernelName };

export type WorkerResponse =
  | { readonly id: number; readonly type: 'progress'; readonly progress: SolveProgress }
  // An answer to show while the solve still runs (`runSolve`'s `onPreview`); 'done' replaces it.
  | { readonly id: number; readonly type: 'preview'; readonly result: SolveResult }
  // The solve grew big (markovFromItem.ts `BIG_SOLVE_BYTES`): the page runs it alone from here (parallel.ts).
  | { readonly id: number; readonly type: 'big' }
  /** `release`: this worker's memory grew past `workerRelease.bytes` (workerMemory.ts); the page ends it now. */
  | { readonly id: number; readonly type: 'done'; readonly result: SolveResult; readonly release?: true }
  | { readonly id: number; readonly type: 'checked'; readonly checked: CheckedAnswer }
  | { readonly id: number; readonly type: 'played'; readonly played: readonly (readonly Landed[])[] | null }
  // `stack` is carried because the main thread is the only side with Sentry on it: a worker error
  // with no stack arrives in the issue tracker as a bare sentence and is nearly useless. See
  // engineClient.ts, which rebuilds an Error from these two fields before reporting it.
  | { readonly id: number; readonly type: 'error'; readonly message: string; readonly stack?: string };

const post = (msg: WorkerResponse, transfer: Transferable[] = []): void => { (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer); };
/** An answer posted with its big graph packed (leanPlan.ts): bytes outside the tab's shared JavaScript memory. */
const postResult = (id: number, type: 'preview' | 'done', r: SolveResult, release?: true): void => {
  const { result, transfer } = leanResult(r);
  post(type === 'done' ? { id, type, result, ...(release ? { release } : {}) } : { id, type, result }, transfer);
};

/*
 * Start loading the data the moment the worker exists, not on its first message.
 *
 * `prewarm()` spawns this worker at page load "so the first Compute doesn't also pay for startup" — but
 * the part of startup that matters is the fetch, and it did not begin until the first request. That gap
 * is not only slow, it is where a real failure lived: the data URLs are content-hashed, the price sheet
 * is replaced every morning, and a tab opened at night and first computed after the refresh asked the
 * NEW deployment for the OLD file — `Unexpected token 'T', "The page c"... is not valid JSON`, seen in
 * the wild at 07:26 on a tab opened at 00:10, an hour after the 06:22 refresh. Fetching now does it
 * while the page and its files are the same build, and it is almost always an HTTP-cache hit, because
 * the main thread has just fetched the same three URLs.
 *
 * The rejection is swallowed HERE only so it is not reported as unhandled before anyone asks. It is not
 * lost: `loadEngine` forgets a failed load, so the first request retries it and surfaces whatever
 * happens then.
 */
void loadEngine().catch(() => undefined);

self.onmessage = async (e: MessageEvent<WorkerRequest>): Promise<void> => {
  const { id } = e.data;
  if ('play' in e.data) {
    let played: Landed[][] | null = null;
    try { played = playFinishes(await loadEngine(), e.data.play); } catch { /* the page shows the card without it */ }
    post({ id, type: 'played', played });
    return;
  }
  chooseKernel(e.data.kernel ?? DEFAULT_KERNEL);
  // The Rust passes on several threads (rustThreadsWeb.ts): helpers started once, before this worker's first Rust
  // call, since the module cannot switch after it. Where they cannot start, every pass runs here, the same answer.
  if (kernel().name === 'rust') {
    const scope = self as unknown as DedicatedWorkerGlobalScope;
    await startRustHelpers(rustHelpers(scope.navigator, scope.crossOriginIsolated));
  }
  if ('check' in e.data) {
    const { req, answer, recost } = e.data.check;
    // `checkAnswer` never throws, so what lands here is the engine failing to load (a tab left open across the
    // daily redeploy asks for data files that are gone) or the check running out of memory: it checked nothing,
    // and says so (`inconclusive`), so the page solves the step without dropping the plan for everyone.
    try {
      post({ id, type: 'checked', checked: (recost === true ? recostAnswer : checkAnswer)(await loadEngine(), req, answer) });
    } catch (err) {
      post({ id, type: 'checked', checked: { ok: false, reason: err instanceof Error ? err.message : String(err), ms: 0, inconclusive: true } });
    }
    return;
  }
  const { req } = e.data;
  try {
    const eng = await loadEngine();
    // Progress is posted synchronously from inside the solve. The main thread is NOT free to drain it:
    // every message wakes a React re-render of the progress bar, so the cost is per-message and lands
    // on the thread the worker exists to protect. Value iteration once reported per sweep — ~100,001
    // messages for a solve that renders at most 1001 distinct values — and a 24-second solve took ten
    // minutes in the browser while measuring 24 seconds in node. Solvers must throttle to changes the
    // UI can actually show; this adapter deliberately adds no buffering of its own, so that stays a
    // property of the solver rather than something a thin adapter silently papers over.
    //
    // A solve that weighs the Fracturing Orb may split at the fracture; its pieces can then run side by side
    // in lanes nested in this worker (splitLanes.ts), started here, before the solve blocks this thread. None
    // start unless the page is cross-origin isolated and the device has the cores and memory for two. A
    // cancel terminates this worker, and its nested lanes with it.
    const scope = self as unknown as DedicatedWorkerGlobalScope;
    const lanes = req.effort?.fractureOrb ? await startPieceLanes(pieceLanes(scope.navigator, scope.crossOriginIsolated)) : undefined;
    let result: SolveResult;
    try {
      bigSolve.listener = () => { post({ id, type: 'big' }); };
      result = runSolve(eng, req, (progress) => post({ id, type: 'progress', progress }), (preview) => postResult(id, 'preview', preview), lanes?.factory);
    } finally {
      bigSolve.listener = undefined;
      lanes?.terminate();
    }
    postResult(id, 'done', result, releaseAfterSolve() ? true : undefined);
  } catch (err) {
    // Carry the failure across rather than letting the worker die with an unhandled rejection — the UI
    // shows the message verbatim.
    //
    // This USED to be where the planner's own "that target is illegal" refusals surfaced. It mostly
    // is not any more: `runSolve` wraps both planners (`frontierOrReason`, `markovOrReason`) and turns
    // their refusals into a `reason` on a result that returns normally. So what reaches here should be
    // genuinely unexpected, which is why engineClient reports it to Sentry. If the issue tracker fills
    // with validation sentences, that is the signal that some path is not wrapped — not a reason to
    // stop reporting.
    post({
      id, type: 'error',
      message: err instanceof Error ? err.message : String(err),
      ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
    });
  }
};
