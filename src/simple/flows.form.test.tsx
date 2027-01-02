// The craft form's flows, once browser tests (e2e/scenarios.spec.ts S01–S12, S39, S42, S44, S46, S47, S67, S68), now
// drawn in jsdom: where you start, the item you want, and what the page says before anything is worked out.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within, fireEvent } from '@testing-library/react';
import {
  shippedEngine, openSimple, want, pickBase, holdItem, searchBox, findButton, findIt, answered, settled, pageErrors, HELD_RING,
} from '../test/simplePage.tsx';
import en from '../../data/i18n/en.json';

const EN = en as Record<string, string>;

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const targets = (): HTMLTableElement | null => document.querySelector('table.s-targets');

describe('where you start and what you want', () => {
  it('S01 — base search: a known name is offered, an unknown one says so', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    const base = screen.getByRole('combobox', { name: 'Base, by its in-game name' });
    await user.clear(base);
    await user.type(base, 'Sapphire');
    expect((await screen.findAllByRole('option', { name: /Sapphire Ring/ })).length).toBeGreaterThan(0);
    await user.clear(base);
    await user.type(base, 'zzzz not a base');
    expect(await screen.findByText('No base by that name.')).toBeInTheDocument();
    expect(errors).toEqual([]);
  });

  it("S02 — the item level box moves the base card's item level", async () => {
    const user = await openSimple();
    const level = screen.getByRole('textbox', { name: 'Item level' });
    await user.clear(level);
    await user.type(level, '65');
    await waitFor(() => expect(screen.getAllByRole('figure')[0]).toHaveTextContent('Item level 65'));
  });

  it('S03 — pasted lines no mod matches are named as left out, and nothing breaks', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.type(screen.getByPlaceholderText(/Paste the item you want/), 'hello, this is not an item');
    await user.click(screen.getByRole('button', { name: 'Read these mods' }));
    await waitFor(() => expect(screen.getAllByRole('note').some((n) => /Not read, so left out: hello/.test(n.textContent ?? ''))).toBe(true));
    expect(errors).toEqual([]);
  });

  it('S04 — pasting the item you want fills in its mods as targets', async () => {
    const user = await openSimple();
    const box = screen.getByPlaceholderText(/Paste the item you want/);
    await user.click(box);
    await user.paste(HELD_RING);
    await user.click(screen.getByRole('button', { name: 'Read these mods' }));
    await waitFor(() => expect(targets()).toHaveTextContent(/Fire Resistance/));
  });

  it('S05 — with no wanted mod the button waits and says what is missing', async () => {
    await openSimple();
    expect(findButton()).toBeDisabled();
    expect(screen.getByText('Add at least one mod you want in part 2 first.')).toBeInTheDocument();
  });

  it('S06 — a wanted mod can be removed, and its tier changed', async () => {
    const user = await openSimple();
    await want(user, 'movement speed');
    await want(user, 'maximum life');
    const rows = () => targets()!.querySelectorAll('tbody tr');
    await waitFor(() => expect(rows()).toHaveLength(2));
    const tier = targets()!.querySelector('select')!;
    expect(tier.options.length).toBeGreaterThan(1);
    await user.selectOptions(tier, tier.options[tier.options.length - 1]!);
    await user.click(targets()!.querySelector<HTMLElement>('.s-x')!);
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('S10 — "Try an example" fills in a craft', async () => {
    const user = await openSimple();
    // It picks one at random, and one of them (the Movement Speed boots) solves for longer than this test's limit on a
    // slow machine; the caster wand is the first (EXAMPLES[0]).
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    await user.click(screen.getByRole('button', { name: 'Try an example' }));
    await waitFor(() => expect(targets()).not.toBeNull());
  });

  it('S11 — a broken share link opens the planner, not a blank page', async () => {
    const errors = pageErrors();
    await openSimple({ url: '/simple.html?s=not-a-real-link!!' });
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(errors).toEqual([]);
  });

  it('S12 — the footer\'s "Report a bug" button opens #bug-reports on Discord and copies the craft with its link', async () => {
    const user = await openSimple();
    await want(user, 'movement speed');
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const footer = document.querySelector<HTMLElement>('footer')!;
    const report = within(footer).getByRole('link', { name: 'Report a bug' });
    expect(report.getAttribute('href')).toMatch(/^https:\/\/discord\.gg\/\w+$/);
    expect(report).toHaveAttribute('target', '_blank');
    report.addEventListener('click', (e) => e.preventDefault()); // jsdom: no new tab
    await user.click(report);
    await waitFor(() => expect(within(footer).getByRole('status')).toHaveTextContent('Your craft is copied'));
    const copied = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(copied).toMatch(/Movement/);
    expect(copied).toMatch(/Craft link: http\S*\?\w=\S+/);
  });

  it('S39 — the item box counts the slots it has and draws the open ones', async () => {
    const user = await openSimple();
    const white = document.querySelector('.s-cardwrap .ic')!;
    expect(white).toHaveTextContent('Prefixes 0 of 3 · Suffixes 0 of 3');
    expect(white.querySelectorAll('.ic-open')).toHaveLength(6);
    await want(user, 'movement speed');
    await waitFor(() => {
      const box = [...document.querySelectorAll('.ic')].find((b) => /Movement Speed/.test(b.textContent ?? ''));
      expect(box).toHaveTextContent(/Prefixes 1 of 3 · Suffixes 0 of 3/);
    });
  });

  it("S42 — a rune ticked for the item you want seats in a socket on its picture, drawn with the game's filled-socket picture", async () => {
    const user = await openSimple();
    await want(user, 'movement speed');
    const target = () => [...document.querySelectorAll('.ic')].find((b) => /Movement Speed/.test(b.textContent ?? ''))!;
    await waitFor(() => expect(target()).toBeTruthy());
    expect(target().querySelectorAll('.ic-sock')).toHaveLength(0);
    await user.click(screen.getByLabelText(/Serle/));
    await waitFor(() => expect(target().querySelectorAll('.ic-sock')).toHaveLength(1));
    expect(target().querySelector('.ic-sock img')!.getAttribute('src')).toMatch(/\/sockets\/WarpedRuneSocketFilledSpecial\.png$/);
    expect(target().querySelector('.ic-sock')).toHaveClass('fx-new');
    expect(target().querySelector('.ic-rune')).toHaveTextContent('Serle');
    // The effect plays once, then the mark goes.
    await waitFor(() => expect(target().querySelector('.ic-sock')).not.toHaveClass('fx-new'), { timeout: 3000 });
  });

  it("S44 — a weapon's item boxes show its own numbers: the white base exact, the target from its lowest to its highest rolls", async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await pickBase(user, 'Striking Quarterstaff');
    const white = () => document.querySelector('.s-cardwrap .ic')!;
    await waitFor(() => expect(white()).toHaveTextContent('Striking Quarterstaff'));
    const stats = white().querySelector('.ic-stats')!;
    expect(stats).toHaveTextContent('Physical Damage:');
    expect(stats).toHaveTextContent('Attacks per Second:');
    expect(stats).toHaveTextContent('Physical DPS:');
    expect(white().querySelector('.ic-stats-note')).toHaveTextContent('20% quality');
    await want(user, 'increased Physical Damage');
    await waitFor(() => {
      const target = [...document.querySelectorAll('.ic')].find((b) => /Your target/.test(b.textContent ?? ''))!;
      expect(target.querySelector('.ic-stats')).toHaveTextContent('Physical DPS:');
      expect(target.querySelector('.ic-stats-note')).toHaveTextContent('lowest roll to its highest');
    });
    // A ring has no such numbers.
    await pickBase(user, 'Gold Ring');
    await waitFor(() => expect(white()).toHaveTextContent('Gold Ring'));
    expect(white().querySelector('.ic-stats')).toBeNull();
    expect(errors).toEqual([]);
  });

  it('S47 — the 1.0 swords, daggers and traps are found by name', async () => {
    const user = await openSimple();
    const base = screen.getByRole('combobox', { name: /Base, by its in-game name/ });
    for (const name of ['Cinquedea', 'Clay Trap', 'Arming Longsword', 'Broadsword']) {
      await user.clear(base);
      await user.type(base, name);
      expect((await screen.findAllByRole('option', { name: new RegExp(name) })).length).toBeGreaterThan(0);
    }
  });

  it('S67 — Genesis Tree rings: the caster ring offers % increased Spell Damage under its note; a plain ring does not', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await pickBase(user, 'Unset Ring', /Unset Ring.*Genesis Tree caster/);
    await waitFor(() => expect(screen.getAllByRole('note').some((n) => /Only a ring grown on the Genesis Tree with its caster nodes/.test(n.textContent ?? ''))).toBe(true));
    await user.clear(searchBox()!);
    await user.type(searchBox()!, 'increased Spell Damage');
    await waitFor(() => expect([...document.querySelectorAll('.s-pickrow')]
      .some((r) => /increased Spell Damage/.test(r.textContent ?? '') && !/Full Energy Shield/.test(r.textContent ?? ''))).toBe(true));
    // The plain ring: no note, and Spell Damage only as the desecrated "while on Full Energy Shield".
    const base = screen.getByRole('combobox', { name: /Base, by its in-game name/ });
    await user.clear(base);
    await user.type(base, 'Unset Ring');
    await user.click((await screen.findAllByRole('option', { name: /Unset Ring/ })).find((o) => !/Genesis/.test(o.textContent ?? ''))!);
    await waitFor(() => expect(screen.queryAllByRole('note').filter((n) => /Genesis Tree/.test(n.textContent ?? ''))).toHaveLength(0));
    await user.clear(searchBox()!);
    await user.type(searchBox()!, 'increased Spell Damage');
    await waitFor(() => expect([...document.querySelectorAll('.s-pickrow')]
      .filter((r) => !/Full Energy Shield|Collarbone/.test(r.textContent ?? ''))).toHaveLength(0));
    expect(errors).toEqual([]);
  });

  it('S67b — Genesis Tree belts: the minion belt\'s note says belt, not ring', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await pickBase(user, 'Long Belt', /Long Belt.*Genesis Tree minion/);
    await waitFor(() => expect(screen.getAllByRole('note').some((n) => /Only a belt grown on the Genesis Tree with its minion nodes/.test(n.textContent ?? ''))).toBe(true));
    expect(screen.getAllByRole('note').some((n) => /\bring\b/.test(n.textContent ?? ''))).toBe(false);
    expect(errors).toEqual([]);
  });

  it('S68 — a held Magic dagger: the target box shows the held base, not the base picked before', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.click(screen.getAllByRole('button', { name: /Browse pictures/i })[0]!);
    const cats = document.querySelector<HTMLElement>('.s-basegrid-cats')!;
    await user.click(within(cats).getByRole('button', { name: /^Daggers?$/ }));
    await user.click(document.querySelector<HTMLElement>('button[aria-label^="Bloodletting Dagger"]')!);
    await want(user, 'dexterity');
    await holdItem(user, 'Item Class: Daggers\nRarity: Magic\nGlinting Engraved Knife of the Lynx\n--------\nItem Level: 82\n--------\n+25 to Dexterity');
    const boxes = () => [...document.querySelectorAll('figure')];
    await waitFor(() => expect(boxes().filter((b) => /Engraved Knife/.test(b.textContent ?? ''))).toHaveLength(2));
    expect(boxes().filter((b) => /Bloodletting Dagger/.test(b.textContent ?? ''))).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it('S46 — with no overlay installer published, the step cards offer no download', async () => {
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await findIt(user);
    await answered();
    await settled();
    await new Promise((r) => setTimeout(r, 500));
    expect(document.querySelector('.s-alttab')).toBeNull();
  }, 300_000);
});

describe('picking a base again', () => {
  const life = () => targets()?.textContent ?? '';

  it('the same base, or another of its family, keeps the mods', async () => {
    const user = await openSimple();
    await pickBase(user, 'Ruby Ring');
    await want(user, 'maximum life');
    expect(life()).toMatch(/maximum Life/);
    await pickBase(user, 'Ruby Ring');
    expect(life()).toMatch(/maximum Life/);
    await pickBase(user, 'Sapphire Ring');
    expect(life()).toMatch(/maximum Life/);
    expect([...document.querySelectorAll('.ic')].at(-1)).toHaveTextContent('Sapphire Ring');
  });

  it('another kind of base keeps the mods and runes it can have, and names what it left out', async () => {
    const user = await openSimple();
    await want(user, 'movement speed');
    await want(user, 'fire resistance', /\+?X% to Fire Resistance/);
    await user.click(screen.getByLabelText(/Uhtred/));
    await pickBase(user, 'Ruby Ring');
    expect(life()).toMatch(/Fire Resistance/);
    expect(life()).not.toMatch(/Movement Speed/);
    const note = screen.getByText(/^Left out, because this base/);
    expect(note).toHaveTextContent(/Movement Speed · Uhtred/);
    // Gone with the next base, or a press.
    await pickBase(user, 'Gold Amulet');
    expect(life()).toMatch(/Fire Resistance/);
    expect(screen.queryByText(/^Left out, because/)).toBeNull();
  });

  it('after an example, the extra options go back to what they were, a reload in between or not', async () => {
    const on = (name: RegExp) => within(screen.getByRole('radiogroup', { name })).getAllByRole('radio')[1];
    const fracture = () => on(/Fracturing Orb and Forgemarks/);
    const whittle = () => on(/Omen of Whittling/);
    const user = await openSimple();
    expect(fracture()).not.toBeChecked();
    await user.click(whittle()!);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try an example' }));
    expect(fracture()).toBeChecked();
    // Reloaded before the example is worked out (minutes in jsdom), as the page keeps it.
    cleanup();
    const again = await openSimple({ keepStorage: true });
    expect(fracture()).toBeChecked();
    await pickBase(again, 'Ruby Ring');
    expect(fracture()).not.toBeChecked();
    expect(whittle()).toBeChecked();
    // Set by the player since: theirs, whatever base comes next.
    await again.click(fracture()!);
    await pickBase(again, 'Bladed Shoes');
    expect(fracture()).toBeChecked();
  });
});

describe('Find waits for what it needs, and says so', () => {
  it('an item you already have: off until it is read, however many mods are picked', async () => {
    const user = await openSimple();
    await want(user, 'maximum life');
    expect(findButton()).toBeEnabled();
    await user.click(screen.getByRole('tab', { name: 'An item with mods' }));
    expect(findButton()).toBeDisabled();
    expect(findButton()).toHaveAccessibleDescription('Add the mods on your item in part 1, or paste it.');
    const box = screen.getByPlaceholderText(/^Paste it from the game/);
    await user.click(box);
    await user.paste('not an item at all');
    expect(findButton()).toBeDisabled();
    expect(findButton()).toHaveAccessibleDescription(/couldn’t be read/);
    await user.clear(box);
    await user.paste(HELD_RING);
    await waitFor(() => expect(findButton()).toBeEnabled());
  });

  it('a tier the item level can\'t roll is refused beside the mods, before anything is worked out', async () => {
    const user = await openSimple();
    await want(user, 'maximum life');
    const level = screen.getByRole('textbox', { name: 'Item level' });
    await user.clear(level);
    await user.type(level, '5');
    const why = await screen.findByRole('alert');
    expect(document.getElementById('plan-want')).toContainElement(why);
    expect(why).toHaveTextContent(/maximum Life.* needs item level \d+, and this item is level 5/);
    expect(findButton()).toBeDisabled();
    expect(findButton()).toHaveAccessibleDescription(/reason is in part 2/);
    await user.clear(level);
    await user.type(level, '82');
    await waitFor(() => expect(findButton()).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

it('the price boxes take a currency, and say when what is typed is no price', async () => {
  const user = await openSimple();
  const base = screen.getByRole('textbox', { name: 'A new base costs' });
  await user.clear(base);
  await user.type(base, 'twenty');
  expect(base).toHaveAccessibleDescription(EN['buy.bad']!);
  await user.clear(base);
  await user.type(base, '20');
  expect(base).not.toHaveAccessibleDescription();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Currency of the base price' }), 'exalt');
  // Kept so by the page, a reload included.
  cleanup();
  await openSimple({ keepStorage: true });
  expect(screen.getByRole('textbox', { name: 'A new base costs' })).toHaveValue('20');
  expect(screen.getByRole('combobox', { name: 'Currency of the base price' })).toHaveValue('exalt');
});

it('when the search ends, the page goes to the answer below the form', async () => {
  const user = await openSimple();
  await want(user, 'movement speed');
  const went: string[] = [];
  Element.prototype.scrollIntoView = function (this: Element) { went.push(this.id); };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, this.id === 'plan-result' ? 3000 : 0, 0, 0);
  });
  await findIt(user);
  await answered();
  await settled();
  expect(went.filter((id) => id === 'plan-result')).toHaveLength(1);
});
