// A pasted item with a locked mod nobody asked for, which part 1 sets aside for a new white base: part 2 goes on from what that
// base became. Until 2026-12-30 it was asked, drawn and priced from an item that still held the pasted ring's fractured
// Strength. A player meets that plan by pressing Stop before the craft solved all at once is back, and its price beside the others.
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, results } from '../test/simplePage.tsx';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
/** What was asked, in order; the craft solved all at once is never answered: it takes the longest, and the player stops it. */
const asked: SolveRequest[] = [];
/** The solves still out, of this test alone: one stopped with the test before never comes back. */
let out = new Set<SolveRequest>();
vi.mock('../lib/engineClient.ts', async (orig) => {
  const real = await orig<typeof import('../lib/engineClient.ts')>();
  const slow = (run: typeof real.solve): typeof real.solve => (req, ...rest) => {
    asked.push(req);
    const sides = new Set('targets' in req ? req.targets.map((t) => engine.data.mods.get(t.modId)?.type) : []);
    if (req.kind !== 'lab' || sides.size < 2) {
      const h = run(req, ...rest);
      const mine = out.add(req);
      return { ...h, promise: h.promise.finally(() => { mine.delete(req); }) };
    }
    let no: (e: Error) => void = () => undefined;
    return { promise: new Promise<SolveResult>((_, fail) => { no = fail; }), cancel: () => no(new real.SolveCancelled()) };
  };
  return { ...real, solve: slow(real.solve), createSolver: () => { const s = real.createSolver(); return { ...s, solve: slow(s.solve) }; } };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 82', '--------',
  '+60 to maximum Mana', '+90 to Accuracy Rating', '+22 to Strength (fractured)'].join('\n');

it('goes on to part 2 from the new base, without the mod fractured on the item set aside', async () => {
  const craft = { v: 1, m: 'p', b: 'Rings', lv: 82, st: RING, t: [['Rings/IncreasedLife', 3], ['Rings/FireResistance', 3]], sp: 1, o: 's', fr: 0, wh: 0, bd: '0.02' };
  const user = await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
  // Only the craft all at once is still out: both parts are in, and stay so.
  const twos = () => asked.flatMap((r) => (r.kind === 'item' ? [r.item] : []));
  let quiet = 0;
  await waitFor(() => { quiet = out.size === 0 && twos().length > 0 ? quiet + 1 : 0; expect(quiet).toBeGreaterThan(4); }, { timeout: 280_000, interval: 300 });
  await user.click((await screen.findAllByRole('button', { name: /^Stop/ }))[0]!);
  await waitFor(() => expect(document.querySelectorAll('ol.lv .lv-one')).toHaveLength(2), { timeout: 60_000 });
  expect(results().querySelector('.s-total')).toHaveTextContent(/set aside/);
  const [one, two] = [...document.querySelectorAll('ol.lv .lv-one')];
  expect(one!.querySelector('.fl-from')).toHaveTextContent(/White/);
  expect(two!.querySelector('.fl-from')).toHaveTextContent(/Rare/);
  expect(two).not.toHaveTextContent(/Strength/);
  expect(two!.querySelector('.mc-fractured')).toBeNull();
  expect(twos().at(-1)!.suffixes.some((m) => m.fractured)).toBe(false);
}, 400_000);

// Part 1 saves the bone for part 2, and with no Desecration to use it found "no route" from a ring already holding a desecrated
// mod: "No plan was found" over the cards of a part 2 whose part 1 had none (2026-12-30).
it('plans both parts of a pasted item with a desecrated mod, and says that mod may still be on it', async () => {
  asked.length = 0;
  out = new Set();
  const st = RING.replace('+90 to Accuracy Rating', '+90 to Accuracy Rating (desecrated)').replace(' (fractured)', '');
  const craft = { v: 1, m: 'p', b: 'Rings', lv: 82, st, t: [['Rings/IncreasedLife', 3], ['Rings/FireResistance', 3]], sp: 1, o: 's', fr: 0, wh: 0, bd: '5' };
  const user = await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
  // (Its part 2 may come from the page's memory: the test before asked the same one.)
  let quiet = 0;
  await waitFor(() => { quiet = out.size === 0 && asked.length > 0 ? quiet + 1 : 0; expect(quiet).toBeGreaterThan(4); }, { timeout: 280_000, interval: 300 });
  await user.click((await screen.findAllByRole('button', { name: /^Stop/ }))[0]!);
  await waitFor(() => expect(document.querySelectorAll('ol.lv .lv-one')).toHaveLength(2), { timeout: 60_000 });
  expect(results()).not.toHaveTextContent(/No plan was found|no route reaches/);
  expect(document.querySelector('ol.lv .lv-one .fl-from .mc-desecrated')).not.toBeNull();
  expect(results()).toHaveTextContent(/After part 1 the item (always )?has a desecrated mod/);
  expect(results()).not.toHaveTextContent(/uses the Desecration|used the Desecration/);
}, 400_000);
