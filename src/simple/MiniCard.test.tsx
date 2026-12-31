import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { changedLines } from './lineChanges.ts';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { unwantedLine } from './unwantedWords.ts';

const removedLines = (was: readonly MiniLine[], now: readonly MiniLine[]): MiniLine[] => changedLines(was, now).filter((l) => l.removed);
const markAdded = (was: readonly MiniLine[], now: readonly MiniLine[]): MiniLine[] => changedLines(was, now).filter((l) => !l.removed);

const life: MiniLine = { t: '+(80–89) to maximum Life', k: 'want', side: 'prefix', tier: 2 };
const junkP: MiniLine = { t: 'Junk prefix', k: 'junk', side: 'prefix' };
const junkS: MiniLine = { t: 'Junk suffix', k: 'junk', side: 'suffix' };

describe('the step card item', () => {
  it('says "Unwanted" of a low roll on a craft of mods to avoid', () => {
    expect(unwantedLine('Junk: low Cold Resistance')).toBe('Unwanted: low Cold Resistance');
  });

  it('finds what a roll took off, matching junk by side and a wanted mod by its words', () => {
    expect(removedLines([life, junkP, junkS], [life, junkS])).toEqual([{ ...junkP, removed: true }]);
    expect(removedLines([life, junkS, junkS], [life, junkS])).toEqual([{ ...junkS, removed: true }]);
    expect(removedLines([life, junkS], [junkS, junkP])).toEqual([{ ...life, removed: true }]);
    // A Whittling note changes a junk line's words, not the mod: still the same mod.
    expect(removedLines([{ ...junkS, t: 'Junk suffix (lowest level)' }], [junkS])).toEqual([]);
    // A low roll that blocks nothing any more is the same low roll.
    const low: MiniLine = { t: 'Junk: low Cold Resistance', k: 'low', side: 'suffix', blocks: true };
    const free: MiniLine = { ...low, blocks: false };
    expect(removedLines([low], [free])).toEqual([]);
    expect(markAdded([low], [free])).toEqual([free]);
    // An Essence's junk copy of a mod already there is not the junk suffix it replaced.
    const copy: MiniLine = { ...junkS, id: 'fire', spare: 'Fire' };
    expect(removedLines([junkS], [copy])).toEqual([{ ...junkS, removed: true }]);
    expect(markAdded([junkS], [copy])).toEqual([{ ...copy, added: true }]);
    // Nothing comes off a fractured mod.
    expect(removedLines([{ ...junkP, fractured: true }], [])).toEqual([]);
  });

  it('tags a wanted mod with its side and tier, and prints the item level and the slots in use', () => {
    const { container } = render(<MiniCard rarity="rare" base="Bladed Shoes" level={82} caps={{ prefixes: 3, suffixes: 3 }}
      lines={[life, { ...junkP, removed: true }, junkS]} />);
    const tags = [...container.querySelectorAll('.mc-tag')].map((x) => x.textContent);
    expect(tags).toEqual(['P2', 'P', 'S']);
    // The line a roll took off is drawn, struck through, and not counted in the slots.
    expect(container.querySelector('.mc-facts')?.textContent).toBe('Item level 82 · Prefixes 1 of 3 · Suffixes 1 of 3');
    expect(container.querySelector('.mc-removed del')?.textContent).toBe('Junk prefix');
    // A Magic item holds one of each.
    const magic = render(<MiniCard rarity="magic" base="Bladed Shoes" caps={{ prefixes: 3, suffixes: 3 }} lines={[life]} />);
    expect(magic.container.querySelector('.mc-facts')?.textContent).toBe('Prefixes 1 of 1 · Suffixes 0 of 1');
  });

  // A Diamond with Potent Liquid Contempt's mod and one prefix read "Prefixes 1 of 2": it has room for two more (2026-12-29).
  it('counts the slot a "+1 Prefix Modifier allowed" opens', () => {
    const facts = (l: Partial<MiniLine>, caps = { prefixes: 2, suffixes: 2 }) => render(<MiniCard rarity="rare" base="Diamond" caps={caps}
      lines={[junkP, { t: '+1 Prefix Modifier allowed (crafted)', mark: ' (crafted)' as const, k: 'junk', side: 'suffix', crafted: true, fractured: true, ...l }]} />)
      .container.querySelector('.mc-facts')?.textContent;
    expect(facts({})).toBe('Prefixes 1 of 3 · Suffixes 1 of 2');
    // One the item was held with is in the caps already.
    expect(facts({ locked: true }, { prefixes: 3, suffixes: 2 })).toBe('Prefixes 1 of 3 · Suffixes 1 of 2');
  });
});
