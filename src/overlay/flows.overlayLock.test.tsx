// The in-game overlay on a fracture-first plan (the scan of 2026-12-29). Rolling its one mod ended Part 0 for the strip: it said
// "Done", Part 0 drew no card at all, and part 1's card opened on an item nobody had fractured yet. Every solve is real; the
// plans with no fracture are priced up so that fracture first is shown (as in simple/flows.stepZeroWays.test.tsx).
import { it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, cleanup, act } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from '../simple/share.ts';
import { shippedEngine, pageErrors } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
const mods = (req: SolveRequest) => (req.kind === 'item' ? [...req.item.prefixes, ...req.item.suffixes] : 'item' in req.from ? [...req.from.item.prefixes, ...req.from.item.suffixes] : []);
const isLocked = (req: SolveRequest): boolean => (req.kind === 'lab' && !('item' in req.from) && req.effort?.fractureOrb === false) || mods(req).some((m) => m.fractured);
const answer = (req: SolveRequest, onProgress?: (p: SolveProgress) => void): SolveResult => {
  const r = runSolve(engine, req, onProgress);
  if (isLocked(req)) return r;
  const routes = r.markov.routes ? { ...r.markov.routes, value: r.markov.routes.value.map((v) => v * 1000) } : undefined;
  return { ...r, markov: { ...r.markov, expectedCost: r.markov.expectedCost * 1000, ...(routes ? { routes } : {}) } };
};
const fakeSolve = (req: SolveRequest, onProgress?: (p: SolveProgress) => void) => ({
  promise: new Promise<SolveResult>((ok, no) => { setTimeout(() => { try { ok(answer(req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); } }, 0); }),
  cancel: () => undefined,
});
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const craft: SharedCraft = {
  startMode: 'white', baseId: 'Rings', baseName: 'Ruby Ring', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false,
  targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }, { modId: 'Rings/FireResistance', tierDisplay: 4 }],
};
const ring = (...m: string[]): string => ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 82', '--------', ...m].join('\n');
const fractured = (m: string): string => m.replace('{ ', '{ Fractured ');
const FIRE = '{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+35% to Fire Resistance';
const MANA = '{ Prefix Modifier "Chalybeous" (Tier: 4) }\n+120 to maximum Mana';
const ACCURACY = '{ Prefix Modifier "Marksman\'s" (Tier: 5) }\n+200 to Accuracy Rating';
const DEXTERITY = '{ Suffix Modifier "of the Leopard" (Tier: 3) }\n+25 to Dexterity';

const strip = () => document.querySelector('.ov-strip')?.textContent ?? '';
const ladder = (i: number) => document.querySelectorAll('ol.lv')[i]!.querySelector('.lv-one');
const title = () => ladder(0)?.querySelector('.lv-title')?.textContent;
const copy = (text: string): void => { act(() => { window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text })); }); };
/** The mods on the item the card in front of the player is about. */
const holds = () => ladder(0)!.querySelectorAll('.fl-from ul.mc-mods > li.mc-want, .fl-from ul.mc-mods > li.mc-junk').length;

it('the overlay takes a rolled item through the lock-in, and only then on to part 1', async () => {
  const errors = pageErrors();
  localStorage.clear(); localStorage.setItem('simple-plan-view2', 'cards');
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', `/simple.html?${SHARE_PARAM}=${encodeCraft(craft)}&overlay=1`);
  vi.resetModules();
  const [{ SimpleApp }, { I18nProvider }] = await Promise.all([import('../simple/SimpleApp.tsx'), import('../simple/I18n.tsx')]);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBeGreaterThan(1), { timeout: 280_000, interval: 200 });
  const part1 = () => ladder(1)?.querySelector('.ov-num')?.textContent;
  const opened = part1();

  // Rolled: the lock-in's first card, holding this very item, and part 1 stays where it was.
  await waitFor(() => { copy(ring(MANA, FIRE)); expect(title()).toBe('Top it up to four mods'); }, { timeout: 30_000, interval: 500 });
  expect(strip()).toMatch(/^Your item is on this card\./);
  expect(holds()).toBe(2);
  expect(part1()).toBe(opened);
  // Four mods: the Fracturing Orb.
  copy(ring(MANA, ACCURACY, FIRE, DEXTERITY));
  expect(title()).toMatch(/^Lock in .*Fire Resistance/);
  expect(part1()).toBe(opened);
  // The mod locked: annul the others, one at a time.
  copy(ring(MANA, ACCURACY, fractured(FIRE), DEXTERITY));
  expect(title()).toBe('Annul the other mods');
  expect(ladder(0)).toHaveTextContent('3 Orbs of Annulment');
  copy(ring(MANA, fractured(FIRE), DEXTERITY));
  expect(title()).toBe('Annul the other mods');
  expect(ladder(0)).toHaveTextContent('2 Orbs of Annulment');
  // Only the locked mod left: part 1 starts.
  copy(ring(fractured(FIRE)));
  expect(strip()).toMatch(/^Your item is on this card\./);
  expect(ladder(1)!.querySelector('.ov-num')).toBeInTheDocument();
  // Part 1 goes on a card, so it is off its first one when the next lock goes wrong.
  copy(ring(MANA, fractured(FIRE)));
  expect(part1()).not.toBe(opened);
  // Another mod locked: a new white base, and Part 0's first card.
  copy(ring(MANA, ACCURACY, FIRE, DEXTERITY));
  copy(ring(fractured(MANA), ACCURACY, FIRE, DEXTERITY));
  expect(strip()).toMatch(/^Another mod got locked\. The plan starts over from here\. Set this item aside and take a new white Ruby Ring\./);
  expect(ladder(0)!.querySelector('.ov-num')).toHaveTextContent(/\.1$/);
  // …and part 1 is back on its first card too. It stayed on the item set aside until the next copy (2026-12-30).
  expect(part1()).toBe(opened);
  expect(errors).toEqual([]);
}, 300_000);
