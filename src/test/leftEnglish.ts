// The words a language leaves in English, over every sentence real cards make (the rule a list of examples can't keep: a sentence nobody
// thought of was the one a player read half in English, 2026-12-31). `cardSentences` with no page drawn, `textsOf` from a drawn one.
import { readFileSync } from 'node:fs';
import { EN, LANGS } from '../lib/i18n.ts';
import { makeTextTranslator, type GameData, type Phrases, type TextTranslator } from '../lib/gameText.ts';
import { sayStart } from '../simple/GameTextLayer.tsx';
import type { ReadCard } from './readCards.ts';

/** Words only an English sentence has. */
const ENGLISH = /(?<!\p{L})(the|and|or|to|removed|removes|lands?|your|you|modifier level|with|random|low|blocks|this|is|are|at|it|until|shows?|keep|go|over|white|million|Damage|Resistance|maximum|increased|unwanted|locks|of|for)(?!\p{L})/iu;
/** Words in it that another language has too: Portuguese "se for", "item". */
const THEIRS: Readonly<Record<string, RegExp>> = { 'pt-BR': /(?<!\p{L})(?:for|item)(?!\p{L})/giu };
/** An amount of a currency, by the short name players everywhere write. */
const AMOUNT = /^[\d.,≈ ]*(?:ex|div|chaos)$/;
/** Names the game's own files have no word for in some language. A bone on the Mark is said by a sentence of its own, so only Chinese says its name. */
const NO_NAME = /Bloodvial of Eldra|Mark of the Abyssal Lord/g;

const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const read = (path: string): unknown => JSON.parse(readFileSync(`data/i18n/${path}.json`, 'utf8'));
const others = LANGS.map((l) => l.code).filter((l) => l !== 'en');
const made = new Map<string, TextTranslator>();
/** The mod lines the game's own file for a language gives in English ("#% more Spell Damage" on a French client): said as the game says them. */
const same = new Map<string, readonly RegExp[]>();
const asTheGame = (l: string): readonly RegExp[] => same.get(l) ?? same.set(l, Object.entries((read(`game/${l}`) as GameData).mods).filter(([en, to]) => to.toLowerCase() === en && ENGLISH.test(to))
  .sort(([a], [b]) => b.length - a.length).map(([, to]) => new RegExp(to.split('#').map(esc).join('[-+\\dX.()–]+'), 'gi'))).get(l)!;
const saying = (l: string): TextTranslator => made.get(l) ?? made.set(l, makeTextTranslator(read(`game/${l}`) as GameData, read(`phrases/${l}`) as Phrases)).get(l)!;
/** The page's own words, which it says by their key and not from the English (src/lib/i18n.ts). */
let keyed: Set<string> | undefined, holes: RegExp[] | undefined;
const byKey = (s: string): boolean => {
  const all = Object.values(EN);
  // One drawn with a tag in it (`rich`) is a text either side of the tag.
  keyed ??= new Set([...all, ...all.flatMap((v) => v.split(/\{\w+\}/).map((x) => x.trim()).filter((x) => x.split(' ').length > 3))]);
  holes ??= all.filter((v) => /\{\w+\}/.test(v) && v.replace(/\{\w+\}/g, '').trim().length > 3)
    .map((v) => new RegExp(`^${v.split(/\{\w+\}/).map(esc).join('.*')}$`, 's'));
  return keyed.has(s) || holes.some((h) => h.test(s));
};

/** "de: <the English> → <what the page says>" for every sentence a language leaves a word of in English. */
export function leftEnglish(sentences: Iterable<string>): string[] {
  const out: string[] = [], all = [...sentences].filter((s) => /\p{L}{3}/u.test(s) && !AMOUNT.test(s) && !byKey(s));
  for (const l of others) for (const s of all) {
    const said = sayStart(saying(l), s), words = THEIRS[l] ? said.replace(THEIRS[l], '') : said;
    if (said !== s && !ENGLISH.test(words)) continue;
    const rest = asTheGame(l).reduce((t, x) => t.replace(x, ''), words.replace(NO_NAME, ''));
    if (ENGLISH.test(rest) || (said === s && /\p{L}{3}/u.test(rest))) out.push(`${l}: ${s} → ${said}`);
  }
  return out;
}

/** Every sentence of `cards`: headings, moves, what each result did, and the lines of its item. One of each but for its numbers. */
export function cardSentences(cards: Iterable<ReadCard>): Set<string> {
  const seen = new Map<string, string>();
  const add = (s: string | undefined): void => { if (s) { const k = s.replace(/\d+(?:\.\d+)?/g, '1'); if (!seen.has(k)) seen.set(k, s); } };
  for (const { step, card, head } of cards) {
    add(head.heading); add(step.use);
    for (const r of card.results) { add(r.what); add(card.said(r)); for (const l of card.diffOf(card.outcome(r), r, r.did)) add(l.t); }
  }
  return new Set(seen.values());
}

/** The texts drawn under `root`, but what is marked not to be said again (GameTextLayer.tsx). */
export function textsOf(root: Element): string[] {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), out: string[] = [];
  while (walk.nextNode()) { const n = walk.currentNode, s = n.nodeValue!.trim(); if (/\p{L}/u.test(s) && !n.parentElement?.closest('[translate=no],[data-said]')) out.push(s); }
  return out;
}
