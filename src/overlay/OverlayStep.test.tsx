import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { OverlayStep, changedLines, tileWords, toneOf } from './OverlayStep.tsx';
import { makeTextTranslator, type GameData } from '../lib/gameText.ts';
import fr from '../../data/i18n/game/fr.json';
import frPhrases from '../../data/i18n/phrases/fr.json';
import { lowLine } from '../simple/lowRoll.ts';
import type { MiniLine } from '../simple/MiniCard.tsx';

// THE IN-GAME OVERLAY'S SMALL STEP CARD (the maintainer's design, 2026-12-14). The player uses the orb in game and
// clicks the result they got; each result tile shows only what the roll changed and says at a glance whether it is
// what they want.

const want = (t: string, extra: Partial<MiniLine> = {}): MiniLine => ({ t, k: 'want', side: 'prefix', ...extra });
const junk = (t: string, extra: Partial<MiniLine> = {}): MiniLine => ({ t, k: 'junk', side: 'suffix', ...extra });

describe('a result tile in the overlay', () => {
  it('shows only what the roll changed, or the whole item when nothing changed', () => {
    const kept = want('+30% to Fire Resistance');
    const added = junk('Junk suffix', { added: true });
    const gone = want('+20 to Life', { removed: true });
    expect(changedLines([kept, added, gone])).toEqual([added, gone]);
    expect(changedLines([kept])).toEqual([kept]);
  });

  it('reads a result as wanted, junk, done, start over or neither', () => {
    expect(toneOf('progress', false, [want('Speed', { added: true })])).toBe('wanted');
    expect(toneOf('same', false, [junk('Junk suffix', { added: true })])).toBe('junk');
    expect(toneOf('done', false, [want('Speed', { added: true })])).toBe('done');
    expect(toneOf('restart', true, [want('Speed', { added: true })])).toBe('over');
    // A mod another step aims for is not junk to the player, and a roll that only took a mod off is neither.
    expect(toneOf('same', false, [junk('Prefix, for part 2', { added: true, later: true })])).toBe('plain');
    expect(toneOf('setback', false, [want('Speed', { removed: true })])).toBe('plain');
  });

  it('moves on when the player clicks the result they got', () => {
    const go = vi.fn();
    render(<OverlayStep num="1.2" use="Exalted Orb" from={<span>my boots</span>} orb={<span>orb</span>} outs={[
      { key: 'a', pct: '60%', p: 0.6, tone: 'junk', label: 'Rare', card: <span>Junk suffix</span>, words: 'Junk suffix', act: go },
      { key: 'b', pct: '40%', p: 0.4, tone: 'wanted', label: 'Rare', card: <span>Speed</span>, words: 'Speed' },
    ]} />);
    expect(screen.getByText('Step 1.2')).toBeTruthy();
    expect(screen.getByText('Exalted Orb')).toBeTruthy();
    expect(screen.getByText('Click the result you got')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got this: 60%, Junk suffix' }));
    expect(go).toHaveBeenCalledTimes(1);
    // A result with nowhere to go (use the same orb again) has no button.
    expect(screen.queryByRole('button', { name: /Got this: 40%/ })).toBeNull();
    expect(screen.getByText('Wanted')).toBeTruthy();
  });

  // Read by its words, "low" ran to the end of the list: French said the junk suffix beside a low roll was the low one (2026-12-31).
  it('says which mod is the low one to a screen reader in every language', () => {
    render(<OverlayStep num="1.2" use="Exalted Orb" from={null} orb={null} outs={[{ key: 'a', pct: '3.8%', p: 0.038, tone: 'junk', label: 'Rare', card: null, words: tileWords([junk(lowLine({}, '+(25–27) to Intelligence', (w) => w[0]!)), junk('Junk suffix')]), act: () => {} }]} />);
    const label = screen.getByRole('button').getAttribute('aria-label')!;
    expect(label).toBe('Got this: 3.8%, Junk: low Intelligence, Junk suffix');
    expect(makeTextTranslator(fr as unknown as GameData, frPhrases).say(label)).toMatch(/^Obtenu : 3.8%, Inutile : .*Intelligence \(faible\), Suffixe inutile$/);
  });

  it('names the group of each result once, before its first tile', () => {
    const out = (key: string, group: string) => ({ key, group, pct: '30%', p: 0.3, tone: 'plain' as const, label: 'Rare', card: <span>{key}</span>, words: key });
    render(<OverlayStep num="1.2" use="Chaos Orb" from={null} orb={null} outs={[out('a', 'Shown'), out('b', 'Else'), out('c', 'Else')]} />);
    const list = screen.getByText('Shown').closest('ul, ol')!;
    expect([...list.children].map((li) => (li.className.includes('ov-group') ? `# ${li.textContent}` : 'tile'))).toEqual(['# Shown', 'tile', '# Else', 'tile', 'tile']);
  });
});
