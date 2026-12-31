// The Atlas crafting page (2026-12-07): it took the Waystones page's place, holds the waystone guide and the Precursor
// Tablet planner, and keeps the old #waystones links working. The tablet planner's DATA is real (the shipped tablets,
// odds and families); only the solve, which runs in a Worker jsdom lacks, is stubbed.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { indexPrices } from '../../packages/optimizer/src/cost.ts';
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { priceBasis } from '../lib/engine.ts';
import { I18nProvider } from './I18n.tsx';
import { guideFor, guideTotal } from './waystones.ts';

vi.mock('../lib/engineClient.ts', async () => ({
  ...(await vi.importActual<typeof import('../lib/engineClient.ts')>('../lib/engineClient.ts')),
  prewarm: vi.fn(),
  solve: vi.fn(),
}));
vi.mock('../lib/tablets.ts', async () => ({
  ...(await vi.importActual<typeof import('../lib/tablets.ts')>('../lib/tablets.ts')),
  watchList: vi.fn(),
}));
const { solve } = await import('../lib/engineClient.ts');
const { watchList } = await import('../lib/tablets.ts');
const { AtlasView } = await import('./AtlasView.tsx');
const { useWaystonesOpen } = await import('./waystoneView.ts');

const data = loadShippedPatch('data/patches/0.5.0');
const prices = indexPrices(JSON.parse(readFileSync('data/patches/0.5.0/prices.json', 'utf8')));
const eng: Engine = { data, prices };
const rates = priceBasis(eng).rates ?? {};

const markov = (over: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
  applicable: true, feasible: true, expectedCost: 1587.3, converged: true, bound: 'exact',
  assumedOdds: false, nodes: [], edges: [], ...over,
});
const solved = (res: EngineMarkovResult = markov()) => {
  vi.mocked(solve).mockReturnValue({
    promise: Promise.resolve({ kind: 'lab' as const, result: { frontier: [], plansEvaluated: 0, assumedOdds: false }, alts: null, markov: res }),
    cancel: vi.fn(),
  });
};

function Page() {
  const open = useWaystonesOpen();
  return <AtlasView eng={eng} rates={rates} open={open} />;
}
const wrap = (ui: ReactNode) => render(<I18nProvider initial="en" loaders={{}}>{ui}</I18nProvider>);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('poe2htc.tablets.unit', 'exalt');
  window.history.replaceState(null, '', '/#atlas');
  vi.mocked(watchList).mockReturnValue([]);
  solved();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** Open the page on its tablet part and wait for the planner to load. */
async function openTablets() {
  const user = userEvent.setup();
  wrap(<Page />);
  await user.click(screen.getByRole('button', { name: /Precursor Tablets/ }));
  await screen.findByRole('button', { name: 'Ritual Tablet' }, { timeout: 10_000 });
  return user;
}

describe('the Atlas crafting page', () => {
  it('opens on the waystone guide, and the switch moves to the tablet planner and back, in the address', async () => {
    const user = userEvent.setup();
    wrap(<Page />);
    expect(screen.getByRole('heading', { name: 'Atlas crafting', level: 1 })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Waystones\s*Follow fixed steps/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'How to roll a waystone for loot' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Precursor Tablets/ }));
    expect(window.location.hash).toBe('#atlas/tablets');
    await screen.findByRole('button', { name: 'Ritual Tablet' }, { timeout: 10_000 });
    expect(screen.queryByRole('heading', { name: 'How to roll a waystone for loot' })).toBeNull();
    // Each part has its picture: a waystone, and the tablet.
    const pics = screen.getByRole('group', { name: 'What you are rolling' }).querySelectorAll('img');
    expect([...pics].map((i) => i.getAttribute('src'))).toEqual([expect.stringMatching(/EndgameMap15\.png$/), expect.stringMatching(/PrecursorTabletRitual\.png$/)]);
    await user.click(screen.getByRole('button', { name: /^Waystones\s*Follow fixed steps/ }));
    expect(window.location.hash).toBe('#atlas/waystones');
    expect(screen.getByRole('heading', { name: 'How to roll a waystone for loot' })).toBeVisible();
  });

  it('keeps the old #waystones links working, on the waystone guide', () => {
    localStorage.setItem('poe2htc.simple.atlas.part', 'tablets');
    window.history.replaceState(null, '', '/#waystones');
    wrap(<Page />);
    expect(screen.getByRole('heading', { name: 'Atlas crafting', level: 1 })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Waystones\s*Follow fixed steps/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a bare #atlas opens on the part last shown in this browser', async () => {
    localStorage.setItem('poe2htc.simple.atlas.part', 'tablets');
    wrap(<Page />);
    expect(screen.getByRole('button', { name: /Precursor Tablets/ })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByRole('button', { name: 'Ritual Tablet' }, { timeout: 10_000 });
  });
});

describe('the tablet planner on the Atlas crafting page', () => {
  it('offers the three tablets with their pictures, and each modifier with its odds', async () => {
    await openTablets();
    for (const name of ['Ritual Tablet', 'Overseer Tablet', 'Temple Tablet']) {
      expect(screen.getByRole('button', { name }).querySelector('img')).not.toBeNull();
    }
    // Bountiful is weight 1000 of a 7,150 prefix pool: about one roll in seven.
    expect(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }).textContent).toMatch(/1 in 7 rolls on this side/);
  });

  it('draws what you pick on a card of your tablet, and stops at two a side, saying why', async () => {
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Add .*increased Gold found in Map/ }));
    const card = document.querySelector('.s-tab-card')!;
    expect(card.textContent).toMatch(/increased Rarity of Items found in Map/);
    expect(card.textContent).toMatch(/increased Gold found in Map/);
    const third = screen.getByRole('button', { name: /Add .*increased Experience gain in Map/ });
    expect(third).toBeDisabled();
    expect(third.textContent).toMatch(/this side is full/);
  });

  it('asks the solver for the Tablets tab’s plan: exact, filled to four, no Annulment Orb, the tablet priced', async () => {
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    await waitFor(() => expect(solve).toHaveBeenCalled());
    const req = vi.mocked(solve).mock.calls[0]![0] as unknown as Record<string, unknown>;
    expect(req).toMatchObject({ kind: 'lab', smallLattice: true, fillOnFinish: true, baseCost: 1, spare: { prefixes: 1, suffixes: 2 } });
    expect(req['excluded']).toContain('annul');
    // The cost shown is the plan's plus the tablet you start from.
    const result = await screen.findByRole('region', { name: 'Your tablet plan' });
    expect(result.textContent).toMatch(/THIS CRAFT COSTS/);
    expect(result.textContent).toMatch(/1,588/);
  });

  it('says a cost is a bound when the solve stopped early', async () => {
    solved(markov({ bound: 'upper', expectedCost: 500 }));
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = await screen.findByRole('region', { name: 'Your tablet plan' });
    expect(result.textContent).toMatch(/≤ 501/);
    expect(result.textContent).toMatch(/the most it should cost/);
  });

  it('never calls a bound cost a profit or a loss: a floor can hide a loss, a ceiling a profit', async () => {
    // At least 501 ex: a 600 ex sale would read "It pays about 99 ex", though the craft may cost far more.
    solved(markov({ bound: 'lower', converged: false, expectedCost: 500 }));
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = await screen.findByRole('region', { name: 'Your tablet plan' });
    await user.type(within(result).getByRole('textbox', { name: /^Price of a Ritual Tablet with / }), '600');
    await user.tab();
    await waitFor(() => expect(result.textContent).toMatch(/only a bound, so this cannot say yet whether crafting it pays/));
    expect(result.textContent).not.toMatch(/It pays|It loses|Pays while/);
  });

  it('names a tablet whose name starts with a vowel as "an": the price box a screen reader reads', async () => {
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: 'Abyss Tablet' }));
    await user.click(screen.getAllByRole('button', { name: /^Add / })[0]!);
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = await screen.findByRole('region', { name: 'Your tablet plan' });
    expect(within(result).getByRole('textbox', { name: /^Price of an Abyss Tablet with / })).toBeTruthy();
    expect(within(result).queryByRole('textbox', { name: /Price of a Abyss/ })).toBeNull();
  });

  it('never says a price beats the tablet against a floor, and still does against a ceiling', async () => {
    // At least 501 ex: a 5,000 ex price is above the floor, but nothing says it is above what the craft really costs.
    // At most 501 ex, the craft costs no more than that, so the price does beat it.
    for (const bound of ['lower', 'upper'] as const) {
      cleanup();
      vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/RitualAdditionalReroll', min: 3, max: 3 }], tier: 'superJackpot' }]);
      solved(markov({ bound, converged: false, expectedCost: 500 }));
      const user = await openTablets();
      await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
      await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
      const result = await screen.findByRole('region', { name: 'Your tablet plan' });
      await user.type(within(result).getByRole('textbox', { name: /Price of a Ritual Tablet with .*rerolling Favours 3/ }), '5000');
      await user.tab();
      if (bound === 'upper') await waitFor(() => expect(result.textContent).toMatch(/worth more than the tablet you asked for/));
      else {
        await waitFor(() => expect(within(result).getByRole('textbox', { name: /rerolling Favours 3/ })).toHaveValue('5000'));
        expect(result.textContent).not.toMatch(/worth more than the tablet you asked for/);
      }
    }
  });

  it('lists the Orbs of Alchemy and the Greater orbs a craft uses, each with its picture (2026-12-31)', async () => {
    solved(markov({ replay: {
      runs: 4000, seen: [], meanCost: 153.9, stdErr: 1, costPercentiles: [], movesPerCraft: { restart: 18, transmute: 19, alchemy: 17 },
      spendByMove: [{ label: 'Transmute (Greater)', count: 19, spent: 1.1 }, { label: 'Alchemy', count: 17, spent: 47.8 }, { label: 'Start over with a new base', count: 18, spent: 90 }],
    } }));
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const uses = within(await screen.findByRole('region', { name: 'Your tablet plan' })).getByRole('list', { name: 'An average craft uses' });
    const lines = within(uses).getAllByRole('listitem').filter((li) => /Alchemy|Transmutations/.test(li.textContent));
    expect(lines.map((li) => li.textContent).sort()).toEqual(['17 Orbs of Alchemy', '19 Greater Transmutations']);
    for (const li of lines) expect(li.querySelector('img')).not.toBeNull();
  });

  it('lists what is worth selling with its odds, and a typed price recounts the craft with it sold', async () => {
    vi.mocked(watchList).mockReturnValue([{ mods: [{ id: 'Tablets/RitualAdditionalReroll', min: 3, max: 3 }], tier: 'superJackpot' }]);
    solved(markov({ replay: { runs: 4000, seen: [0.012], meanCost: 1580, stdErr: 3, costPercentiles: Array.from({ length: 101 }, (_, i) => 1000 + i * 10), movesPerCraft: { transmute: 2, augment: 1 }, spendByMove: [] } }));
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = await screen.findByRole('region', { name: 'Your tablet plan' });
    expect(within(result).getByText(/Worth selling if it lands/)).toBeVisible();
    expect(result.textContent).toMatch(/rerolling Favours 3 additional times/);
    expect(result.textContent).toMatch(/turns up in 1% of crafts/);
    // A player's old price, shown as a hint in the box, with its date.
    const box = within(result).getByRole('textbox', { name: /Price of a Ritual Tablet with .*rerolling Favours 3/ });
    expect(box.getAttribute('placeholder')).toMatch(/~200 chaos \(2026-09-23\)/);
    await user.type(box, '300');
    await user.tab();
    await waitFor(() => expect(solve).toHaveBeenCalledTimes(2));
    expect(vi.mocked(solve).mock.calls[1]![0]).toMatchObject({ sell: [300] });
  });
});

describe('the tablet planner’s labels', () => {
  // CLAUDE.md: an aria-label replaces the visible label, so it must hold the visible words (WCAG 2.5.3, Label in
  // Name): a voice-control player saying "What one costs you" must reach the box those words sit beside.
  it('every control inside a visible label keeps that label’s words in its accessible name', async () => {
    const user = await openTablets();
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    await screen.findByRole('region', { name: 'Your tablet plan' });
    const squash = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
    const checked: string[] = [];
    for (const label of document.querySelectorAll('label')) {
      // The label's own words: its text with the controls inside it (and their options) left out.
      const own = [...label.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(' ');
      const words = squash(own);
      if (words === '') continue;
      const control = label.querySelector('input, select, textarea');
      const aria = control?.getAttribute('aria-label');
      if (!control || !aria) continue;
      checked.push(words);
      expect(squash(aria), `the control labelled "${words}"`).toContain(words);
    }
    // The start's price box is among them, so the sweep is not vacuous.
    expect(checked).toContain('what one costs you');
  });
});

describe('the waystone guide’s total', () => {
  it('adds up what is priced, and names what has no price, instead of hiding the total', () => {
    // Rarity, tier 15: Alchemy, two Exalts, then a Chaos with the three omens of the other kinds.
    const steps = guideFor(15, 'rarity');
    const t = guideTotal(steps, { currency: { alchemy: 1, exalt: 2, chaos: 3 }, omens: {} });
    expect(t.cost).toBe(1 + 2 * 2 + 3);
    expect(t.missing).toEqual(['Omen of Chaotic Quantity', 'Omen of Chaotic Monsters', 'Omen of Chaotic Effectiveness']);
    // Priced in full, nothing is missing.
    const omens = { OmenofChaoticQuantity: 5, OmenofChaoticMonsters: 5, OmenofChaoticEffectiveness: 5 };
    expect(guideTotal(steps, { currency: { alchemy: 1, exalt: 2, chaos: 3 }, omens })).toEqual({ cost: 8 + 15, missing: [] });
  });
});
