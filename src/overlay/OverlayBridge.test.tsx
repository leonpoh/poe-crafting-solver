import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { MatchStage } from './matchItem.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { RESTART } from '../simple/LevelLadder.tsx';
import type { OverlayStage } from './ownRoute.ts';
import { StartWhite } from '../simple/ladderContext.ts';
import { OVERLAY_COPY, PLAN_GOTO, watchCopies, type PlanGoto } from './overlayEvents.ts';

// THE OVERLAY'S STRIP AND A COPY MADE BEFORE IT SHOWS.
//
// The overlay app hands the page each item the game copies, but only when the clipboard CHANGED (overlay-app/
// clip.cjs): copying the same item again sends nothing. The strip that reads a copy shows only once the plan has loaded,
// so a player who copied their item while the plan was still loading lost that copy, and copying the item again did
// nothing either: the cards stayed on the first card until the next orb. The page now keeps the last copy that came
// while no strip listened, and the strip reads it when it shows.

const matchItem = vi.fn();
vi.mock('./matchItem.ts', () => ({ matchItem: (...a: unknown[]) => matchItem(...a) as unknown }));
const { OverlayBridge } = await import('./OverlayBridge.tsx');

const data = {} as PatchData;
const stages: MatchStage[] = [{ req: { kind: 'item' } as never, plans: [] }];
const ITEM = 'Item Class: Wands\nRarity: Normal\nAcrid Wand\n--------\nItem Level: 82';
const copy = (text: string) => window.dispatchEvent(new CustomEvent(OVERLAY_COPY, { detail: text }));

function gotos(): PlanGoto[] {
  const seen: PlanGoto[] = [];
  window.addEventListener(PLAN_GOTO, (e) => seen.push((e as CustomEvent<PlanGoto>).detail));
  return seen;
}

describe('the overlay strip', () => {
  beforeEach(() => {
    matchItem.mockReset();
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k1', goal: false, sure: true });
    watchCopies();
  });

  it('reads an item copied while the plan was still loading, once it shows', async () => {
    const seen = gotos();
    copy(ITEM);
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    await waitFor(() => expect(screen.getByText('Your item is on this card.')).toBeInTheDocument());
    expect(matchItem).toHaveBeenCalledTimes(1);
    expect(matchItem.mock.calls[0]![2]).toBe(ITEM);
    expect(seen.at(-1)).toMatchObject({ stage: 0, key: 'k1' });
  });

  it('says how tall it is, so a card jumped to lands below it', async () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ov-wait') ? 31 : this.classList.contains('ov-moved') ? 52 : 0;
    });
    try {
      render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
      const said = () => document.documentElement.style.getPropertyValue('--ov-strip');
      expect(said()).toBe('31px');
      copy(ITEM);
      await waitFor(() => expect(said()).toBe('52px'));
    } finally { tall.mockRestore(); }
  });

  it('reads that early copy once: a strip shown again later does not read it a second time', async () => {
    copy(ITEM);
    const first = render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    await waitFor(() => expect(matchItem).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(matchItem).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/press Ctrl\+Alt\+C/)).toBeInTheDocument();
  });

  it('reads a copy made while it shows once, not again as an early copy', async () => {
    const first = render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    copy(ITEM);
    await waitFor(() => expect(matchItem).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(matchItem).toHaveBeenCalledTimes(1);
  });

  it('keeps only the newest of several early copies', async () => {
    copy('Item Class: Rings\nRarity: Rare\nDoom Loop\nSapphire Ring');
    copy(ITEM);
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    await waitFor(() => expect(matchItem).toHaveBeenCalledTimes(1));
    expect(matchItem.mock.calls[0]![2]).toBe(ITEM);
  });

  it('passes the copied text on, and moves again for another roll on the same card (the card draws the rolls)', async () => {
    const seen = gotos();
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    copy(ITEM);
    await waitFor(() => expect(seen).toHaveLength(1));
    copy(`${ITEM}\n+83 to maximum Life`);
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen.map((g) => g.text)).toEqual([ITEM, `${ITEM}\n+83 to maximum Life`]);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  // The player can click a result as well as copy the item. The click moved the cards on, the next orb brought the item back to
  // the state copied last, and the strip said "Your item is on this card" over the card clicked (2026-12-29).
  it('moves the cards back when a copy is the place it last read, as a click may have moved them on', () => {
    const seen = gotos();
    render(<OverlayBridge data={data} stages={stages} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    act(() => { copy(`${ITEM}\n`); });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject({ stage: 0, key: 'k1' });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  // The plan draws no card for an item it gives up. The strip said "Your item is on this card" over whatever card was open:
  // half of all copies of a ring on a base that costs next to nothing (2026-12-29).
  it('says to start over from an item the plan gives up, and goes back to the first card', () => {
    const seen = gotos();
    const node = (key: string, extra: object) => ({ key, rarity: 'magic', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const plan = { nodes: [node('k0', { rarity: 'normal', isStart: true, action: 'Transmute' }), node('k1', { action: START_OVER })], edges: [] };
    const draw = (start: string) => [{ req: { kind: 'item' } as never, plans: [{ ...plan, nodes: plan.nodes.map((n) => (n.isStart ? { ...n, rarity: start } : n)) } as never] }];
    const { unmount } = render(<OverlayBridge data={data} stages={draw('normal')} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Acrid Wand.');
    expect(seen).toMatchObject([{ stage: 0, key: 'k0' }]);
    unmount();
    // An item the player owns: a new base is another craft, so the cards stay.
    render(<OverlayBridge data={data} stages={draw('rare')} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent(/^Starting over is cheaper than fixing this item\.$/);
    expect(seen).toHaveLength(1);
  });

  it('says a wrong mod got locked where that is why the item is given up, as its card does (2026-12-30)', () => {
    const node = (key: string, extra: object) => ({ key, rarity: 'magic', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const locked = { nodes: [node('k0', { rarity: 'rare', isStart: true, action: 'Fracturing Orb' }), node('k1', { action: START_OVER, fracturedJunk: 'suffix' })], edges: [] };
    render(<OverlayBridge data={data} stages={[{ req: { kind: 'item' } as never, plans: [locked as never] }]} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent(/^Another mod got locked\. The plan starts over from here\.$/);
  });

  // Only the first part's cards went back: a later part's stayed on the item given up until the next copy (2026-12-30).
  it('sends every part back to its first card when it says to start over, and Undo still goes back', () => {
    const seen: string[] = [];
    const note = (e: Event) => { seen.push(e.type === PLAN_GOTO ? (e as CustomEvent<PlanGoto>).detail.key : e.type); };
    window.addEventListener(PLAN_GOTO, note); window.addEventListener('plan:restart', note);
    const node = (key: string, extra: object) => ({ key, rarity: 'magic', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const plan = { nodes: [node('k0', { rarity: 'normal', isStart: true, action: 'Transmute' }), node('k1', { action: START_OVER }), node('k2', { action: 'Regal' })], edges: [] };
    const { unmount } = render(<OverlayBridge data={data} stages={[{ req: { kind: 'item' } as never, plans: [plan as never] }]} base="Acrid Wand" />);
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k2', goal: false, sure: true });
    act(() => { copy(ITEM); });
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k1', goal: false, sure: true });
    act(() => { copy(`${ITEM}\n`); });
    expect(seen).toEqual(['k2', 'plan:restart', 'k0']);
    act(() => { screen.getByRole('button', { name: 'Undo' }).click(); });
    expect(seen.at(-1)).toBe('k2');
    unmount();
    window.removeEventListener(PLAN_GOTO, note); window.removeEventListener('plan:restart', note);
  });

  // A wrong orb used in part 2 left an item that still holds all part 1 wants. The strip said "Done: your item has every mod this
  // part wants", and part 2's card stayed on the item before, with an orb to use on it (2026-12-30, a Sapphire).
  it('says an item no card of the next part holds is not in the plan, though it has all the part before wants', () => {
    const seen = gotos();
    const part = (fromEnding?: OverlayStage['fromEnding']): OverlayStage => ({ req: { kind: 'item', targets: [] } as never, plans: [], fromEnding });
    const two = (own: OverlayStage['fromEnding']) => [part(), part(own)];
    matchItem.mockReturnValue({ kind: 'match', stage: 1, plan: 0, key: 'b1', goal: false, sure: true });
    const { rerender } = render(<OverlayBridge data={data} stages={two(() => null)} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    expect(seen).toMatchObject([{ stage: 1, key: 'b1' }]);
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'done', goal: true, sure: true, rest: { jp: 2, js: 1 } });
    act(() => { copy(`${ITEM}\n`); });
    expect(screen.getByRole('status')).toHaveTextContent(/^This item isn't in your plan/);
    expect(seen).toHaveLength(1);
    // Not sure of the item: it says so, and never that the item is off the plan.
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'done', goal: true, sure: false });
    act(() => { copy(`${ITEM}\n\n`); });
    expect(screen.getByRole('status')).not.toHaveTextContent(/isn't in your plan|^Done/);
    // A part never drawn from an item: the part before is done, as it was.
    rerender(<OverlayBridge data={data} stages={two(undefined)} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent(/^Done:/);
  });

  it('says to use the Flux a finished item still needs, not that it has every mod', () => {
    const mods = { mods: new Map([['Belts/Fire', { text: '+#% to Fire Resistance' }], ['Belts/Cold', { text: '+#% to Cold Resistance' }]]) } as unknown as PatchData;
    render(<OverlayBridge data={mods} stages={stages} base="Heavy Belt" />);
    matchItem.mockReturnValueOnce({ kind: 'match', stage: 0, plan: 0, key: 'done', goal: true, sure: true, flux: { name: 'Chilling Flux', held: 'Belts/Fire', wanted: 'Belts/Cold' } });
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent(/^Use a Chilling Flux on your item: it turns its Fire Resistance into Cold Resistance/);
    expect(screen.getByRole('status')).not.toHaveTextContent('every mod');
  });

  // The next part's plan holds the item but starts over from it, so it has no card for it: the strip said "Done", and the next part's
  // first card, another item, told the player which orb to use (2026-12-30, a Two-Stone Ring with every suffix taken).
  it('says to start over from an item that finished a part and that the next part gives up', () => {
    const seen = gotos();
    const node = (key: string, extra: object) => ({ key, rarity: 'rare', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const part = (nodes: object[]): OverlayStage => ({ req: { kind: 'item', targets: [] } as never, plans: [{ nodes, edges: [] } as never] });
    const two = [
      part([node('a0', { rarity: 'normal', isStart: true, action: 'Transmute' }), node('done', { isGoal: true })]),
      part([node('b0', { isStart: true, action: 'Exalt' }), node('b1', { action: START_OVER }), node('b2', { action: 'Annul' })]),
    ];
    const reads = (key: string) => {
      matchItem.mockReturnValueOnce({ kind: 'match', stage: 0, plan: 0, key: 'done', goal: true, sure: true, rest: { jp: 0, js: 3 } })
        .mockReturnValueOnce({ kind: 'match', stage: 1, plan: 0, key, goal: false, sure: true });
    };
    render(<OverlayBridge data={data} stages={two} base="Acrid Wand" />);
    reads('b1');
    act(() => { copy(ITEM); });
    expect(screen.getByRole('status')).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Acrid Wand.');
    expect(seen).toMatchObject([{ stage: 0, key: 'a0' }]);
    // One the next part goes on with is on its card, as before.
    reads('b2');
    act(() => { copy(`${ITEM}\n`); });
    expect(screen.getByRole('status')).toHaveTextContent(/^Done:/);
    expect(seen.slice(1)).toMatchObject([{ stage: 1, key: 'b2' }, { stage: 0, key: 'done' }]);
  });

  // The item is thrown away: the later parts' cards stood on it until the next copy (2026-12-30).
  it('sends every part’s cards back to their first one when the item is given up or a new white base is copied', () => {
    const back = vi.fn();
    window.addEventListener(RESTART, back);
    const node = (key: string, extra: object) => ({ key, rarity: 'magic', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const plan = { nodes: [node('k0', { rarity: 'normal', isStart: true, action: 'Transmute' }), node('k1', { action: START_OVER }), node('k2', { action: 'Regal' })], edges: [] };
    const at = (key: string) => matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key, goal: false, sure: true });
    render(<OverlayBridge data={data} stages={[{ req: { kind: 'item' } as never, plans: [plan as never] }]} base="Acrid Wand" />);
    at('k2'); act(() => { copy(ITEM); });
    expect(back).not.toHaveBeenCalled();
    at('k1'); act(() => { copy(`${ITEM}\n`); });
    expect(back).toHaveBeenCalledTimes(1);
    at('k2'); act(() => { copy(ITEM); });
    at('k0'); act(() => { copy(`${ITEM}\n`); });
    expect(back).toHaveBeenCalledTimes(2);
    // Undo still goes back to the item before.
    act(() => { screen.getByRole('button', { name: 'Undo' }).click(); });
    expect(screen.getByRole('status')).toHaveTextContent('Your item is on this card.');
    window.removeEventListener(RESTART, back);
  });

  // Undo put the item given up back with "Your item is on this card" over another item's card (2026-12-29).
  it('Undo back to an item the plan gives up says to start over again', () => {
    const seen = gotos();
    const node = (key: string, extra: object) => ({ key, rarity: 'magic', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const plan = { nodes: [node('k0', { rarity: 'normal', isStart: true, action: 'Transmute' }), node('k1', { action: START_OVER }), node('k2', { action: 'Regal' })], edges: [] };
    render(<OverlayBridge data={data} stages={[{ req: { kind: 'item' } as never, plans: [plan as never] }]} base="Acrid Wand" />);
    act(() => { copy(ITEM); });
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k2', goal: false, sure: true });
    act(() => { copy(`${ITEM}\n`); });
    expect(screen.getByRole('status')).toHaveTextContent('Your item is on this card.');
    act(() => { screen.getByRole('button', { name: 'Undo' }).click(); });
    expect(screen.getByRole('status')).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Acrid Wand.');
    expect(seen.map((g) => g.key)).toEqual(['k0', 'k2', 'k0']);
  });

  // An owned item the plan gives up: its new white base is another plan, opened by the step cards' button. The strip never said
  // so, and the white base copied next was "not in your plan" (2026-12-29).
  it('goes on to the plan from a new white base once an owned item is given up', () => {
    const node = (key: string, extra: object) => ({ key, rarity: 'rare', present: [], blocked: [], isStart: false, isGoal: false, ...extra });
    const plan = { nodes: [node('k0', { isStart: true, action: 'Chaos' }), node('k1', { action: START_OVER })], edges: [] };
    let opened = 0;
    const strip = () => screen.getByRole('status');
    render(<StartWhite.Provider value={() => { opened++; }}><OverlayBridge data={data} stages={[{ req: { kind: 'item' } as never, plans: [plan as never] }]} base="Acrid Wand" /></StartWhite.Provider>);
    // A white base copied while the plan still works on the owned item: said, with the way there, and nothing is replaced.
    matchItem.mockReturnValue({ kind: 'off', extra: [], white: true });
    act(() => { copy(ITEM); });
    expect(strip()).toHaveTextContent('This plan is for your own item. A new white Acrid Wand has another plan. Start over on a new base');
    expect(opened).toBe(0);
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k1', goal: false, sure: true });
    act(() => { copy(`${ITEM}\n`); });
    expect(strip()).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Acrid Wand. Start over on a new base');
    // The white base it says to take, copied: its plan opens.
    matchItem.mockReturnValue({ kind: 'off', extra: [], white: true });
    act(() => { copy(ITEM); });
    expect(opened).toBe(1);
    expect(strip()).toHaveTextContent(/press Ctrl\+Alt\+C/);
    matchItem.mockReturnValue({ kind: 'match', stage: 0, plan: 0, key: 'k1', goal: false, sure: true });
    act(() => { copy(`${ITEM}\n`); });
    act(() => { screen.getByRole('button', { name: 'Start over on a new base' }).click(); });
    expect(opened).toBe(2);
  });
});
