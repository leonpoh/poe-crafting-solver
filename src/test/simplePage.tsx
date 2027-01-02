// The simple page (simple.html) drawn in jsdom, for the page-flow tests that used to run only in a real browser
// (e2e/scenarios.spec.ts). Each test file still mocks `../lib/engine.ts` itself (a `vi.mock` is hoisted per file):
//
//   vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
//
// with `const engine = shippedEngine()` (or a sheet changed by `withPrices`). The solves then run through the app's
// real client: src/test/setup.ts's in-process Worker answers `engineClient.ts` with `runSolve`, as engine.worker.ts does.
//
// What stays in the browser (e2e/): layout and sizes, sideways scrolling, CSS animations, the CSP, the real Worker and
// WebAssembly, cross-origin isolation, the solve server and the price check extension.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, vi } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from '../simple/I18n.tsx';
import { SimpleApp } from '../simple/SimpleApp.tsx';
import type { Engine } from '../lib/engine.ts';

export const PATCH = 'data/patches/0.5.0';

/** The shipped data and price sheet, as the page loads them. */
export function shippedEngine(): Engine {
  return { data: loadShippedPatch(PATCH), prices: loadPrices(PATCH) };
}

/** The shipped engine with some currencies' prices changed (as a test route rewrote the sheet in the browser). */
export function withPrices(prices: Record<string, number>): Engine {
  const e = shippedEngine();
  return { ...e, prices: { ...e.prices, currency: { ...e.prices.currency, ...prices } } };
}

/** A cost in any unit the app picks (`pickUnit`): a dear craft reads in chaos. */
export const COST = /\d[\d,.]*\s*(ex|chaos|div)\b/;

export type User = ReturnType<typeof userEvent.setup>;

export interface OpenOptions {
  /** The address after the host, e.g. `/simple.html?c=…` or `/#library`. */
  url?: string;
  /** Show plans one step at a time (the view the step card tests read). Default: the page's own default. */
  oneStep?: boolean;
  /** Keep the first-run notes (walkthrough, the ask before a run) as a first visit has them. */
  firstVisit?: boolean;
  /** Keep this browser's storage as it is (a reload), instead of a fresh visit's. */
  keepStorage?: boolean;
  /** Answers for `fetch`, by URL pattern; every other request fails as offline. */
  routes?: [RegExp, () => Response | Promise<Response>][];
}

/** Every page error React reports while the test runs (the browser tests' `pageErrors`). */
export function pageErrors(): string[] {
  const errors: string[] = [];
  const real = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    const text = args.map(String).join(' ');
    if (/Uncaught|TypeError|RangeError|The above error occurred/.test(text)) errors.push(text);
    real(...args);
  });
  return errors;
}

/** Draws the simple page as simple.html does, and waits until its mod search takes input. */
export async function openSimple(opts: OpenOptions = {}): Promise<User> {
  const user = await openPage(opts.url ?? '/simple.html', opts);
  await waitFor(() => expect(searchBox()).toBeEnabled(), { timeout: 60_000 });
  return user;
}

/** Draws the page on an address that need not hold the planner (the library, Atlas crafting…). */
export function openPage(url: string, opts: Omit<OpenOptions, 'url'> = {}): Promise<User> {
  if (!opts.keepStorage) try {
    localStorage.clear();
    sessionStorage.clear();
    if (!opts.firstVisit) {
      localStorage.setItem('poe2htc.simple.tour.intro.v1', '1');
      localStorage.setItem('poe2htc.simple.tour.follow.v1', '1');
      localStorage.setItem('poe2htc.simple.askRun.v1', '0');
    }
    if (opts.oneStep) localStorage.setItem('simple-plan-view2', 'cards');
  } catch { /* none */ }
  Element.prototype.scrollIntoView = () => undefined;
  const routes = opts.routes ?? [];
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const hit = routes.find(([re]) => re.test(u));
    return hit ? Promise.resolve(hit[1]()) : Promise.reject(new TypeError('offline'));
  }));
  window.history.replaceState(null, '', url);
  const user = userEvent.setup();
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  return Promise.resolve(user);
}

/** The planner's mod search, while the planner is shown (another page hides it, `hidden`, without unmounting it). */
export const searchBox = (): HTMLInputElement | null => {
  const box = screen.queryByPlaceholderText<HTMLInputElement>(/search for a mod to add/);
  return box && !box.closest('[hidden]') ? box : null;
};
export const findButton = (): HTMLElement => screen.getByRole('button', { name: 'Find the cheapest way' });
export const results = (): HTMLElement => screen.getByRole('region', { name: 'Your crafting path' });

/** Picks a base by name from the base search. */
export async function pickBase(user: User, typed: string, option: RegExp = new RegExp(typed)): Promise<void> {
  const base = screen.getByRole('combobox', { name: /Base, by its in-game name/ });
  await user.clear(base);
  await user.type(base, typed);
  await user.click((await screen.findAllByRole('option', { name: option }))[0]!);
}

/** Adds the first mod a search offers (or the first whose row matches `row`). */
export async function want(user: User, q: string, row?: RegExp): Promise<void> {
  const box = searchBox()!;
  await user.clear(box);
  await user.type(box, q);
  const rows = await waitFor(() => {
    const all = [...document.querySelectorAll<HTMLElement>('.s-pickrow')].filter((r) => !row || row.test(r.textContent ?? ''));
    expect(all.length).toBeGreaterThan(0);
    return all;
  });
  await user.click(rows[0]!);
}

/** Pastes a held item on the "An item with mods" tab. */
export async function holdItem(user: User, text: string): Promise<void> {
  await user.click(screen.getByRole('tab', { name: 'An item with mods' }));
  const box = screen.getByPlaceholderText(/Paste it from the game/);
  await user.clear(box);
  await act(async () => { await user.click(box); await user.paste(text); });
}

/** Presses Find, starting it if the page asks first. Not on a craft link (`?c=`), which starts by itself: the press would land on Stop. */
export async function findIt(user: User): Promise<void> {
  await user.click(findButton());
  const ask = screen.queryByRole('alertdialog');
  if (ask) await user.click(within(ask).getByRole('button', { name: 'Start working it out' }));
}

/** Waits for an answer: its share button and a cost. */
export async function answered(timeout = 240_000): Promise<HTMLElement> {
  await waitFor(() => {
    const r = results();
    expect(within(r).getByRole('button', { name: /^Share this craft$/ })).toBeEnabled();
    expect(within(r).getAllByText(COST).length).toBeGreaterThan(0);
  }, { timeout, interval: 100 });
  return results();
}

/** Waits until the page has stopped working (the Find button is back), so a test ends on the final plan. */
export async function settled(timeout = 240_000): Promise<void> {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Find the cheapest way' })).toBeEnabled(), { timeout, interval: 100 });
}

/** A held Rare ring, as the game's Ctrl+C copies it: one desecrated mod, one open suffix. */
export const HELD_RING = `Item Class: Rings
Rarity: Rare
Doom Loop
Sapphire Ring
--------
Item Level: 82
--------
+105 to maximum Life
+42% to Fire Resistance
+15% to Cold and Chaos Resistances (desecrated)
+30 to Strength`;

/** Loads the example with `id` from "Try an example" (src/simple/examples.ts picks one at random). */
export async function tryExample(user: User, id: string, examples: readonly string[]): Promise<void> {
  const at = examples.indexOf(id);
  expect(at, `${id} is an example`).toBeGreaterThanOrEqual(0);
  const spy = vi.spyOn(Math, 'random').mockReturnValueOnce((at + 0.5) / examples.length);
  await user.click(screen.getByRole('button', { name: 'Try an example' }));
  spy.mockRestore();
}

/**
 * A plan saved on 2027-01-01, before new ones stopped fracturing from a white base (orbOptions.ts `orb`): boots wanting movement speed and fire
 * resistance, both splits' answers raised so that fracturing the resistance first is the cheapest. Solved on the frozen prices, a Fracturing Orb at 2
 * and an Orb of Annulment at 1. Old links hold such plans for good: no page makes one any more.
 */
export function savedFracturePlan(): { readonly text: string; readonly url: string; readonly routes: NonNullable<OpenOptions['routes']> } {
  const text = gunzipSync(readFileSync('src/test/plans/fracture-first.json.gz')).toString('utf8');
  const id = 'AbCdEfGhIjKlMnOpQrStUv';
  return { text, url: `/?c=eyJ2IjoxLCJtIjoidyIsImIiOiJCb290c19kZXhfaW50IiwibHYiOjgyLCJ0IjpbWyJCb290c19kZXhfaW50L01vdmVtZW50VmVsb2NpdHkiLDRdLFsiQm9vdHNfZGV4X2ludC9GaXJlUmVzaXN0YW5jZSIsNF1dLCJiZCI6IjEiLCJzcCI6MSwibyI6ImEiLCJmciI6MSwid2giOjB9&p=${id}`,
    routes: [[new RegExp(`/api/share/${id}$`), () => new Response(text, { status: 200 })]] };
}
