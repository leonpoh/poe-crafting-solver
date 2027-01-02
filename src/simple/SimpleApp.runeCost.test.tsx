// A craft that sockets a rune buys it (2026-12-07): Kolr's Hunt for the +2 Projectile Skills gloves cost nothing in
// the total before. The total adds it for every white base used and says so (2026-12-30); a craft with no rune says nothing of runes.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try { ok(runSolve(engine, req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const PROJ = 'Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_projectile_skill_gem_level';
const craft = (runes: string[], modId: string): SharedCraft => ({
  startMode: 'white', baseId: 'Gloves_dex', level: 82, startText: '', targets: [{ modId, tierDisplay: 2 }], runes,
  baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: true,
});

async function totalText(c: SharedCraft): Promise<string> {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(c)}`);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  await userEvent.setup().click(await screen.findByRole('button', { name: EN['run.go'] }));
  const label = await screen.findByText(EN['total.label']!, undefined, { timeout: 120_000 });
  return label.closest('section')?.textContent ?? '';
}

describe('a socketed rune in the total', () => {
  it("adds Kolr's Hunt once and names it", async () => {
    expect(await totalText(craft(['kolrs-hunt'], PROJ))).toMatch(/Runes for the first item \(Kolr[’']s Hunt\)/);
  }, 300_000);
  it('counts the first item’s in the cost card, and lists every new base’s in the part that starts over', async () => {
    const text = await totalText({ ...craft(['katlas-gloom'], 'Gloves_dex/IncreasedLife'), targets: [{ modId: 'Gloves_dex/IncreasedLife', tierDisplay: 1 }, { modId: 'Gloves_dex/IncreasedMana', tierDisplay: 1 }], baseDiv: '0' });
    expect(text).toMatch(/Runes for the first item \(Katla[’']s Gloom\)/);
    const row = [...document.querySelectorAll('.s-shop li')].find((li) => /Katla[’']s Gloom/.test(li.textContent ?? ''));
    expect(Number(row?.querySelector('.s-times')?.textContent?.replace(/[^\d.]/g, ''))).toBeGreaterThan(0);
    expect(row).toHaveTextContent(/(ex|div)$/);
  }, 300_000);
  it('says nothing of runes when none is socketed', async () => {
    expect(await totalText(craft([], 'Gloves_dex/IncreasedLife'))).not.toMatch(/Runes for/);
  }, 300_000);
  // Counted as already in the item until 2026-12-30: a pasted item wanting Kolr's Hunt's mod was priced without the rune.
  const held = (more: string[] = []): SharedCraft => ({ ...craft(['kolrs-hunt'], PROJ), startMode: 'paste', startText: ['Item Class: Gloves', 'Rarity: Rare', 'Doom Grip', 'Suede Bracers',
    '--------', 'Item Level: 82', '--------', ...(more.length ? [...more, '--------'] : []), '+90 to maximum Life', '+50 to maximum Mana'].join('\n') });
  it("charges a pasted item the rune it doesn't have", async () => {
    expect(await totalText(held())).toMatch(/Runes for the first item \(Kolr[’']s Hunt\)/);
  }, 300_000);
  it('charges nothing for a rune the pasted item shows', async () => {
    expect(await totalText(held(['Can roll Marksman modifiers (rune)']))).not.toMatch(/Runes for/);
  }, 300_000);
});
