// A bought base fractured first (boughtPlans.ts) whose first side holds a group ("any 1 of these"): its step 2 starts from
// the item step 1 made, the group's mod included, as a split's step 2 does. Until 2026-12-24 step 2 was asked from an
// item without it, so its card began on an item missing a mod just made and its cost paid to make it again.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as EngineModule from '../lib/engine.ts';
import type * as ClientModule from '../lib/engineClient.ts';
import type * as CacheModule from './serverCache.ts';
import type { ExistingItem } from '../lib/engineTypes.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { openPage, withPrices } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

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
// Nothing kept from one solve to the next: each is asked, and seen here.
vi.mock('./serverCache.ts', async (orig) => ({ ...(await orig<typeof CacheModule>()), remember: () => Promise.resolve() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const modsOf = (i: ExistingItem) => [...i.prefixes, ...i.suffixes];
/** The last part's item, for every wanted mod: the one before made it, so it holds more than the lock. */
const lastParts = (): ExistingItem[] => solved.flatMap((r) => {
  const item = r.kind === 'item' ? r.item : 'from' in r && typeof r.from === 'object' && 'item' in r.from ? r.from.item : undefined;
  return item && r.targets.length === 5 && modsOf(item).some((m) => m.fractured) ? [item] : [];
});

describe('a bought base fractured first, with a group on the side crafted first', () => {
  it('starts the last part from the item the one before made, the group\'s mod included', async () => {
    // Two lone prefixes, one of them bought and locked, and one of three resistances: the resistance is made first.
    const code = encodeCraft({
      startMode: 'white', baseId: 'Rings', level: 82, startText: '', runes: [],
      baseDiv: '0.001', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false,
      targets: [
        { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
        { modId: 'Rings/IncreasedMana', tierDisplay: 2 },
        { modId: 'Rings/FireResistance', tierDisplay: 5, slot: 1, need: 1 },
        { modId: 'Rings/ColdResistance', tierDisplay: 5, slot: 1, need: 1 },
        { modId: 'Rings/LightningResistance', tierDisplay: 5, slot: 1, need: 1 },
      ],
    });
    await openPage(`/?${SHARE_PARAM}=${code}`);
    const user = userEvent.setup();
    const card = within(await screen.findByRole('region', { name: 'Which base should you start with?' }, { timeout: 240_000 }));
    await user.type(card.getAllByLabelText(/^Price with .*maximum Life/)[0]!, '0.001');
    // Typed while the white base's other order is still being solved: the box keeps the focus when it ends (until 2027-01-01 it did not).
    expect([...document.querySelectorAll<HTMLInputElement>('.sb input')][0]!.value).toBe('0.001');
    solved.length = 0;
    await user.click(await card.findByRole('button', { name: 'Show my plan' }, { timeout: 240_000 }));
    await waitFor(() => expect(document.querySelector('.sb-answer')?.textContent).toMatch(/^Your plan:/), { timeout: 240_000 });
    await waitFor(() => expect(lastParts().length).toBeGreaterThan(0), { timeout: 240_000 });
    for (const i of lastParts()) {
      expect(i.prefixes.map((m) => m.fractured)).toEqual([true]);
      expect(i.suffixes).toEqual([{ modId: 'Rings/FireResistance', tierDisplay: 5 }]);
    }
  }, 600_000);
});
