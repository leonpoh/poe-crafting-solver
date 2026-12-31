// The sentences a card draws whole, in every language: one cut up by a number or a name stays in English, because
// each piece is looked up alone (GameTextLayer.tsx). Until 2026-12-30 "Fracture here?" read "A Brüchige Sphäre (about".
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { makeTextTranslator, rememberLow, type GameData, type Phrases } from '../lib/gameText.ts';
import { FracturePanel } from './LevelLadder.tsx';
import { LEFT_OUT } from './sharePlan.ts';
import { SocketStep } from './SocketStep.tsx';

const LANGS = ['de', 'fr', 'es', 'pt-BR', 'ru', 'ko', 'ja', 'zh-CN'] as const;
const textsOf = (root: Element): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) { const s = walk.currentNode.nodeValue!.trim(); if (/[a-z]{3}/i.test(s)) out.push(s); }
  return out;
};
/** The texts of `root` a language leaves in English. */
async function left(root: Element): Promise<string[]> {
  const out: string[] = [];
  for (const l of LANGS) {
    const tr = makeTextTranslator((await import(`../../data/i18n/game/${l}.json`)).default as GameData, (await import(`../../data/i18n/phrases/${l}.json`)).default as Phrases);
    for (const s of textsOf(root)) if (tr.say(s) === s) out.push(`${l}: ${s}`);
  }
  return out;
}

describe('a card\'s sentences are said in every language', () => {
  it('"Fracture here?" and what it saves', async () => {
    const slot = (side: 'prefix' | 'suffix') => ({ kind: 'junk' as const, side });
    const { container } = render(<FracturePanel lost={false} rarity="rare" base="Ruby Ring" money={(x) => `${x} div`} named={(w) => w.join(' and ')}
      v={{ orb: 1, saves: 2, asIs: 9, withOrb: 7, locked: (['prefix', 'prefix', 'suffix', 'suffix'] as const).map((s) => ({ slot: slot(s), cost: 6 })) } as unknown as Parameters<typeof FracturePanel>[0]['v']} />);
    expect(container.querySelector('.fx-head')).toHaveTextContent('Fracture here? A Fracturing Orb (about 1 div) locks one of these four mods at random, for good. It saves about 2 div on average.');
    expect(await left(container)).toEqual([]);
  });

  it('a rune\'s card, with its effect', async () => {
    const { container } = render(<SocketStep rune="Serle’s Triumph" base="Striking Quarterstaff" lines={[]} capsBefore={{ prefixes: 3, suffixes: 3 }} capsAfter={{ prefixes: 3, suffixes: 4 }} step={3} />);
    expect(container).toHaveTextContent('Always: the rune goes in, and the item gets “+1 Suffix Modifier allowed”. Then the cards below.');
    // "3.0 · Your item from step 2" is not looked at here.
    expect(await left(container.querySelector('.fl-orb')!)).toEqual([]);
    expect(await left(container.querySelector('.fl-outs')!)).toEqual([]);
  });

  it('the button of a bought item that got the wrong mod locked, and why a saved plan is left out', async () => {
    const { container } = render(<><button type="button">Buy another</button><p>{LEFT_OUT}</p></>);
    expect(await left(container)).toEqual([]);
  });

  // In German the mod's own words end in a verb: "Fügt X bis X physischen Schaden hinzu doppelt" (2026-12-31).
  it('a second copy of a mod, its note in brackets as a low roll\'s', async () => {
    rememberLow('added Physical Damage', 'Adds (17–27) to (30–45) Physical Damage');
    const said = async (l: (typeof LANGS)[number], s: string) => makeTextTranslator((await import(`../../data/i18n/game/${l}.json`)).default as GameData, (await import(`../../data/i18n/phrases/${l}.json`)).default as Phrases).say(s);
    expect(await said('de', 'Junk: second added Physical Damage')).toBe('Ballast: Fügt X bis X physischen Schaden hinzu (doppelt)');
    for (const l of ['de', 'fr', 'es', 'pt-BR', 'ru'] as const) for (const s of ['Junk', 'Unwanted']) expect(await said(l, `${s}: second added Physical Damage`)).toMatch(/ \(\p{L}[^()]*\)$/u);
  });

  // The fixed recipes' lines stayed in English in every language, as did these two lines of an item (2026-12-31).
  it('a fixed recipe line that takes a mod off, and the lines the game data lacks', async () => {
    for (const l of LANGS) {
      const tr = makeTextTranslator((await import(`../../data/i18n/game/${l}.json`)).default as GameData, (await import(`../../data/i18n/phrases/${l}.json`)).default as Phrases);
      for (const s of ['Aims for any mod, to take off later', 'Aims for any prefix, to take off later', 'Aims for any suffix, to take off later', 'Aims for removing that mod', 'Aims for +X to maximum Life and removing that mod (random)', 'Can have 1 additional Crafted Modifier', 'Has 1 Charm Slot'])
        expect(tr.say(s), `${l}: ${s}`).not.toMatch(/\b(?:any|take|off|removing|that|and|random|have|Crafted Modifier|Has|Slot)\b/);
    }
  });
});
