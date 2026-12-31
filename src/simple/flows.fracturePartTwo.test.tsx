// Fracture first with another mod wanted on the locked mod's own side: part 1 makes the other side, part 2 the rest of the
// locked one. Part 1's cards called every mod landing beside the lock junk, also the one part 2 is for, and never asked
// whether it was one of yours (a scan of every card, 2026-12-29).
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { shippedEngine, openSimple, answered, settled } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
const locked = (req: SolveRequest): boolean => {
  const item = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  return item ? [...item.prefixes, ...item.suffixes].some((m) => m.fractured) : req.kind === 'lab' && req.effort?.fractureOrb === false && req.targets[0]?.modId === 'Belts/IncreasedLife';
};
let last: SolveResult | undefined;
/** Every plan but the ones with Life locked is answered as impossible, so that this one is drawn (and nothing big is solved). */
const answer = (req: SolveRequest): SolveResult => {
  if (last && !locked(req)) return { ...last, markov: { ...last.markov, nodes: [], edges: [], feasible: false, expectedCost: Infinity } };
  return (last = runSolve(engine, req));
};
const fakeSolve = (req: SolveRequest) => ({
  promise: new Promise<SolveResult>((ok, no) => { setTimeout(() => { try { ok(answer(req)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); } }, 0); }),
  cancel: () => undefined,
});
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest) => fakeSolve(req),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

it('part 1 marks a mod landing beside the locked one as for part 2, and goes on with it when it is yours', async () => {
  const targets = ['IncreasedLife', 'IncreasedMana', 'FireResistance'].map((m) => ({ modId: `Belts/${m}`, tierDisplay: 5 }));
  const craft = encodeCraft({ startMode: 'white', baseId: 'Belts', baseName: 'Heavy Belt', level: 82, startText: '', targets, runes: [], baseDiv: '0.02', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false });
  // A craft link starts by itself.
  await openSimple({ url: `/simple.html?${SHARE_PARAM}=${craft}`, oneStep: true });
  await answered();
  await settled();
  await waitFor(() => expect(document.querySelectorAll('.s-result ol.lv')).toHaveLength(3), { timeout: 60_000 });
  const parts = [...document.querySelectorAll('.s-result')].filter((s) => s.querySelector('ol.lv'));
  expect(parts.map((p) => /^Part \d/.exec(p.querySelector('h2')!.textContent)?.[0])).toEqual(['Part 0', 'Part 1', 'Part 2']);
  const card = () => parts[1]!.querySelector('.lv-one')!;
  const beside = () => [...card().querySelectorAll('li.fl-out')].find((o) => /Prefix, for part 2/.test(o.textContent ?? ''));
  expect(beside()).toBeDefined();
  expect(card()).not.toHaveTextContent('Junk prefix');
  // Its own card, where Fire can land beside it: the mod part 2 is for is named there, never the locked one.
  fireEvent.click(beside()!.querySelector('.fl-next button')!);
  const yours = card().querySelector('.fl-yours');
  expect(yours).toHaveTextContent('to maximum Mana');
  expect(yours).not.toHaveTextContent('to maximum Life');
}, 300_000);
