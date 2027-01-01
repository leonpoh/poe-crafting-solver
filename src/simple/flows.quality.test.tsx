// The item's quality on the page (qualityPlan.ts, QualityStep.tsx): the "Quality you want" box, the step before the mods,
// the numbers with it on, and the link that carries it. On real solves, drawn in jsdom.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup, within, waitFor } from '@testing-library/react';
import { withPrices, openSimple, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';
import { SHARE_PARAM, decodeCraft, encodeCraft, type SharedCraft } from './share.ts';
import { raiseRange } from './raised.ts';
import { listMods } from '../lib/engine.ts';

const engine = withPrices({ whetstone: 2, 'catalyst:flesh': 17, vaal_catalysing_infuser: 700 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 400_000;
const ring: SharedCraft = {
  startMode: 'white', baseId: 'Rings', baseName: 'Breach Ring', level: 82, startText: '', targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 1 }],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
};
/** No Omen of Catalysing Exaltation: its plan raises the quality itself, and says so (Q3b). */
const noOmen = { ...ring, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 6 }] };
const open = (c: SharedCraft): Promise<User> => openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft(c)}` });
const box = (): HTMLInputElement => within(screen.getByTestId('quality-box')).getByRole('textbox');
const need = (): HTMLElement => screen.getByTestId('quality-box');
const type = async (user: User, n: string): Promise<void> => { await user.clear(box()); await user.type(box(), n); };
const target = (): HTMLElement => document.querySelector<HTMLElement>('.s-targetgrid figure')!;

describe('the quality box', () => {
  it('Q1 — a Breach Ring: 40% by default, two ways past it, both for 70%, and no further', async () => {
    const errors = pageErrors();
    const user = await open(ring);
    expect(box().placeholder).toBe('40');
    expect(need()).toHaveTextContent(/Needs Flesh Catalyst only.*limit is 40%/);
    expect(target()).toHaveTextContent('Quality (Life Modifiers): +40%');
    expect(target()).toHaveTextContent('+(168–194) to maximum Life');
    expect(target()).toHaveTextContent('120–139 before quality');

    await type(user, '50');
    expect(need()).toHaveTextContent(/Two ways to go past 40%/);
    expect(within(need()).getByRole('radio', { name: /Vaal Catalysing Infuser/ })).toBeChecked();
    await type(user, '60');
    expect(need()).toHaveTextContent(/60% needs the Essence of the Breach mod/);
    await user.click(within(need()).getByRole('button', { name: 'Add the mod' }));
    // The essence's mod joins the wanted ones and raises the limit.
    expect(target()).toHaveTextContent('+20% to Maximum Quality');
    expect(target()).toHaveTextContent('Quality (Life Modifiers): +60%');
    await type(user, '70');
    expect(need()).toHaveTextContent(/Vaal Catalysing Infuser \(can corrupt the item\).*finished item at 60%/);
    await type(user, '75');
    expect(need()).toHaveTextContent(/75% isn’t possible. The most this item can reach is 70%/);
    await user.click(within(need()).getByRole('button', { name: 'Use 70%' }));
    expect(box().value).toBe('70');
    expect(errors).toEqual([]);
  }, T);

  it('Q2 — the wanted mods read with the quality on, and without it once the tick is off', async () => {
    const user = await open({ ...ring, baseName: 'Ruby Ring', targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }, { modId: 'Rings/FireResistance', tierDisplay: 1 }] });
    const row = (): HTMLElement => document.querySelector<HTMLElement>('.s-targets')!;
    expect(row()).toHaveTextContent(/Shows as \d+–\d+ with quality/);
    expect(row()).toHaveTextContent(/Life quality doesn’t change this mod/);
    await user.click(screen.getByRole('checkbox', { name: /Count 20% Life quality/ }));
    expect(row()).not.toHaveTextContent(/with quality/);
  }, T);
});

describe('the quality step', () => {
  it('Q3 — comes before the mods, is in the cost, and a new quality re-counts it without a new search', async () => {
    const errors = pageErrors();
    const user = await open(noOmen);
    await answered();
    await settled();
    const step = within(results()).getByTestId('quality-first');
    expect(step).toHaveTextContent('First: raise the base to 40% quality');
    expect(step).toHaveTextContent(/Buy about 2\d × Flesh Catalyst on the Currency Exchange/);
    expect(step).toHaveTextContent(/an estimate/);
    const stage = results().querySelector('.s-stage') ?? results().querySelectorAll('section')[3]!;
    expect(step.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(results()).toHaveTextContent(/Quality[\d.,]+ (div|ex)about 2\d × Flesh Catalyst/);
    const full = results().querySelector('.s-headline-cost')!.textContent;

    await type(user, '0');
    expect(within(results()).queryByTestId('quality-first')).toBeNull();
    expect(results()).not.toHaveTextContent(/× Flesh CatalystWhole craft/);
    expect(results().querySelector('.s-headline-cost')!.textContent).not.toBe(full);
    expect(results().querySelector('.s-stale-note')).toBeNull();

    await type(user, '50');
    expect(within(results()).getByTestId('quality-first')).toHaveTextContent('raise the base to 40% quality');
    expect(within(results()).getByTestId('quality-infuser')).toHaveTextContent(/50% isn’t guaranteed/);
    expect(errors).toEqual([]);
  }, T);

  it('Q3b — a plan that uses an Omen of Catalysing Exaltation raises the base for it, and fills the finished ring', async () => {
    await open(ring);
    await answered();
    await settled();
    const step = within(results()).getByTestId('quality-first');
    expect(within(step).getByTestId('quality-omen')).toHaveTextContent(/Omen of Catalysing Exaltation/);
    expect(within(results()).getByTestId('quality-rest')).toHaveTextContent(/used the quality up. Raise it to 40% once more/);
  }, T);

  it('Q3c — what the craft really lands as counts the quality, as the item asked for does', async () => {
    await open({ ...noOmen, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 5 }] });
    await answered();
    await settled();
    await waitFor(() => expect(results().querySelectorAll('.s-lk-pair > div')).toHaveLength(2), { timeout: 60_000 });
    const [asked, typical] = [...results().querySelectorAll('.s-lk-pair > div')].map((e) => e.textContent ?? '');
    expect(asked).toMatch(/Quality \(Life Modifiers\): \+40%/);
    expect(asked).toContain('+56 or more to maximum Life');
    expect(typical).toMatch(/Quality \(Life Modifiers\): \+40%/);
    // The lowest roll of the tier it lands, 40% higher: never a plain tier's own range.
    const range = /\+\((\d+–\d+)\)/.exec(typical!)![1]!;
    const life = listMods(engine.data, 'Rings').prefixes.find((m) => m.id === 'Rings/IncreasedLife')!;
    expect(life.tiers.map((x) => raiseRange(x.range, 40))).toContain(range);
    expect(life.tiers.map((x) => x.range)).not.toContain(range);
  }, T);

  it('Q4 — a bow: Whetstones, and its damage before and after', async () => {
    await open({ ...ring, baseId: 'Bows', baseName: 'Warmonger Bow', targets: [{ modId: 'Bows/LocalAccuracyRating', tierDisplay: 5 }] });
    await answered();
    await settled();
    const step = within(results()).getByTestId('quality-first');
    expect(step).toHaveTextContent("Blacksmith's Whetstone");
    expect(step).toHaveTextContent('56–84');
    expect(step).toHaveTextContent('67–101');
  }, T);
});

describe('a link with a quality', () => {
  it('Q5 — carries it, reads an older link without one, and holds a made-up one to three digits', () => {
    const read = (c: SharedCraft) => decodeCraft(encodeCraft(c), engine.data)?.craft.quality;
    expect(read({ ...ring, quality: 60 })).toBe(60);
    expect(read(ring)).toBeUndefined();
    expect(read({ ...ring, quality: 1e9 })).toBe(999);
    expect(read({ ...ring, quality: -5 })).toBe(0);
  });
});
