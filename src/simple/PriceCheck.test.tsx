import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { PROFIT_CRAFTS_URL } from './community.ts';
import PriceCheck, { type PriceCheckProps } from './PriceCheck.tsx';

// THE "SELL IT?" CARD: the shared list's price with its time, the answers against the craft cost (break-even first),
// a cost that is only a bound saying no more than it can, and a trade price the player types (the maintainer's call,
// 2026-12-18) that lands on screen, goes to the shared list, and lists the craft on Profit crafts when it pays.

const data = loadShippedPatch('data/patches/0.5.0');
const targets = [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }];
// 100 equally likely costs from 100 to 199 exalted: average about 150.
const costs = Array.from({ length: 100 }, (_, i) => 100 + i);
const base: PriceCheckProps = {
  data, baseId: 'Wands', targets, league: 'Fate of the Vaal', rates: { divine: 100 },
  money: (ex) => `${Math.round(ex)} ex`, cost: 150, bound: 'exact', costs, owned: false,
};

let posts: { url: string; body: unknown }[] = [];
/** The server: `summary` for a look-up; a typed price comes back as the list's price, listed when `listed`. */
function serve(summary: unknown, listed = false, noBase = false) {
  posts = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as unknown : undefined;
    posts.push({ url, body });
    const typed = url === '/api/profit/price';
    const s = typed ? { price: (body as { price: number }).price, at: Date.now(), players: 4 } : summary;
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ summary: s, ...(typed ? { listed, ...(noBase ? { why: 'no base price' } : {}) } : {}) }) });
  }));
}

afterEach(() => { vi.unstubAllGlobals(); });

/** The card's whole text, as a player reads it: one string, bold parts and all. */
const text = (): string => document.body.textContent ?? '';

describe('the Sell it? card', () => {
  it('shows the shared price and when it was checked, and leads with the break-even', async () => {
    serve({ price: 180, at: Date.now() - 3 * 3600_000, players: 3 });
    render(<PriceCheck {...base} />);
    expect(await screen.findByText(/Sells for about/)).toBeInTheDocument();
    expect(screen.getByText(/Typed 3 h ago\. 3 players/)).toBeInTheDocument();
    expect(screen.getByText(/Pays if it sells for more than/)).toBeInTheDocument();
    expect(text()).toContain('crafting costs about 150 ex on average: about 30 ex profit per craft');
    expect(text()).toContain('One craft costs less than 180 ex about 8 times in 10.');
    expect(posts[0]!.url).toBe('/api/sellprice');
  });

  it('says a craft that sells for less than it costs loses money, and to buy it instead', async () => {
    serve({ price: 120, at: Date.now(), players: 1 });
    render(<PriceCheck {...base} />);
    expect(await screen.findByText(/Loses about/)).toBeInTheDocument();
    expect(screen.getByText(/Buy it: 120 ex, against about 150 ex/)).toBeInTheDocument();
  });

  it('makes no call below a cost known only as "at most"', async () => {
    serve({ price: 120, at: Date.now(), players: 1 });
    render(<PriceCheck {...base} bound="upper" costs={null} />);
    expect(await screen.findByText(/only known as "at most/)).toBeInTheDocument();
    expect(screen.queryByText(/Loses about/)).toBeNull();
    expect(screen.queryByText(/Pays if/)).toBeNull();
  });

  it('waits on a floor the price is above, and calls a loss below it', async () => {
    serve({ price: 200, at: Date.now(), players: 1 });
    const { unmount } = render(<PriceCheck {...base} bound="lower" costs={null} />);
    expect(await screen.findByText(/Waiting for the craft cost/)).toBeInTheDocument();
    unmount();
    serve({ price: 100, at: Date.now(), players: 1 });
    render(<PriceCheck {...base} bound="lower" costs={null} />);
    // Below a floor the loss is at least the difference, and the cost is no average: never "about".
    expect(await screen.findByText(/Loses at least/)).toBeInTheDocument();
    expect(text()).toContain('Loses at least 50 ex per craft');
    expect(text()).toContain('crafting costs at least 150 ex');
    expect(text()).toContain('Buy it: 100 ex, against at least 150 ex to craft.');
    expect(text()).not.toMatch(/about 150 ex|Loses about/);
  });

  it('with no price yet, says so and gives the break-even', async () => {
    serve(null);
    render(<PriceCheck {...base} />);
    expect(await screen.findByText(/No price yet/)).toBeInTheDocument();
    expect(screen.getByText(/Crafting it to sell pays if it sells for more than/)).toBeInTheDocument();
    // Nothing typed yet: nothing to save.
    expect(screen.getByRole('button', { name: 'Save price' })).toBeDisabled();
  });

  it('links the finished item\'s trade search for the player to read the cheapest price', async () => {
    serve(null);
    render(<PriceCheck {...base} />);
    const link = await screen.findByRole('link', { name: /Search it on trade/ });
    expect(link.getAttribute('href')).toMatch(/^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\/Fate%20of%20the%20Vaal\?q=/);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('reads a typed price in divine orbs, answers at once, and saves it as this player\'s price', async () => {
    serve(null);
    const onShare = vi.fn(() => Promise.resolve('B'.repeat(22)));
    render(<PriceCheck {...base} onShare={onShare} />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: /Cheapest price on trade/ }), '1,2');
    // 1.2 div at 100 ex a div: 120 ex, below the 150 ex it costs.
    expect(await screen.findByText(/Loses about/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(posts.some((p) => p.url === '/api/profit/price')).toBe(true));
    // A loss is kept as a price, never listed: no plan is saved for it.
    expect(posts.find((p) => p.url === '/api/profit/price')!.body).toMatchObject({ price: 120 });
    expect((posts.find((p) => p.url === '/api/profit/price')!.body as Record<string, unknown>).share).toBeUndefined();
    expect(onShare).not.toHaveBeenCalled();
    expect(await screen.findByText(/Saved\. It doesn't sell for more than it costs/)).toBeInTheDocument();
  });

  it('saves the plan and offers the craft to Discord\'s #profit-crafts, copied first, when the typed price beats its cost', async () => {
    serve(null, true);
    const onShare = vi.fn(() => Promise.resolve('B'.repeat(22)));
    render(<PriceCheck {...base} onShare={onShare} describe={(id) => ({ what: 'Wand', link: `https://x/?p=${id}` })} />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Currency' }), 'ex');
    await user.type(screen.getByRole('textbox', { name: /Cheapest price on trade/ }), '180');
    await user.click(screen.getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(onShare).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(posts.find((p) => p.url === '/api/profit/price')?.body).toMatchObject({ price: 180, share: 'B'.repeat(22) }));
    const share = await screen.findByRole('link', { name: 'Share it in #profit-crafts' });
    expect(share).toHaveAttribute('href', PROFIT_CRAFTS_URL);
    await user.click(share);
    expect(await screen.findByText(/Your craft is copied/)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(['Wand', 'Costs about 150 ex to craft', 'Sells for about 180 ex (cheapest on trade)', 'Profit: about 30 ex', `Plan: https://x/?p=${'B'.repeat(22)}`].join('\n'));
    expect(text()).toContain('Sells for about 180 ex');
  });

  // A free base makes any craft look like it pays, and an unsaved plan has no link to share.
  it('offers no share for a plan that couldn\'t be saved, or whose white base has no price', async () => {
    for (const [share, noBase, says] of [[null, false, 'Saved.'], ['B'.repeat(22), true, /type what the white base costs/]] as const) {
      serve(null, false, noBase);
      const { unmount } = render(<PriceCheck {...base} onShare={() => Promise.resolve(share)} describe={() => ({ what: 'Wand', link: 'https://x' })} />);
      const user = userEvent.setup();
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Currency' }), 'ex');
      await user.type(screen.getByRole('textbox', { name: /Cheapest price on trade/ }), '180');
      await user.click(screen.getByRole('button', { name: 'Save price' }));
      expect(await screen.findByText(says)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Share it/ })).toBeNull();
      expect(text()).not.toContain("doesn't sell for more than it costs");
      unmount();
    }
  });

  it('never says a craft doesn\'t pay below a cost known only as "at most"', async () => {
    serve(null, false);
    render(<PriceCheck {...base} bound="upper" costs={null} onShare={vi.fn(() => Promise.resolve('B'.repeat(22)))} />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Currency' }), 'ex');
    await user.type(screen.getByRole('textbox', { name: /Cheapest price on trade/ }), '120');
    await user.click(screen.getByRole('button', { name: 'Save price' }));
    expect(await screen.findByText(/Saved\. This plan's cost is only known as "at most"/)).toBeInTheDocument();
    expect(text()).not.toContain("doesn't sell for more than it costs");
  });

  it('never lists a craft from an item the player holds, or one whose cost is only a floor', async () => {
    for (const props of [{ owned: true }, { bound: 'lower' as const, costs: null }]) {
      serve(null, true);
      const onShare = vi.fn(() => Promise.resolve('B'.repeat(22)));
      const { unmount } = render(<PriceCheck {...base} {...props} onShare={onShare} />);
      const user = userEvent.setup();
      await user.type(await screen.findByRole('textbox', { name: /Cheapest price on trade/ }), '5');
      await user.click(screen.getByRole('button', { name: 'Save price' }));
      await waitFor(() => expect(posts.some((p) => p.url === '/api/profit/price')).toBe(true));
      expect(onShare).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('marks a price it can\'t read and saves nothing', async () => {
    serve(null);
    render(<PriceCheck {...base} />);
    const user = userEvent.setup();
    const box = await screen.findByRole('textbox', { name: /Cheapest price on trade/ });
    await user.type(box, 'abc');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save price' })).toBeDisabled();
  });
});
