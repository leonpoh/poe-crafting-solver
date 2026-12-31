// A sentence the phrases files translate must reach the page as ONE text node (2026-12-21).
//
// The translated page says each text node on its own (GameTextLayer.tsx `sayText`). JSX writes `Go on to part {n}` as
// two nodes, "Go on to part " and "2", so the phrase "Go on to part {n}" never matched either and the button stayed
// English in all eight languages, though every phrases file translates it ("Weiter zu Teil {n}"). The same held for
// "Start over at {step}", "then about {cost} to finish" and "item {x}". Written as one template string, the node is
// the whole sentence and the phrase finds it.
//
// This reads the page's own sources: a run of JSX text that is the opening words of a phrase with a part that
// varies, followed straight by an `{expression}`, is such a split sentence.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import phrases from '../../data/i18n/phrases/en.json';

const DIRS = ['src/simple', 'src/overlay'];

/** Each phrase with a varying part that opens with fixed words: those words (trimmed) and the phrase. */
const openings = new Map<string, string>();
for (const key of Object.keys(phrases)) {
  if (key.startsWith('@') || !/\{\w+\}/.test(key) || key.startsWith('{')) continue;
  const first = key.split(/\{\w+\}/)[0]!.trim();
  if (/\p{L}/u.test(first)) openings.set(first, key);
}
const exact = new Set(Object.keys(phrases).filter((k) => !/\{\w+\}/.test(k)).map((k) => k.trim()));

/** JSX text runs, in `file`, that stop at an `{expression}` and open a phrase with a varying part. */
function splitSentences(source: string, file: string): string[] {
  const text = source.replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  const out: string[] = [];
  for (const m of text.matchAll(/(?<=[>}])([^<>{}`\n]*\p{L}[^<>{}`\n]*)(?=\{)/gu)) {
    const run = m[1]!.trim();
    if (exact.has(run) || !openings.has(run)) continue;
    const line = text.slice(0, m.index).split('\n').length;
    out.push(`${file}:${line}: "${run} …" (phrase "${openings.get(run)}")`);
  }
  return out;
}

describe('sentences the phrases files translate', () => {
  it('reach the page whole, never split at a varying part', () => {
    const found = DIRS.flatMap((dir) => readdirSync(dir)
      .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
      .flatMap((f) => splitSentences(readFileSync(join(dir, f), 'utf8'), `${dir}/${f}`)));
    expect(found).toEqual([]);
  });

  it('finds a split sentence, and passes one written whole', () => {
    expect(splitSentences('<button>Go on to part {total + 1}</button>', 'x.tsx')).toHaveLength(1);
    expect(splitSentences('<button>{`Go on to part ${total + 1}`}</button>', 'x.tsx')).toEqual([]);
    // Words that are a phrase of their own are said whole as they are ("Step" + "1.2").
    expect(splitSentences('<span>Step {n}</span>', 'x.tsx')).toEqual([]);
  });
});
