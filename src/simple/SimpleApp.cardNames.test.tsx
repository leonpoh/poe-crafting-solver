// Real crafts from links, solved for real, for what their step cards name (the scan of every card, 2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { answered, openPage, settled, withPrices } from '../test/simplePage.tsx';

const engine = withPrices({});
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });
const T = 400_000;

const base = { v: 1, sp: 1, o: 'a', fr: 0, wh: 0 };
async function open(wire: object): Promise<void> {
  const code = btoa(JSON.stringify({ ...base, ...wire })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await openPage(`/simple.html?c=${code}`, { oneStep: true });
  await answered();
  await settled();
}
// Plain selectors: a role query reads every one of these pages' hundreds of cards.
const buttons = (re: RegExp) => [...document.querySelectorAll<HTMLElement>('.s-results button')].filter((b) => re.test(b.textContent ?? ''));
const wholePlan = () => { for (const b of buttons(/whole plan/i)) fireEvent.click(b); };
const RING = (mods: string) => `Item Class: Rings\nRarity: Rare\nDoom Loop\nSapphire Ring\n--------\nItem Level: 82\n--------\n${mods}`;

describe('an owned ring with an unwanted fractured mod', () => {
  // One card at a time: the whole plan is hundreds of them, minutes of drawing in jsdom.
  it('shows it in gold on a card and its results, and on the finished item', async () => {
    await open({ m: 'p', b: 'Rings', lv: 82, st: RING('+105 to maximum Life\n+30 to Strength (fractured)'), t: [['Rings/IncreasedLife', 4], ['Rings/FireResistance', 3]] });
    const check = (sides: string) => {
      const cards = [...document.querySelectorAll('.fl-from, li.fl-out')];
      expect(cards.length).toBeGreaterThan(2);
      const without = cards.filter((c) => ![...c.querySelectorAll('li.mc-fractured')].some((l) => /to Strength/.test(l.textContent ?? '')));
      expect(without.map((c) => c.textContent)).toEqual([]);
      expect(document.querySelector('.fl-from')).toHaveTextContent(sides);
    };
    check('Suffixes 1 of 3');
    fireEvent.click(buttons(/^2\.2$/)[0]!);
    check('Suffixes 2 of 3');
    fireEvent.click(buttons(/See your finished item/)[0]!);
    expect(document.querySelector('.lv-goal')).toHaveTextContent(/to Strength/);
  }, T);
});

describe('an owned ring whose plan starts over on a new base', () => {
  it('opens the plan from a white base in its place', async () => {
    await open({ m: 'p', b: 'Rings', lv: 82, st: RING('+105 to maximum Life\n+42% to Fire Resistance\n+10 to Strength'), t: [['Rings/IncreasedLife', 3], ['Rings/FireResistance', 3], ['Rings/ColdResistance', 1]], bd: '1', wh: 1 });
    const over = () => buttons(/start over on a new base/i)[0];
    for (const no of ['3.2', '3.3', '3.4']) {
      const go = over() ? undefined : buttons(/^\d+\.\d+$/).find((b) => b.textContent === no && b.closest('.fl-next'));
      if (go) fireEvent.click(go);
    }
    expect(over()).toBeDefined();
    fireEvent.click(over()!);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'A plain white base' })).toHaveAttribute('aria-selected', 'true'));
    await answered();
    await settled();
    expect(document.querySelector('.fl-step .mc-head')).toHaveTextContent(/white Sapphire Ring/i);
    expect(document.querySelector('.lv-stepno')).toHaveTextContent('1.1');
  }, T);
});

describe('what a card calls a mod or a currency', () => {
  it('never offers a mod only a bone can reveal as one a roll may have landed for step 2, and names the essence and omens', async () => {
    await open({ m: 'w', b: 'Rings', n: 'Ruby Ring', lv: 82, t: [['Rings/IncreasedLife', 3], ['Rings/Desecrated_IncreasedSpeed', 1]], bd: '1' });
    wholePlan();
    const text = document.querySelector('.s-results')!.textContent ?? '';
    expect(text).toContain('Essence of the Body');
    expect(text).toContain('Omen of Dextral Necromancy');
    expect(text).not.toMatch(/is one you want|Sinistral omen|Dextral omen/);
  }, T);

  it('keeps a mod\'s tier the same on a card and on its results', async () => {
    await open({ m: 'w', b: 'Wands', n: 'Acrid Wand', lv: 82, t: [['Wands/WandMoreSpellDamage', 3], ['Wands/Desecrated_WeaponDamageTypePrefix', 1]], bd: '1' });
    wholePlan();
    const tags = new Set([...document.querySelectorAll('.fl-step .mc-mods > li.mc-want')].filter((l) => /more Spell Damage/.test(l.textContent ?? '') && !/essence/.test(l.textContent ?? '')).map((l) => l.querySelector('.mc-tag')?.textContent));
    expect([...tags]).toEqual(['P3']);
  }, T);
});
