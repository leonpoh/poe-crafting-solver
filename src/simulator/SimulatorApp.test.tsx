// The crafting simulator page in jsdom: clicks change the item and the list of clicks, Undo and Redo move through
// them, a blocked orb says why, stars give the chance of a wanted mod, a bone offers three and keeps one, and the
// planner links carry the item.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup } from '@testing-library/react';
import { SimulatorPage } from './SimulatorApp.tsx';
import { click, whiteSim } from './sim.ts';
import { encodeSim, SIM_PARAM } from './simShare.ts';
import { shippedEngine } from '../test/simplePage.tsx';
import { decodeCraft, linkedPayload } from '../simple/share.ts';

const engine = shippedEngine();

function useButton(): HTMLElement {
  return screen.getByRole('button', { name: /^(Use|Can't use) .*\(key F\)$/ });
}
const clicks = (): HTMLElement[] => within(screen.getByRole('region', { name: 'Currency' })).queryAllByRole('button', { name: /^Go back to after click/ });
const tile = (short: string): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${short}`) });

describe('the crafting simulator page', () => {
  beforeEach(() => { window.history.replaceState(null, '', '/simulator/'); });

  it('opens on a white Stellar Amulet with Transmute picked, and a click makes it Magic', () => {
    render(<SimulatorPage engine={engine} />);
    expect(screen.getByRole('heading', { level: 1, name: 'PoE2 crafting simulator' })).toBeInTheDocument();
    expect(screen.getByText('Stellar Amulet', { selector: 'b' })).toBeInTheDocument();
    expect(screen.getByText('No modifiers yet.')).toBeInTheDocument();
    expect(useButton()).toHaveAccessibleName(/^Use Orb of Transmutation/);
    fireEvent.click(useButton());
    expect(clicks()).toHaveLength(1);
    expect(screen.queryByText('No modifiers yet.')).toBeNull();
    expect(screen.getByText(/^Orb of Transmutation$/, { selector: '.sim-said b' })).toBeInTheDocument();
    // The next orb is picked from the item's shape, but the player's pick stays; Augment is now the hint.
    expect(screen.getByText(/Next: Augment adds another modifier/)).toBeInTheDocument();
  });

  it('a blocked orb says why, offers the right one, and F does nothing', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Exalt'));
    expect(useButton()).toHaveAccessibleName(/^Can't use Exalted Orb/);
    expect(screen.getAllByText('Exalted Orbs work on Rare items only.').length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: 'f' });
    expect(clicks()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pick Orb of Transmutation instead' }));
    expect(useButton()).toHaveAccessibleName(/^Use Orb of Transmutation/);
  });

  it('F uses, Q undoes, E redoes, R resets; a click in the list goes back to it', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Alchemy'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.click(tile('Exalt'));
    fireEvent.keyDown(window, { key: 'f' });
    expect(clicks()).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'q' });
    expect(screen.getByText(/Exalt adds a modifier \(this item would have 5 of 6\)/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByText(/this item would have 6 of 6/)).toBeInTheDocument();
    fireEvent.click(clicks()[0]!);
    expect(screen.getByText(/this item would have 5 of 6/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByText('No modifiers yet.')).toBeInTheDocument();
    expect(clicks()).toHaveLength(0);
  });

  it('never offers an orb "instead" that can\'t be used either', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.change(screen.getByLabelText(/^Item level/), { target: { value: '45' } });
    fireEvent.click(tile('Alchemy'));
    fireEvent.click(useButton());
    fireEvent.click(screen.getByRole('tab', { name: 'Perfect' }));
    fireEvent.click(tile('Chaos'));
    expect(useButton()).toHaveAccessibleName(/^Can't use Perfect Chaos Orb/);
    expect(screen.queryByRole('button', { name: /instead$/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Regular' }));
    fireEvent.click(tile('Regal'));
    expect(screen.getByRole('button', { name: 'Pick Exalted Orb instead' })).toBeInTheDocument();
  });

  const spentLines = (): string[] => [...document.querySelectorAll('.sim-spent-list li')].map((x) => x.textContent.trim());
  it('the spent list gives an omen its own line and price, and the orb its own', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Alchemy'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.click(tile('Exalt'));
    // Greater Exaltation: whatever Alchemy rolled, a side has room for it.
    fireEvent.change(screen.getByLabelText(/^Omen/), { target: { value: 'greater' } });
    fireEvent.keyDown(window, { key: 'f' });
    // The tile's own price for an Exalted Orb.
    const orb = tile('Exalt').querySelector('.sim-tp')!.textContent;
    expect(spentLines()).toContain(`1× Exalted Orb: ${orb}`);
    expect(spentLines().some((x) => /^1× Omen of Greater Exaltation: /.test(x))).toBe(true);
  });

  it('the panel says what the picked omen does, and what a Perfect Essence adds before it can be used', () => {
    render(<SimulatorPage engine={engine} />);
    const panel = (): string => document.querySelector('.sim-tip')!.textContent;
    fireEvent.click(tile('Chaos'));
    expect(panel()).toContain('Removes a random modifier');
    fireEvent.change(screen.getByLabelText(/^Omen/), { target: { value: 'whittling' } });
    expect(panel()).toContain('Removes the lowest-level modifier from a Rare item, then adds one.');
    const pick = screen.getByLabelText(/^Essence/);
    fireEvent.change(pick, { target: { value: within(pick).getByRole('option', { name: 'Perfect Essence of the Infinite (Dexterity)' }).getAttribute('value') } });
    expect(useButton()).toHaveAccessibleName(/^Can't use/);
    expect(panel()).toContain('Adds this suffix: (7–10)% increased Dexterity');
  });

  it('a bone used from the phone bar shows its offers, and the bar goes to them', () => {
    const scroll = vi.fn();
    // jsdom has no scrollIntoView of its own.
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true });
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 1500, bottom: 1700 } as DOMRect);
    try {
      render(<SimulatorPage engine={engine} />);
      fireEvent.click(tile('Alchemy'));
      fireEvent.click(screen.getByRole('button', { name: 'Use Alchemy' }));
      fireEvent.change(screen.getByLabelText(/^Bone/), { target: { value: 'preserved' } });
      expect(scroll).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Use it' }));
      expect(scroll).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Pick one of the 3' }));
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(scroll.mock.contexts[1]).toHaveClass('sim-offers');
    } finally { Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); box.mockRestore(); }
  });

  it('a link that can\'t be read says so, until the first click', () => {
    window.history.replaceState(null, '', `/simulator/?${SIM_PARAM}=broken`);
    render(<SimulatorPage engine={engine} />);
    expect(screen.getByText('This link could not be read, so here is a new item.')).toBeInTheDocument();
    fireEvent.click(useButton());
    expect(screen.queryByText(/This link could not be read/)).toBeNull();
    cleanup();
    window.history.replaceState(null, '', '/simulator/');
    render(<SimulatorPage engine={engine} />);
    expect(screen.queryByText(/This link could not be read/)).toBeNull();
  });

  const said = (): string => document.querySelector('.sim-said')!.textContent;

  // Reset emptied the item and the list with no way back, one key from Redo (2026-12-29).
  it('Undo after a Reset brings the craft back, and Redo the fresh item', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Alchemy'));
    fireEvent.keyDown(window, { key: 'f' });
    const before = said();
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.keyDown(window, { key: 'r' });
    expect(clicks()).toHaveLength(0);
    fireEvent.click(tile('Transmute'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.keyDown(window, { key: 'q' });
    fireEvent.keyDown(window, { key: 'q' });
    expect(clicks()).toHaveLength(1);
    expect(said()).toBe(before);
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByText('No modifiers yet.')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'e' });
    expect(said()).toMatch(/^Orb of Transmutation/);
  });

  it('Undo after a new item level brings back the craft and its starred modifiers', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(within(screen.getByRole('region', { name: 'Next click' })).getAllByRole('button', { name: /^Star / })[0]!);
    fireEvent.click(tile('Alchemy'));
    fireEvent.keyDown(window, { key: 'f' });
    const before = said();
    fireEvent.change(screen.getByLabelText(/^Item level/), { target: { value: '81' } });
    expect(clicks()).toHaveLength(0);
    expect(screen.queryByText(/Wanted on item:/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Undo' })[0]!);
    expect(said()).toBe(before);
    expect(screen.getByLabelText(/^Item level/)).toHaveValue('82');
    expect(screen.getByText(/Wanted on item:/)).toBeInTheDocument();
  });

  it('F works right after an omen is picked with the mouse; a box worked from the keyboard keeps the focus', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Alchemy'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.click(tile('Exalt'));
    const omen = screen.getByLabelText(/^Omen/);
    omen.focus();
    fireEvent.keyDown(omen, { key: 'ArrowDown' });
    fireEvent.change(omen, { target: { value: 'dextral' } });
    expect(document.activeElement).toBe(omen);
    fireEvent.pointerDown(omen);
    fireEvent.change(omen, { target: { value: 'greater' } });
    fireEvent.keyDown(document.activeElement!, { key: 'f' });
    expect(clicks()).toHaveLength(2);
  });

  it('starring modifiers shows the chance the next click gives one, and links to the planner with them', () => {
    render(<SimulatorPage engine={engine} />);
    const odds = screen.getByRole('region', { name: 'Next click' });
    const stars = within(odds).getAllByRole('button', { name: /^Star / });
    fireEvent.click(stars[0]!);
    fireEvent.click(stars[1]!);
    expect(within(odds).getByText(/chance this click gives a starred modifier \(2 starred\)/)).toBeInTheDocument();
    expect(screen.getByText(/Wanted on item:/)).toHaveTextContent('0 of 2');
    const white = screen.getByRole('link', { name: 'From a white base' });
    const craft = decodeCraft(linkedPayload(new URL(white.getAttribute('href')!).search)!, engine.data)!.craft;
    expect(craft.startMode).toBe('white');
    expect(craft.targets).toHaveLength(2);
    expect(craft.baseName).toBe('Stellar Amulet');
  });

  // Both links left the base price empty, which the planner counts as a FREE base (so the plan threw bases away and
  // read far too cheap), and set the other slots to "Must stay empty", which nobody on the simulator had asked for.
  it('both planner links open with the prices and slots the planner itself starts with', () => {
    render(<SimulatorPage engine={engine} />);
    const odds = screen.getByRole('region', { name: 'Next click' });
    fireEvent.click(within(odds).getAllByRole('button', { name: /^Star / })[0]!);
    fireEvent.click(useButton());
    for (const name of ['From a white base', 'Plan it from this item']) {
      const href = screen.getByRole('link', { name }).getAttribute('href')!;
      const craft = decodeCraft(linkedPayload(new URL(href).search)!, engine.data)!.craft;
      expect({ baseDiv: craft.baseDiv, spare: craft.spare }, name).toEqual({ baseDiv: '1', spare: true });
    }
  });

  it('a bone shows three offers; the one kept goes on as desecrated, and a second bone is refused', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(tile('Alchemy'));
    fireEvent.click(useButton());
    fireEvent.change(screen.getByLabelText(/^Bone/), { target: { value: 'preserved' } });
    expect(useButton()).toHaveAccessibleName(/^Use Preserved Collarbone/);
    fireEvent.click(useButton());
    const group = screen.getByRole('group', { name: 'Pick one of the three offers' });
    const offers = within(group).getAllByRole('button', { name: /^(Prefix|Suffix) / });
    expect(offers).toHaveLength(3);
    act(() => { fireEvent.click(offers[0]!); });
    expect(clicks()).toHaveLength(2);
    expect(screen.getByText(/kept .* \(desecrated\)/, { selector: '.sim-said' })).toBeInTheDocument();
    expect(useButton()).toHaveAccessibleName(/^Can't use Preserved Collarbone/);
    expect(screen.getAllByText('The item already holds a desecrated modifier: one per item.').length).toBeGreaterThan(0);
  });

  // The three offers belong to the bone and omen that opened them. Both used to be read again at the click that kept
  // one, so an orb or omen picked in between was written down as what the bone was used with, and "Reroll" went dead
  // (another orb picked) or drew under an omen nobody had paid for (another bone omen picked).
  describe('with a bone\'s three offers open', () => {
    /** The item panel's, and the phone bar's. */
    const undoButtons = (): HTMLElement[] => screen.getAllByRole('button', { name: 'Undo' });
    const omenBox = (): HTMLElement => screen.getByLabelText(/^Omen/);
    const offersOpen = (omen: string): HTMLElement => {
      render(<SimulatorPage engine={engine} />);
      // Transmute then Regal: a Rare item with two modifiers, so both sides always have room for the bone's offers.
      fireEvent.keyDown(window, { key: 'f' });
      fireEvent.click(tile('Regal'));
      fireEvent.keyDown(window, { key: 'f' });
      fireEvent.change(screen.getByLabelText(/^Bone/), { target: { value: 'preserved' } });
      fireEvent.change(omenBox(), { target: { value: omen } });
      fireEvent.keyDown(window, { key: 'f' });
      return screen.getByRole('group', { name: 'Pick one of the three offers' });
    };
    const keepFirst = (group: HTMLElement): string => {
      fireEvent.click(within(group).getAllByRole('button', { name: /^(Prefix|Suffix) / })[0]!);
      return clicks()[2]!.textContent;
    };

    it('the click is written down with the omen it was used with, whatever is picked meanwhile', () => {
      const group = offersOpen('boss:liege');
      fireEvent.click(tile('Exalt'));
      fireEvent.change(omenBox(), { target: { value: 'sinistral' } });
      expect(keepFirst(group)).toContain('Preserved Collarbone + Omen of the Liege:');
    });

    it('"Reroll" still works after another orb is picked, and the Omen of Abyssal Echoes is then written down', () => {
      const group = offersOpen('echoes');
      fireEvent.click(tile('Exalt'));
      const reroll = within(group).getByRole('button', { name: /^Reroll the three/ });
      fireEvent.click(reroll);
      expect(reroll).not.toBeInTheDocument();
      expect(keepFirst(group)).toContain('Preserved Collarbone + Omen of Abyssal Echoes:');
    });

    it('"Reroll" draws under the omen the bone was used with, not one picked since', () => {
      const group = offersOpen('echoes');
      fireEvent.change(omenBox(), { target: { value: 'sinistral' } });
      // Every draw at its highest: the last candidate of the pool the bone draws on, a suffix unless only prefixes are offered.
      const random = vi.spyOn(Math, 'random').mockReturnValue(1 - 1e-9);
      try { fireEvent.click(within(group).getByRole('button', { name: /^Reroll the three/ })); } finally { random.mockRestore(); }
      expect(within(group).queryAllByRole('button', { name: /^Suffix / }).length).toBeGreaterThan(0);
    });

    it('an Omen of Abyssal Echoes that rerolled nothing is neither charged nor written down', () => {
      const line = keepFirst(offersOpen('echoes'));
      expect(line).toContain('Preserved Collarbone:');
      expect(line).not.toContain('Echoes');
    });

    // The bone is the last thing the player used, but it is only written down once an offer is kept: Undo stepped the
    // list back all the same, so it took away the Regal before the bone too.
    it('Undo takes back the bone alone, by button and by key', () => {
      for (const undo of [
        () => fireEvent.click(undoButtons()[0]!),
        () => fireEvent.keyDown(window, { key: 'q' }),
      ]) {
        const group = offersOpen('none');
        undo();
        expect(group).not.toBeInTheDocument();
        expect(clicks()[1]).toHaveClass('now');
        expect(screen.getByText('Regal Orb', { selector: '.sim-said b' })).toBeInTheDocument();
        // With no offers left to close, Undo steps back a click as ever.
        undo();
        expect(clicks()[0]).toHaveClass('now');
        cleanup();
      }
    });

    it('Undo can be pressed on a shared item whose first click is the bone', () => {
      const base = [...engine.data.bases.values()].find((b) => b.bases?.includes('Stellar Amulet'))!;
      const rare = click(engine.data, whiteSim(base, 'Stellar Amulet', 82), { kind: 'alchemy' }, () => 0.5)!.item;
      window.history.replaceState(null, '', `/simulator/?${SIM_PARAM}=${encodeSim(rare)}`);
      render(<SimulatorPage engine={engine} />);
      fireEvent.change(screen.getByLabelText(/^Bone/), { target: { value: 'preserved' } });
      for (const b of undoButtons()) expect(b).toBeDisabled();
      fireEvent.keyDown(window, { key: 'f' });
      const group = screen.getByRole('group', { name: 'Pick one of the three offers' });
      for (const b of undoButtons()) expect(b).toBeEnabled();
      fireEvent.click(undoButtons()[1]!);
      expect(group).not.toBeInTheDocument();
      expect(clicks()).toHaveLength(0);
    });
  });

  it('an essence turns a Magic item Rare with its modifier', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(useButton());
    const pick = screen.getByLabelText(/^Essence/);
    const body = within(pick).getByRole('option', { name: 'Greater Essence of the Body' });
    fireEvent.change(pick, { target: { value: body.getAttribute('value') } });
    expect(useButton()).toHaveAccessibleName(/^Use Greater Essence of the Body/);
    fireEvent.click(useButton());
    expect(screen.getByText(/Next: Exalt adds a modifier/)).toBeInTheDocument();
  });

  it('changing the base starts a new white item on it', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(useButton());
    fireEvent.click(screen.getByRole('button', { name: 'Change base' }));
    const picker = screen.getByRole('region', { name: 'Pick a base' });
    fireEvent.change(within(picker).getByLabelText(/Search/), { target: { value: 'Ruby Ring' } });
    fireEvent.click(within(picker).getByRole('button', { name: /^Ruby Ring/ }));
    expect(screen.getByText('Ruby Ring', { selector: 'b' })).toBeInTheDocument();
    expect(screen.getByText('No modifiers yet.')).toBeInTheDocument();
    expect(clicks()).toHaveLength(0);
  });
});

describe('the odds list', () => {
  beforeEach(() => { window.history.replaceState(null, '', '/simulator/'); });

  it('a side says its share of the rolls only while all its modifiers show', () => {
    render(<SimulatorPage engine={engine} />);
    const odds = screen.getByRole('region', { name: 'Next click' });
    expect(within(odds).getByText(/^Prefixes · \d+% of rolls$/)).toBeInTheDocument();
    fireEvent.click(within(odds).getByRole('button', { name: 'Defences' }));
    expect(within(odds).getByText('Prefixes')).toBeInTheDocument();
    fireEvent.click(within(odds).getByRole('button', { name: 'All' }));
    fireEvent.change(within(odds).getByLabelText('Find a modifier'), { target: { value: 'mana' } });
    expect(within(odds).queryByText(/of rolls/)).toBeNull();
  });

  it('the base picker lists every base of a kind', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change base' }));
    const picker = screen.getByRole('region', { name: 'Pick a base' });
    fireEvent.change(within(picker).getByLabelText(/Item kind/), { target: { value: 'Body Armours' } });
    const names = new Set([...engine.data.bases.values()].filter((b) => b.category === 'Body_Armours').flatMap((b) => b.bases ?? []));
    expect(names.size).toBeGreaterThan(120);
    expect(picker.querySelectorAll('li')).toHaveLength(names.size);
  });

  // A side's list stops at 14 rows; "Show all" used to appear only past 28 rows in all, so on a white Garment
  // (10 prefixes, 16 suffixes a Transmute can roll) two suffixes were cut off with no way to see them.
  it('a side cut short offers "Show all", which lists every modifier the click can roll', () => {
    render(<SimulatorPage engine={engine} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change base' }));
    const picker = screen.getByRole('region', { name: 'Pick a base' });
    fireEvent.change(within(picker).getByLabelText(/Search/), { target: { value: 'Garment' } });
    fireEvent.click(within(picker).getByRole('button', { name: /^Garment/ }));
    const odds = screen.getByRole('region', { name: 'Next click' });
    const suffixes = (): HTMLElement[] => within(within(odds).getByText(/^Suffixes/).closest('.sim-group') as HTMLElement).getAllByRole('button', { name: /^Star / });
    expect(suffixes()).toHaveLength(14);
    fireEvent.click(within(odds).getByRole('button', { name: /^Show all \d+$/ }));
    expect(suffixes()).toHaveLength(16);
  });
});
