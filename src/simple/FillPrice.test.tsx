import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { resetHelperForTests } from '../lib/priceHelper.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import { FillPrice, boxText, inBestUnit } from './FillPrice.tsx';
import PriceCheck from './PriceCheck.tsx';
import type { Finishes } from '../lib/finishes.ts';
import SellPicks from './SellPicks.tsx';

// "FILL IN THE PRICE" (the maintainer's call, 2026-12-26): only with the add-on, only on a press, the average of the
// cheapest five in the box, still the player's to change, and nothing saved until they press Save.

type Answer = Record<string, unknown>;
let asked: { league: string; query: unknown; id: string }[] = [];
let hear: ((e: MessageEvent) => void) | null = null;
const say = (d: Answer): void => { window.dispatchEvent(new MessageEvent('message', { data: { source: 'poecs-helper', ...d }, source: window })); };
/** The add-on, as the page hears it: hello answered, each search answered by `answer` (undefined: never). */
function install(answer: (n: number) => Answer | undefined): void {
  hear = (e) => {
    const d = e.data as Answer;
    if (d?.source !== 'poecs-page') return;
    if (d.type === 'hello') act(() => say({ type: 'ready', version: '2.0.0' }));
    if (d.type === 'check') {
      asked.push(d as never);
      const a = answer(asked.length);
      if (a) act(() => say({ type: 'result', id: d.id, ...a }));
    }
  };
  window.addEventListener('message', hear);
}
const list = (...ex: number[]): Answer => ({ ok: true, total: ex.length, listings: ex.map((amount) => ({ amount, currency: 'exalted' })) });

beforeEach(() => { asked = []; resetHelperForTests(); });
afterEach(() => { if (hear) window.removeEventListener('message', hear); hear = null; vi.unstubAllGlobals(); });

const url = (baseName: string) => tradeUrl({ league: 'L', baseName, stats: [] });
function Box({ at = url('Gold Amulet') }: { at?: string }) {
  const [v, setV] = useState('1');
  return <><input aria-label="box" value={v} onChange={(e) => setV(e.target.value)} />
    <FillPrice url={at} rates={{ divine: 100 }} text={v} onFill={(p) => { setV(boxText(p)); return boxText(p); }}><a href={at}>Check on trade</a></FillPrice></>;
}
const box = (): string => screen.getByRole<HTMLInputElement>('textbox', { name: 'box' }).value;

describe('listings in Orbs of Chance', () => {
  const inChance = (...n: number[]): Answer => ({ ok: true, total: n.length, listings: n.map((amount) => ({ amount, currency: 'chance' })) });
  const press = async (...n: number[]): Promise<string> => {
    install(() => inChance(...n));
    const at = url('Greatsword');
    function Chance() {
      const [v, setV] = useState('');
      return <FillPrice url={at} rates={{ divine: 100, orbs: { chance: 11.6 } }} text={v} onFill={(p) => { setV(boxText(p)); return boxText(p); }}><a href={at}>Check on trade</a></FillPrice>;
    }
    render(<Chance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in the price' }));
    return (await screen.findByText(/You can still change it/)).textContent;
  };
  it('says what they ask for, as no price box has that unit', async () => {
    expect(await press(13, 13, 13, 13, 13)).toBe('Average of the 5 cheapest listings. They ask for 13 Orbs of Chance, about 1.51 div. You can still change it.');
  });
  it('gives the fewest and the most where they differ', async () => {
    expect(await press(10, 13)).toMatch(/They ask for 10–13 Orbs of Chance, about 1\.33 div\./);
  });
});

describe('the button', () => {
  it('is not there without the add-on: the link shows alone', async () => {
    render(<Box />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Check on trade' })).toBeInTheDocument();
  });

  it('searches nothing until pressed, then asks what the link asks and fills the average of the cheapest five', async () => {
    install(() => list(1, 2, 3, 4, 5, 60));
    render(<Box />);
    const b = await screen.findByRole('button', { name: 'Fill in the price' });
    expect(asked).toHaveLength(0);
    await userEvent.click(b);
    await waitFor(() => expect(box()).toBe('3'));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ league: 'L', query: { query: { type: 'Gold Amulet' }, sort: { price: 'asc' } } });
    expect(screen.getByText(/Average of the 5 cheapest listings/)).toBeInTheDocument();
    // The player's own number is no longer the listings' average, so the line goes.
    await userEvent.type(screen.getByRole('textbox'), '7');
    expect(screen.queryByText(/Average of/)).toBeNull();
  });

  it('says why nothing was filled, and leaves the box as it was', async () => {
    const answers: [Answer, RegExp][] = [
      [list(), /Nobody is selling one right now/],
      [{ ok: true, total: 1, listings: [{ amount: 1, currency: 'mirror' }] }, /currency we can't convert/],
      [{ ok: false, error: 'rate', retryAfter: 40 }, /asked us to wait\. Try again in 40 seconds/],
      [{ ok: false, error: 'blocked' }, /check you're human/],
      [{ ok: false, error: 'failed' }, /That didn't work/],
    ];
    install((n) => answers[n - 1]![0]);
    render(<Box />);
    for (const [, words] of answers) {
      await userEvent.click(await screen.findByRole('button', { name: 'Fill in the price' }));
      expect(await screen.findByText(words)).toBeInTheDocument();
      expect(box()).toBe('1');
    }
  });

  it('an answer for the item before never lands in the box of the next', async () => {
    install(() => undefined);
    const { rerender } = render(<Box />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in the price' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    rerender(<Box at={url('Ruby Ring')} />);
    act(() => say({ type: 'result', id: asked[0]!.id, ...list(50) }));
    expect(await screen.findByRole('button', { name: 'Fill in the price' })).toBeEnabled();
    await new Promise((r) => setTimeout(r, 30));
    expect(box()).toBe('1');
    expect(document.querySelector('[role=status]')?.textContent).toBe('');
  });

  it('writes a price in the unit it reads best in', () => {
    expect(inBestUnit(250, 100)).toEqual({ text: '2.5', unit: 'divine' });
    expect(inBestUnit(33.333, 100)).toEqual({ text: '33.3', unit: 'exalt' });
    expect(inBestUnit(250, undefined)).toEqual({ text: '250', unit: 'exalt' });
    expect(boxText(1.5e-7)).toBe('0.00000015');
  });
});

describe('on the Sell it? cards', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const posts: string[] = [];
  const card = { data, league: 'L', rates: { divine: 100 }, money: (x: number) => `${Math.round(x)} ex`, bound: 'exact' as const, owned: false };
  beforeEach(() => {
    posts.length = 0;
    vi.stubGlobal('fetch', vi.fn((u: string) => { posts.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve({ summary: null }) }); }));
  });

  it('one price: fills the box in its best unit and saves nothing by itself', async () => {
    install(() => list(400, 600));
    render(<PriceCheck {...card} baseId="Wands" targets={[{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }]} cost={150} costs={null} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in the price' }));
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('5'));
    expect(posts.filter((u) => u.includes('/profit/price'))).toEqual([]);
    expect(screen.getByRole('button', { name: 'Save price' })).toBeEnabled();
  });

  it('one result of many: a press searches at the picked tiers and fills the box, and another pick empties it', async () => {
    install((n) => list(n * 200));
    const P = 'Quarterstaves/LocalPhysicalDamagePercent';
    const finish = (tier: number, n: number) => ({ finish: [{ modId: P, tier }], n });
    const finishes: Finishes = { runs: 1000, better: 0.4, typical: [{ modId: P, tier: 3 }], landed: [finish(3, 600), finish(2, 300), finish(1, 100)],
      odds: [{ modId: P, share: 1, tiers: [{ tier: 3, share: 0.6 }, { tier: 2, share: 0.3 }, { tier: 1, share: 0.1 }] }] };
    render(<SellPicks {...card} baseId="Quarterstaves" targets={[{ modId: P, tierDisplay: 3 }]} cost={300} finishes={finishes} mods={new Map()} />);
    const box = (): string => screen.getByRole<HTMLInputElement>('textbox').value;
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in the price' }));
    await waitFor(() => expect(box()).toBe('2'));
    await userEvent.selectOptions(screen.getByRole('combobox'), '1');
    expect(box()).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Fill in the price' }));
    await waitFor(() => expect(box()).toBe('4'));
    expect(asked).toHaveLength(2);
    expect(new Set(asked.map((a) => JSON.stringify(a.query))).size).toBe(2);
    expect(posts.filter((u) => u.includes('/profit/price'))).toEqual([]);
  });
});
