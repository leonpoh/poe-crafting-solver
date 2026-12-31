// Part 2 drawn from the item part 1 left holds only the items that one can become. An item to buy ("See this step", "Start from this
// item") may be none of them: the page then goes back to the step's own plan, which has its card (2026-12-30).
import { createElement } from 'react';
import { act, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { PLAN_GOTO, gotoCard } from '../overlay/overlayEvents.ts';
import { answered, openSimple, settled, shippedEngine } from '../test/simplePage.tsx';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { LevelLadder } from './LevelLadder.tsx';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
/** The items each part's ladder draws, by part. */
const nodes: EnginePolicyNode[][] = [];
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
vi.mock('./LevelLadder.tsx', async (orig) => {
  const real = await orig<typeof import('./LevelLadder.tsx')>();
  const Seen = (p: Parameters<typeof LevelLadder>[0]) => { nodes[p.stage ?? 0] = p.steps.map((s) => s.node); return createElement(real.LevelLadder, p); };
  return { ...real, LevelLadder: Seen };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

const card = (part: number): HTMLElement => document.querySelectorAll<HTMLElement>('ol.lv')[part]!.querySelector<HTMLElement>('.lv-one')!;
const links = (part: number, name: RegExp): HTMLElement[] => [...card(part).querySelectorAll<HTMLElement>('.fl-next button')].filter((b) => name.test(b.textContent));

/** A browser never calls a listener added while the event runs; jsdom does, and hid that the new cards missed the jump. */
function asBrowser(): void {
  let running: Event | null = null;
  const [add, remove, send] = [window.addEventListener.bind(window), window.removeEventListener.bind(window), window.dispatchEvent.bind(window)];
  const given = new Map<unknown, EventListener>();
  vi.stubGlobal('dispatchEvent', (e: Event) => { const was = running; running = e; try { return send(e); } finally { running = was; } });
  vi.stubGlobal('addEventListener', (type: string, fn: EventListener, o?: AddEventListenerOptions) => {
    if (type !== PLAN_GOTO) { add(type, fn, o); return; }
    const born = running;
    const own: EventListener = (e) => { if (e !== born) fn(e); };
    given.set(fn, own);
    add(type, own, o);
  });
  vi.stubGlobal('removeEventListener', (type: string, fn: EventListener, o?: EventListenerOptions) => { remove(type, given.get(fn) ?? fn, o); });
}

it('opens the card of an item to buy that the item part 1 left never becomes', async () => {
  const wire = { v: 1, m: 'w', b: 'Gloves_int', lv: 82, t: [['Gloves_int/LocalEnergyShield', 3], ['Gloves_int/LocalEnergyShieldPercent', 3], ['Gloves_int/FireResistance', 3], ['Gloves_int/ColdResistance', 3]], bd: '1', sp: 1, o: 's', fr: 0, wh: 0 };
  asBrowser();
  const user = await openSimple({ oneStep: true, url: `/simple.html?c=${btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` });
  await answered();
  await settled();
  const all = [...nodes[1]!];
  const mine = (): boolean => /starts from the item you finished part 1 with/.test(document.querySelectorAll('ol.lv')[1]!.closest('.s-result')!.textContent);
  const seen = new Set<string>();
  let gone: EnginePolicyNode[] = [];
  for (let i = 0; i < 80 && gone.length === 0; i++) {
    const done = links(0, /Go on to part 2/).find((b) => !seen.has(b.closest('.fl-out')!.textContent));
    const on = done ?? links(0, /^\d+\.\d+$/).find((b) => !seen.has(b.textContent)) ?? [...card(0).querySelectorAll<HTMLButtonElement>('.lv-stepnav-top button')].find((b) => /Back/.test(b.textContent) && !b.disabled);
    if (!on) break;
    seen.add(done ? done.closest('.fl-out')!.textContent : on.textContent);
    await user.click(on);
    if (mine()) gone = all.filter((n) => n.present.length > 0 && !n.isStart && !nodes[1]!.some((x) => x.key === n.key));
  }
  expect(gone.length).toBeGreaterThan(0);
  const [item] = gone;
  act(() => gotoCard({ stage: 1, plan: 0, key: item!.key, goal: false }));
  expect(mine()).toBe(false);
  expect(nodes[1]!.some((x) => x.key === item!.key)).toBe(true);
  const text = card(1).querySelector('.fl-from')!.textContent;
  for (const x of item!.present) expect(text).toContain(x.text.replace(/^[+#%\s]+/, ''));
  const side = (type: string, junk: number): number => [...item!.present, ...item!.blocked].filter((x) => x.type === type).length + junk;
  expect(text).toContain(`Prefixes ${side('prefix', item!.junkPrefixes)} of 3`);
  expect(text).toContain(`Suffixes ${side('suffix', item!.junkSuffixes)} of 3`);
}, 300_000);
