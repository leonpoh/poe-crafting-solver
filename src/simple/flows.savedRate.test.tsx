// A saved plan opened once the divine rate has moved (2026-12-29): its base is typed in divine, so the steps the page asks
// hold another price in exalts than the ones saved, none matched, and the plan was worked out again instead of shown.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { screen, waitFor, cleanup } from '@testing-library/react';
import { EN } from '../lib/i18n.ts';
import { shippedEngine, withPrices, openPage, settled } from '../test/simplePage.tsx';
import { encodeCraft } from './share.ts';
import { readSaved } from './libraryBrowse.ts';

let engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const NOTE = 'This is a shared plan, exactly as';
const craft = encodeCraft({
  startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto',
  fracture: false, whittle: false, targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 4 }],
});
const total = (): string => document.querySelector('.s-total')?.textContent?.split('Press Start crafting')[0] ?? '';
const text = (): string => document.body.textContent ?? '';
const planned = async (): Promise<void> => {
  await waitFor(() => expect(document.querySelector('#plan-result')).not.toBeNull(), { timeout: 240_000 });
  await settled();
  expect(document.querySelector('.s-progress')).toBeNull();
};

/** Works the craft out at the shipped rate, shares it, and gives the plan as the server keeps it. */
async function save(): Promise<string> {
  let saved = '';
  const user = await openPage(`/simple.html?c=${craft}`, { routes: [] });
  await planned();
  vi.stubGlobal('prompt', vi.fn());
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url !== '/api/share') return Promise.reject(new TypeError('offline'));
    saved = typeof init?.body === 'string' ? init.body : gunzipSync(Buffer.from(init!.body as ArrayBuffer)).toString('utf8');
    return Promise.resolve(new Response(`{"id":"${ID}"}`, { status: 200 }));
  }));
  await user.click(document.querySelector<HTMLButtonElement>('.s-share button')!);
  await waitFor(() => expect(saved).not.toBe(''));
  return saved;
}

describe('a saved plan whose base is typed in divine, after the divine rate moved', () => {
  it('opens as saved, from a link or the library; Find works it out at today\'s rate; one that no longer fits says so', async () => {
    const rate = engine.prices.currency.divine!;
    const saved = await save();
    const cost = total();
    expect(cost).not.toBe('');
    cleanup();
    engine = withPrices({ divine: rate * 1.2 });
    const open = (more = '', plan = saved) => openPage(`/simple.html?c=${craft}&p=${ID}${more}`, { routes: [[/\/api\/share\//, () => new Response(plan, { status: 200 })]] });

    for (const more of ['&today=1&from=library', '']) {
      const user = await open(more);
      await planned();
      expect(text(), more).toContain(NOTE);
      expect(text()).not.toContain(EN['open.planGone']);
      expect(text()).not.toContain(EN['res.stale']);
      await waitFor(() => expect(total()).toBe(cost), { timeout: 60_000 }); // the halfway items to buy are worked out after the plan
      // Saved to My crafts with its plan: kept as the craft alone, it was worked out again when opened there (2026-12-30).
      await user.click(screen.getAllByRole('button', { name: EN['mine.save'] })[0]!);
      expect(readSaved()[0], more).toMatchObject({ plan: ID });
      await user.click(screen.getAllByRole('button', { name: EN['mine.savedButton'] })[0]!);
      if (more) { cleanup(); continue; }
      await user.click(screen.getByRole('button', { name: EN['head.rework'] }));
      await waitFor(() => expect(text()).not.toContain(NOTE));
      await planned();
      expect(text()).not.toContain(EN['res.stale']);
      // Worked out again, the plan on screen is no longer the saved one.
      await user.click(screen.getAllByRole('button', { name: EN['mine.save'] })[0]!);
      expect(readSaved()[0]!.plan).toBeUndefined();
      cleanup();
    }

    // A plan missing a step this craft asks: worked out here, at today's rate, and said.
    const short = JSON.parse(saved) as { stages: unknown[] };
    await open('', JSON.stringify({ ...short, stages: short.stages.slice(1) }));
    await waitFor(() => expect(text()).toContain(EN['open.planGone']), { timeout: 60_000 });
    await planned();
    expect(text()).not.toContain(NOTE);
    expect(text()).not.toContain(EN['res.stale']);
  }, 300_000);
});
