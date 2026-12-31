// A rune socketed last: three parts, each beginning where the one before leaves the item. The middle one was priced and
// drawn as if part 1 left a clean item, and its card said nothing of what part 1 leaves (2026-12-30).
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { shippedEngine, openSimple, answered, settled } from '../test/simplePage.tsx';
import { endingsOf, landedEndings } from './carry.ts';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
const itemOf = (req: SolveRequest) => (req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined);
/** The plan that makes the prefix first and sockets the rune last: every other one is answered as impossible, unsolved. */
const mine = (req: SolveRequest): boolean => {
  const item = itemOf(req);
  if (item && item.prefixes.length === 0) return false;
  return req.runes?.length ? item?.suffixes.length === 3 : req.targets.some((t) => /FireDamage/.test(t.modId));
};
let last: SolveResult | undefined;
const got: SolveResult[] = [];
const answer = (req: SolveRequest): SolveResult => {
  if (last && !mine(req)) return { ...last, markov: { ...last.markov, nodes: [], edges: [], feasible: false, expectedCost: Infinity } };
  last = runSolve(engine, req);
  got.push(last);
  return last;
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

it('the middle part is carried from part 1, and says so; the last names part 2', async () => {
  const targets = [['LocalFireDamage', 6], ['LocalIncreasedAttackSpeed', 8], ['LifeGainedFromEnemyDeath', 8], ['Dexterity', 8], ['Intelligence', 8]]
    .map(([m, tierDisplay]) => ({ modId: `Quarterstaves/${m}`, tierDisplay: tierDisplay as number }));
  const craft = encodeCraft({ startMode: 'white', baseId: 'Quarterstaves', baseName: '', level: 82, startText: '', targets, runes: ['serles-triumph'], baseDiv: '0.02', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false });
  await openSimple({ url: `/simple.html?${SHARE_PARAM}=${craft}`, oneStep: true });
  await answered();
  await settled();
  await waitFor(() => expect(document.querySelectorAll('.s-result ol.lv')).toHaveLength(3), { timeout: 60_000 });
  const parts = [...document.querySelectorAll('.s-result')].filter((s) => s.querySelector('ol.lv'));
  const words = parts.map((p) => p.textContent ?? '');
  // Until then: "Starting from a Rare with just your prefixes on it", its first card without the mod part 1 mostly leaves.
  expect(words[1]).toMatch(/\d+% of the time part 1 also leaves a mod you don’t want on this side/);
  // How often it is a suffix, this part's side: the page counted part 1's junk prefixes (2026-12-30).
  const left = landedEndings(endingsOf(got[0]!.markov.routes!), got[1]!.markov.routes!).reduce((a, e) => a + (e.js > 0 ? e.prob : 0), 0);
  expect(words[1]).toContain(`${Math.round(left * 100)}% of the time part 1`);
  expect(words[1]).toContain('Still without Serle’s Triumph.');
  expect(parts[1]!.querySelector('.lv-one')).toHaveTextContent('Junk suffix');
  // The last part follows part 2; its words named part 1.
  expect(words[2]).toMatch(/\d+% of the time part 2 also leaves a prefix you don’t want/);
  expect(words[2]).not.toMatch(/[Pp]art 1/);
  // The rune's card is the first card's item, its junk too, named by its part: "3.0 · Your item from step 2", drawn clean.
  const socket = parts[2]!.querySelector('.sk-first')!;
  expect(socket).toHaveTextContent('Your item from part 2');
  const junkOf = (el: Element) => [...el.querySelectorAll('.fl-from .mc-junk')].map((l) => l.textContent);
  expect(junkOf(parts[2]!.querySelector('.lv-one:not(.sk-first)')!).length).toBeGreaterThan(0);
  expect(junkOf(socket)).toEqual(junkOf(parts[2]!.querySelector('.lv-one:not(.sk-first)')!));
  // Part 1 may leave any suffix, but the one kept for part 3 is junk to part 2: it was offered as one to go on with, and
  // opened a card of part 2 that holds another mod.
  const last = /then aim for (.*)$/.exec(parts[2]!.querySelector('h2')!.textContent)![1]!;
  fireEvent.click(within(parts[0] as HTMLElement).getByRole('button', { name: 'Show the whole plan' }));
  const offered = [...parts[0]!.querySelectorAll('.fl-yours button')].map((b) => b.textContent);
  expect(offered.length).toBeGreaterThan(0);
  expect(offered).not.toContain(last);
}, 300_000);
