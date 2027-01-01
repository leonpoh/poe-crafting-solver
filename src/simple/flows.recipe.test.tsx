// The whole page on a craft whose plan now and then uses a Perfect Essence in place of a roll: the recipe names it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, within } from '@testing-library/react';
import { answered, openPage, results, settled, shippedEngine } from '../test/simplePage.tsx';
import type { Engine } from '../lib/engine.ts';

const engine: Engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));

const craft = (b: string, n: string, t: [string, number][], bd = '1', o = 'a'): string => `/?c=${btoa(JSON.stringify({ v: 1, m: 'w', b, n, lv: 82, t, bd, sp: 1, o, fr: 0, wh: 0 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

afterEach(cleanup);

describe('what to buy', () => {
  // 2026-12-29: Bladed Shoes for 35% Movement Speed listed "0.1 Perfect Essence", with no picture and never which one.
  it('names every essence', async () => {
    await openPage(craft('Boots_dex_int', 'Bladed Shoes', [['Boots_dex_int/MovementVelocity', 2]]));
    await answered();
    await settled();
    const names = [...results().querySelectorAll('.s-shop-name')].map((x) => x.textContent.trim());
    expect(names.length).toBeGreaterThan(2);
    expect(names.filter((x) => /^(Lesser |Greater |Perfect )?Essence$/.test(x))).toEqual([]);
  }, 300_000);

  // 2026-12-30: the list sits on the first part, and a Perfect Essence only the second part uses was "Perfect Essence" there.
  it('names an essence only a later part uses', async () => {
    await openPage(craft('Boots_int', 'Elaborate Sandals', [['Boots_int/MovementVelocity', 2], ['Boots_int/Desecrated_DodgeRoll', 1], ['Boots_int/LocalEnergyShieldPercent', 4]], '1', 's'));
    await answered();
    await settled();
    const names = [...results().querySelectorAll('.s-shop-name')].map((x) => x.textContent.trim());
    expect(names.join('; ')).toMatch(/Perfect Essence of \w+/);
    expect(names).not.toContain('Perfect Essence');
  }, 300_000);

  // 2026-12-29: step 2 of a ring started over about 7 times, and step 1's list still said 1 of each of its orbs. A belt since
  // 2026-12-30: with each new base's quality counted, that ring's plan no longer throws bases away.
  it('is a list of its own in each part, which adds up to the part, and the parts to the whole craft', async () => {
    await openPage(craft('Belts', 'Plate Belt', [['Belts/IncreasedLife', 3], ['Belts/FireResistance', 3]], '0.001'));
    await answered();
    await settled();
    const r = results();
    fireEvent.click(within(r).getByRole('button', { name: 'Recipe' }));
    expect(r.querySelectorAll('.s-card.s-result .s-map-open').length).toBe(2);
    expect([...r.querySelectorAll('.s-map-open')].map((x) => x.textContent.trim())).toEqual(['Map of this part', 'Map of this part']);
    const lists = [...r.querySelectorAll('.pc-list')];
    expect(lists.map((x) => x.querySelector('h3')!.textContent)).toEqual(['What part 1 costs (average amounts)', 'What part 2 costs (average amounts)']);
    const ex = (words: string | null | undefined): number => { const m = /([\d.,]+) (ex|div)/.exec(words ?? '')!; return Number(m[1]!.replace(/,/g, '')) * (m[2] === 'div' ? engine.prices.currency.divine! : 1); };
    const part = lists.map((x) => ex(x.querySelector('.pc-sum')!.lastElementChild!.textContent));
    lists.forEach((x, i) => {
      const lines = [...x.querySelectorAll('.pc-items .pc-cost')].map((c) => (/under/.test(c.textContent) ? 0 : ex(c.textContent)));
      // Each line is rounded to one decimal.
      expect(Math.abs(lines.reduce((m, c) => m + c, 0) - part[i]!)).toBeLessThan(0.06 * lines.length + 0.02 * part[i]!);
      expect(lines).toEqual([...lines].sort((m, n) => n - m));
    });
    const rows = [...r.querySelectorAll('[data-testid="cost-rows"] li')].map((x) => [x.querySelector('b')!.textContent, ex(x.querySelector('.pc-cost')!.textContent)] as const);
    expect(rows.filter(([name]) => /^Part \d/.test(name)).map(([, c]) => c)).toEqual(part);
    expect(Math.abs(rows.slice(0, -1).reduce((m, [, c]) => m + c, 0) - rows.at(-1)![1])).toBeLessThan(0.06 * rows.length + 0.02 * rows.at(-1)![1]);
    // Part 2 makes part 1 again when it starts over: one line of its list. The bases above the plan count both.
    const of = (i: number, name: RegExp) => Number([...lists[i]!.querySelectorAll('li')].find((li) => name.test(li.textContent))?.querySelector('.s-times')?.textContent ?? 0);
    expect(of(1, /Start over: redo part 1 on a new base/)).toBeGreaterThan(0);
    const bases = Number(/About ([\d.]+) white bases used on average/.exec(r.textContent)![1]);
    expect(Math.abs(bases - (1 + of(0, /New white base/)) * (1 + of(1, /Start over/)))).toBeLessThan(0.06 * bases + 0.1);
  }, 300_000);
});
