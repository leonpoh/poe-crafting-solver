// Going on from part 1 to part 2 of "Anything except mods I don't want" (carry.ts, partEnter.ts): what the page offers, and
// what the card it opens holds. On frozen prices: the cards are named by their item, which the plan has to pass.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { gotoCard } from '../overlay/overlayEvents.ts';
import { answered, openSimple, results, settled, shippedEngine, type User } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: frozen };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); engine.prices = frozen; });

/** A craft opened from its link, solved. */
async function solvedLink(wire: object): Promise<User> {
  const user = await openSimple({ url: `/simple.html?c=${btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` });
  await answered();
  await settled();
  return user;
}
/** A belt with Life and any three of four suffixes, one side first, solved. */
function belt(o: 's' | 'p'): Promise<User> {
  const no = ['ChaosResistance', 'StunThreshold', 'LifeRegeneration', 'BeltIncreasedFlaskChargesGained', 'BeltReducedFlaskChargesUsed', 'BeltIncreasedCharmChargesGained', 'BeltReducedCharmChargesUsed'];
  const wire = { v: 1, m: 'w', b: 'Belts', lv: 82, t: [['Belts/IncreasedLife', 5]], bd: '1', sp: 1, o, fr: 0, wh: 0, n: 'Fine Belt', av: { tier: 9, no: no.map((x) => `Belts/${x}`), also: [], own: {} } };
  return solvedLink(wire);
}
const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('ol.lv .lv-one')];
const lines = (at: Element | null | undefined): string[] =>
  [...(at?.querySelectorAll('ul.mc-mods > li:is(.mc-want, .mc-junk, .mc-low):not(.mc-removed)') ?? [])].map((x) => x.textContent.replace(/^[PS]\d*/, '').replace(/new$/, ''));

describe('from part 1 to part 2', () => {
  it('has one link for any okay mod, and the card it opens holds the item (2026-12-29)', async () => {
    // Part 1 listed all 14 okay prefixes, and 98 of a belt's 138 "Go on" links opened another item's card: part 2 has no name
    // for the okay Fire of an Essence, nor for a prefix by its real name.
    const user = await belt('s');
    // The card of part 1 that holds one okay suffix, the essence's Fire and a prefix.
    act(() => gotoCard({ stage: 0, plan: 0, key: '17:0:1:0:0:2', goal: false }));
    const done = [...cards()[0]!.querySelectorAll<HTMLElement>('li.fl-out')].find((x) => /Go on to part 2/.test(x.textContent))!;
    const picks = within(done).getAllByRole('button').map((x) => x.textContent).filter((x) => !/part 2|\?|%$/.test(x));
    expect(picks).toEqual(['+(80–99) to maximum Life', 'Any okay prefix', 'low maximum Life']);
    // The Life you want, below your tier: the card says it, not "Unwanted prefix" (2026-12-30).
    await user.click(within(done).getByRole('button', { name: 'low maximum Life' }));
    expect(lines(cards()[1]!.querySelector('.fl-from'))).toEqual(['Unwanted: low maximum Life', 'Any okay suffix', 'Any okay suffix', 'Any okay suffix']);
    await user.click(within(done).getByRole('button', { name: 'Any okay prefix' }));
    expect(/no plan drawn from the item/.test(results().textContent)).toBe(false);
    expect(lines(cards()[1]!.querySelector('.fl-from'))).toEqual(['Any okay prefix', 'Any okay suffix', 'Any okay suffix', 'Any okay suffix']);
    // The same with two prefixes on it: both can be okay, and only one was ever taken as one (2026-12-29).
    act(() => gotoCard({ stage: 0, plan: 0, key: '17:0:2:0:0:2', goal: false }));
    const two = [...cards()[0]!.querySelectorAll<HTMLElement>('li.fl-out')].find((x) => /Go on to part 2/.test(x.textContent))!;
    await user.click(within(two).getByRole('button', { name: '2 okay prefixes' }));
    expect(/no plan drawn from the item/.test(results().textContent)).toBe(false);
    expect(lines(cards()[1]!.querySelector('.fl-from'))).toEqual(['Any okay prefix', 'Any okay prefix', 'Any okay suffix', 'Any okay suffix', 'Any okay suffix']);
  }, 300_000);

  it('says so when starting over is cheaper than going on with that item (2026-12-29)', async () => {
    // Prefixes first costs next to nothing, so three unwanted suffixes on the item it made are not worth taking off. The page said
    // only that it had "no plan drawn" from it, over the card of a cleaner item.
    const user = await belt('p');
    act(() => gotoCard({ stage: 0, plan: 0, key: '12:0:0:3:0:2', goal: false }));
    const done = [...cards()[0]!.querySelectorAll<HTMLElement>('li.fl-out')].find((x) => /Go on to part 2/.test(x.textContent))!;
    await user.click(within(done).getByRole('button', { name: 'Go on to part 2' }));
    // Part 2 is solved a second time, now able to start over: the answer that throws the item away may land after the click.
    await waitFor(() => expect(results().textContent.includes('Starting over is cheaper than going on with the item you finished part 1 with.')).toBe(true), { timeout: 200_000 });
    expect(/no plan drawn from the item/.test(results().textContent)).toBe(false);
    // On the card the jump opens too, with the way back: above the ladder alone it was scrolled off the screen (2026-12-30).
    const said = await waitFor(() => { const x = cards()[1]!.querySelector<HTMLElement>('.lv-notyours'); expect(x).not.toBeNull(); return x!; }, { timeout: 60_000 });
    expect(said).toHaveTextContent('Starting over is cheaper than going on with the item you finished part 1 with.');
    await user.click(within(said).getByRole('button', { name: /Start over at 1\.1/ }));
    expect(cards()[0]!.querySelector('.lv-stepno')).toHaveTextContent('1.1');
  }, 300_000);

  it('shows the finished item where part 1 mostly leaves one, and opens it from an item not worth going on with (2026-12-30)', async () => {
    // Every suffix is fine, so part 2 opens on a finished item. It drew no card: "Go on to part 2" went nowhere, under "The first
    // card below is for a better one".
    // Dear Annulment and Chaos Orbs, so that taking bad suffixes off is not worth it.
    engine.prices = { ...frozen, currency: { ...frozen.currency, ...Object.fromEntries(Object.keys(frozen.currency).filter((k) => /annul|chaos/.test(k)).map((k) => [k, 5000])) } };
    const no = ['LocalPhysicalDamageReductionRating', 'MovementVelocity', 'Essence_IncreasedLife', 'Essence_IncreasedMana', 'Essence_DefencesPercent', 'PerfectEssence_MovementVelocity', 'PerfectEssence_EssenceAbyss', 'PerfectEssence_LocalRunicWardPercent'];
    const user = await solvedLink({ v: 1, m: 'w', b: 'Boots_str', lv: 82, t: [], bd: '0.1', sp: 1, o: 'p', fr: 0, wh: 0, n: 'Runemastered Reefsteel Greaves', av: { tier: 9, no: no.map((x) => `/${x}`), also: [], own: {} } });
    const shown = (): string[] => [...cards().at(-1)!.querySelectorAll('.lv-goal .ic-line')].map((x) => x.textContent);
    const okay = [...Array<string>(3).fill('Any okay prefix'), ...Array<string>(3).fill('Any okay suffix')];
    expect(cards()).toHaveLength(2);
    expect(cards()[1]).toHaveTextContent(/^← BackDoneForward →DoneYour finished/);
    expect(shown()).toEqual(okay);
    // Two suffixes it left and part 2 can't use: that card, with why and the way back to the start.
    await user.click(within(results()).getByRole('button', { name: 'Show the whole plan' }));
    const ends = [...document.querySelector('ol.lv')!.querySelectorAll<HTMLElement>('li.fl-out')].filter((x) => /Go on to part 2/.test(x.textContent) && !/removed/.test(x.textContent));
    const done = ends.find((x) => (x.textContent.match(/Suffix, for part 2/g) ?? []).length === 2)!;
    await user.click(within(done).getByRole('button', { name: 'Go on to part 2' }));
    expect(shown()).toEqual(okay);
    expect(cards().at(-1)).toHaveTextContent(/Starting over is cheaper than going on with the item you finished part 1 with/);
    expect(within(cards().at(-1)!).getByRole('button', { name: /↺/ })).toBeInTheDocument();
    // Three it left that are all fine: the finished item, with nothing said against it.
    const three = ends.find((x) => (x.textContent.match(/Suffix, for part 2/g) ?? []).length === 3)!;
    await user.click(within(three).getByRole('button', { name: '3 okay suffixes' }));
    expect(shown()).toHaveLength(6);
    expect(cards().at(-1)).not.toHaveTextContent(/Starting over is cheaper/);
  }, 300_000);
});
