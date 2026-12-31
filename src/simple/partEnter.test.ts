import { describe, it, expect } from 'vitest';
import type { MiniLine } from './MiniCard.tsx';
import { asNamed, asOkay, goalOf, lessTwins, sameItem } from './partEnter.ts';

const want = (t: string, side: 'prefix' | 'suffix', o: Partial<MiniLine> = {}): MiniLine => ({ t, ...(t.endsWith(' (essence)') ? { mark: ' (essence)' as const } : {}), k: 'want', side, ...o });
const junk = (side: 'prefix' | 'suffix', o: Partial<MiniLine> = {}): MiniLine => ({ t: `Junk ${side}`, k: 'junk', side, ...o });

describe('the next part\'s card for the item the last part finished (sameItem)', () => {
  it('matches the same wanted mods and as many other mods a side', () => {
    expect(sameItem([want('Fire', 'suffix'), junk('prefix')], [want('Fire', 'suffix'), junk('prefix')])).toBe(true);
    expect(sameItem([want('Fire', 'suffix'), junk('prefix')], [want('Fire', 'suffix')])).toBe(false);
  });

  // Found by e2e S59 (2026-12-10): a step 1 ending with a plain junk prefix opened step 2's card whose junk prefix was
  // desecrated, an item the player never held (its Desecration still to spend, the card's already spent).
  it('never takes a desecrated or fractured mod for a plain one', () => {
    expect(sameItem([want('Fire', 'suffix'), junk('prefix')], [want('Fire', 'suffix'), junk('prefix', { desecrated: true })])).toBe(false);
    expect(sameItem([want('Fire', 'suffix'), junk('prefix')], [want('Fire', 'suffix'), junk('prefix', { fractured: true })])).toBe(false);
    expect(sameItem([want('Fire', 'suffix')], [want('Fire', 'suffix', { fractured: true })])).toBe(false);
    expect(sameItem([want('Fire', 'suffix', { desecrated: true })], [want('Fire', 'suffix', { desecrated: true })])).toBe(true);
  });

  // A finished item (a Flux turns its Cold) opened the card of one with a low Lightning Resistance, which no Flux finishes (2026-12-29).
  it('never takes plain junk for a low roll the card names, but a low roll may be plain junk on the card', () => {
    const low = (t: string): MiniLine => ({ t: `Junk: low ${t} (blocks yours)`, k: 'low', side: 'suffix' });
    const cold = want('Cold', 'suffix');
    expect(sameItem([cold, junk('suffix'), junk('suffix')], [cold, low('Lightning'), junk('suffix')])).toBe(false);
    expect(sameItem([cold, low('Fire'), junk('suffix')], [cold, low('Lightning'), junk('suffix')])).toBe(false);
    expect(sameItem([cold, low('Lightning'), junk('suffix')], [cold, low('Lightning'), junk('suffix')])).toBe(true);
    expect(sameItem([cold, low('Lightning')], [cold, low('Lightning'), low('Lightning')])).toBe(false);
    expect(sameItem([cold, low('Lightning'), junk('suffix')], [cold, junk('suffix'), junk('suffix')])).toBe(true);
  });
});

describe('where an item no card draws goes', () => {
  const want = (t: string, side: 'prefix' | 'suffix') => ({ t, ...(t.endsWith(' (essence)') ? { mark: ' (essence)' as const } : {}), k: 'want' as const, side });
  const item = { from: 0, level: 2, rarity: 'rare' as const, lines: [want('+(31–35)% to Fire Resistance (essence)', 'suffix'), want('+(31–35)% to Cold Resistance', 'suffix')] };
  it('counts an "any 1 of" group once: both resistances and no Life is not the finished item (2026-12-29)', () => {
    const group = (t: string) => (/^\+\(31–35\)% to (Fire|Cold) Resistance$/.test(t) ? { slot: 1, need: 1 } : undefined);
    expect(goalOf(item, 2, group)).toBe(2);
    expect(goalOf({ ...item, lines: [...item.lines, want('+(80–99) to maximum Life', 'prefix')] }, 2, group)).toBe('done');
    // Mods of no group each count.
    expect(goalOf(item, 2)).toBe('done');
  });

  it('counts a mod an essence made beside its rolled twin once: two Fire and a Cold are not three wanted mods (2026-12-29)', () => {
    const fire = '+(31–35)% to Fire Resistance', cold = want('+(31–35)% to Cold Resistance', 'suffix'), speed = want('30% increased Movement Speed', 'prefix');
    const lines = [want(fire, 'suffix'), want(`${fire} (essence)`, 'suffix'), cold];
    const goal = [speed, want(fire, 'suffix'), cold];
    expect(goalOf({ ...item, lines }, 3)).toBe('done');
    expect(goalOf({ ...item, lines: lessTwins(lines, goal) }, 3)).toBe(3);
    expect(lessTwins(lines, goal).map((l) => l.k)).toEqual(['want', 'junk', 'want']);
    // Wanted twice, or the essence's alone: as it was.
    expect(lessTwins(lines, [...goal, want(`${fire} (essence)`, 'suffix')])).toEqual(lines);
    expect(lessTwins(lines.slice(1), goal)).toEqual(lines.slice(1));
  });
});

// A fracture-first ring (Life and Fire) whose roll ended with both a rolled Fire and an Essence's opened part 2's "Your
// finished Ruby Ring, 2 of 2 wanted mods" with no Life on it (2026-12-29).
describe('an item with a rolled copy of a wanted mod and an Essence\'s (lessTwins)', () => {
  const fire = '+(26–30)% to Fire Resistance';
  const both = [want(fire, 'suffix'), want(`${fire} (essence)`, 'suffix')];
  it('counts the mod once, the other copy plain junk on its side, as the next part is solved', () => {
    expect(goalOf({ from: 0, level: 2, rarity: 'rare', lines: lessTwins(both, [want(fire, 'suffix')]) }, 2)).toBe(2);
    expect(sameItem(lessTwins(both, [want(fire, 'suffix')]), [want(fire, 'suffix'), junk('suffix')])).toBe(true);
  });
  it('leaves an Essence\'s mod alone when no rolled copy is on the item', () => {
    const one = [want(`${fire} (essence)`, 'suffix'), want(fire, 'suffix', { removed: true })];
    expect(lessTwins(one, [want(fire, 'suffix')])).toEqual(one);
  });
});

describe('asNamed', () => {
  const all = ['F', 'L'], twins = new Map([['F', all], ['L', all]]);
  const name = (ls: MiniLine[]) => asNamed(ls, twins, (w) => `30% ${w}`, (w) => w.flatMap((x) => twins.get(x) ?? [x]).map((x) => `30% ${x}`).join(' or ')).map((l) => l.t);
  const want = (t: string): MiniLine => ({ t, ...(t.endsWith(' (essence)') ? { mark: ' (essence)' as const } : {}), k: 'want', side: 'suffix' });
  it('names a mod the next part keeps with another as that part\'s cards do, unless both are on (2026-12-29)', () => {
    expect(name([want('30% L'), want('30% C')])).toEqual(['30% F or 30% L', '30% C']);
    expect(name([want('30% L'), want('30% F')])).toEqual(['30% L', '30% F']);
    // An essence's copy is on too: a finished item was said to lack it, and opened a card with another orb to use (2026-12-30).
    expect(name([want('30% F (essence)'), want('30% L')])).toEqual(['30% F (essence)', '30% L']);
    expect(name([{ t: 'Junk suffix', k: 'junk', side: 'suffix' }])).toEqual(['Junk suffix']);
  });
});

it('an okay Essence\'s mod is any okay mod to a part that has no name for it (2026-12-29)', () => {
  const fire: MiniLine = { t: '+(6–10)% to Fire Resistance (essence)', mark: ' (essence)' as const, k: 'want', side: 'suffix', tier: 'essence' };
  const okay: MiniLine = { t: 'Any okay suffix', k: 'want', side: 'suffix' };
  expect(asOkay([fire, okay], [okay])).toEqual([okay, okay]);
  // A part whose cards name the Fire Resistance, or a craft with no okay mods.
  expect(asOkay([fire], [okay, { ...okay, t: '+(26–30)% to Fire Resistance' }])).toEqual([fire]);
  expect(asOkay([fire], [])).toEqual([fire]);
});
