import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { encodeCraft } from './share.ts';
import { openSimple, results, shippedEngine } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));

// A SOLVED PLAN SAYS WHAT IT REALLY LANDS AS (2026-12-22): once the search has ended, the plan is played out and the page
// shows the typical result beside the one asked for, and prices the craft as one of its results. A craft that asks for the top
// tier can't land better, so it keeps the one price it always had.

const craft = (tier: number): string => encodeCraft({
  startMode: 'white', baseId: 'Quarterstaves', level: 82, startText: '', targets: [{ modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: tier }],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
});

// A link's craft starts by itself, so neither test presses Find: by then that button can read Stop, and the press ended
// the search before it had a plan (about 1 run in 16 on a busy machine, 2026-12-22).
afterEach(() => { vi.unstubAllGlobals(); });

describe('what a plan lands as, on the page', () => {
  it('shows the typical result and a tier to pick for a craft that can land better', { timeout: 300_000 }, async () => {
    await openSimple({ url: `/simple.html?c=${craft(3)}` });
    const card = await waitFor(() => within(results()).getByRole('region', { name: /get something better/ }), { timeout: 240_000 });
    expect(within(card).getByText('A typical result')).toBeInTheDocument();
    const sell = within(within(results()).getByRole('region', { name: 'Sell it?' }));
    expect(sell.getByText('Would this sell for a profit?')).toBeInTheDocument();
    expect(sell.getByRole('combobox', { name: 'Attack Speed' })).toBeInTheDocument();
    expect(sell.getByText(/crafts? comes? out at least this good/)).toBeInTheDocument();
  });

  it('keeps the single price for a craft that asks for the top tier', { timeout: 300_000 }, async () => {
    await openSimple({ url: `/simple.html?c=${craft(1)}` });
    await waitFor(() => expect(within(results()).getByRole('region', { name: 'Sell it?' })).toBeInTheDocument(), { timeout: 240_000 });
    await new Promise((r) => { setTimeout(r, 3000); });
    expect(screen.queryByText('A typical result')).toBeNull();
    expect(screen.queryByText('Would this sell for a profit?')).toBeNull();
  });
});
