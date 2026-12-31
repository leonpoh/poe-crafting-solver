import '@testing-library/jest-dom';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/** Which test is running: a solve asked for by an earlier one is dropped (`InProcessWorker`). */
let testNow = 0;

// Cleanup after each test
afterEach(async () => {
  testNow++;
  cleanup();
  // The workspace and currency prefs are MODULE-level stores shared by every component, so without
  // this a test that builds an item leaks it into the next one — order-dependent failures that look
  // like flakiness. Imported lazily so this file stays free of app imports at module scope.
  const [{ setWorkspace, defaultWorkspace }, { setExclusions }] = await Promise.all([
    import('../lib/workspace'),
    import('../lib/currencyPrefs'),
  ]);
  setWorkspace(defaultWorkspace());
  setExclusions({});
  localStorage.clear();
});

/**
 * jsdom has no `Worker`, and the app now runs every solve in one (the from-item planner blocks for
 * seconds, which used to freeze the tab). Without a stand-in, merely MOUNTING EngineLab or ItemActions
 * throws, because both prewarm the worker on load.
 *
 * So: a Worker that isn't one. It speaks the same message protocol as `engine.worker.ts` but runs the
 * solve in-process. That keeps the component tests exercising the real path — `runSolve`, the request
 * shapes, the progress messages, the id-keyed replies — rather than mocking the whole thing away, and
 * it lets `vi.mock('../../lib/engine')` in those tests still reach the planners, since this resolves
 * the same module specifier they do.
 *
 * The imports are dynamic and deliberately deferred to postMessage time: at module scope they would
 * load before a test file's `vi.mock` factories are registered, and the tests' engine stubs would be
 * bypassed.
 *
 * It shares the test's own thread, so a solve nobody waits for any more must not start: one whose worker was
 * terminated (the real thread is gone), or one an earlier test left behind when its page was taken down. Until
 * 2026-12-28 those still ran, and blocked whichever test came next: "Try an example" on the Movement Speed boots
 * left up to ~20 s of solves to the tests after it, which then failed at their 30 s limit on a slow machine.
 */
class InProcessWorker implements Partial<Worker> {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  private alive = true;

  async postMessage(msg: { id: number; req: unknown; play?: unknown }): Promise<void> {
    const askedIn = testNow;
    const emit = (data: unknown): void => {
      // A terminated worker is silent — that is what makes cancellation work in the real client.
      if (this.alive) this.onmessage?.({ data } as MessageEvent);
    };
    try {
      // A deliberate tick of real delay. A Worker is never synchronous, and a test that asserts on a
      // solve without awaiting it should therefore fail — not pass by luck because the hops happened
      // to fit in one tick. Exactly that hid three missing `waitFor`s until a slower CI runner failed
      // on them, so this makes the asynchrony non-negotiable and local runs representative.
      await new Promise((r) => setTimeout(r, 5));
      const [{ runSolve }, { loadEngine }, { bigSolve }, { releaseAfterSolve }] = await Promise.all([
        import('../lib/solve'),
        import('../lib/engine'),
        import('../../packages/optimizer/src/markovFromItem.ts'),
        import('../lib/workerMemory.ts'),
      ]);
      const eng = await loadEngine();
      const playFinishes = msg.play ? (await import('../lib/finishes')).playFinishes : undefined;
      if (!this.alive || askedIn !== testNow) return;
      if (playFinishes) {
        emit({ id: msg.id, type: 'played', played: playFinishes(eng, msg.play as never) });
        return;
      }
      // As engine.worker.ts: the solve says when it grows big (markovFromItem.ts `bigSolve`).
      bigSolve.listener = () => { emit({ id: msg.id, type: 'big' }); };
      let result: unknown;
      try {
        result = runSolve(eng, msg.req as never, (progress) => emit({ id: msg.id, type: 'progress', progress }));
      } finally {
        bigSolve.listener = undefined;
      }
      emit({ id: msg.id, type: 'done', result, ...(releaseAfterSolve() ? { release: true } : {}) });
    } catch (err) {
      emit({ id: msg.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }

  terminate(): void { this.alive = false; }
  addEventListener(): void {}
  removeEventListener(): void {}
}

(global as any).Worker = InProcessWorker;

/**
 * jsdom finds a form control's <label>s by walking the whole page and asking every node on the way for the control it
 * labels, which walks the page again for a label with `for`. Testing Library asks for them on EVERY button of the page
 * each time a test finds one by its name (`getByRole('button', { name })`), so on the planner's page one such look-up
 * cost about 2 s, and the page-flow tests spent most of their time there (measured 2026-12-18). This is the same
 * answer the HTML spec gives (a label's control: the element its `for` names, if that one is labelable, else its own
 * first labelable descendant), read from the page's label list, which jsdom keeps until the page changes.
 */
const LABELABLE = 'button, input:not([type="hidden" i]), meter, output, progress, select, textarea';
for (const C of [HTMLButtonElement, HTMLInputElement, HTMLMeterElement, HTMLOutputElement, HTMLProgressElement, HTMLSelectElement, HTMLTextAreaElement]) {
  const own = Object.getOwnPropertyDescriptor(C.prototype, 'labels');
  if (!own?.get) continue;
  const original = (el: HTMLElement): unknown => own.get!.call(el);
  Object.defineProperty(C.prototype, 'labels', {
    configurable: true,
    get(this: HTMLElement): unknown {
      // A hidden input is labelable by no label: jsdom's own answer.
      if (this instanceof HTMLInputElement && this.type.toLowerCase() === 'hidden') return original(this);
      const root = this.getRootNode();
      const scope = root as ParentNode & Partial<Pick<Document, 'getElementsByTagName' | 'getElementById'>>;
      const labels: Element[] = [
        ...(root instanceof HTMLLabelElement ? [root] : []),
        ...(scope.getElementsByTagName ? scope.getElementsByTagName('label') : scope.querySelectorAll('label')),
      ];
      const byId = (id: string): Element | null => scope.getElementById
        ? scope.getElementById(id)
        : [...scope.querySelectorAll('[id]')].find((e) => e.id === id) ?? null;
      return labels.filter((label) => {
        const f = label.getAttribute('for');
        if (f === null) return label.contains(this) && label.querySelector(LABELABLE) === this;
        return f !== '' && byId(f) === this;
      });
    },
  });
}
