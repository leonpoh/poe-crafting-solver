// Says the page's English game text and planner sentences in the player's language (src/lib/gameText.ts), on the
// page as drawn: each text node, and the `title`, `aria-label`, `placeholder` and `alt` of each element.
//
// WHY ON THE DRAWN PAGE. The planner builds its step sentences in English and reads them back (words.ts,
// LevelLadder.tsx test their own words to pick a card's layout), and game names reach the page from a hundred places.
// Saying them at the last moment keeps every one of those readers on the English the planner wrote.
//
// WHY THIS IS SAFE WITH REACT. Only a text node's VALUE changes, never the node: React keeps the nodes it made and, when
// its words change, writes the new English into the same node, which this layer then says again before the frame is
// painted (a MutationObserver runs before the browser draws). What broke React under Chrome's own translation
// (installTranslateGuard) was nodes being swapped out. Each node keeps its English here, so a change of language says
// the English again, and English puts it back.
//
// Not touched: anything inside `translate="no"` (the language picker), form fields, code, and the player's own words.
import { useEffect, useState } from 'react';
import { isMade, makeTextTranslator, setCurrentText, SAME, type Phrases, type TextTranslator } from '../lib/gameText.ts';
import type { Lang } from '../lib/i18n.ts';
import { makeItemReader, setItemReader, type ItemGameData } from '../lib/itemTextLang.ts';
import { useI18n } from './I18n.tsx';

type Json<T> = () => Promise<{ default: T }>;
/** The game's wording per language, and Traditional Chinese for reading items copied in it (it has no page). */
export const GAME_LOADERS: Partial<Record<Lang | 'zh-TW', Json<ItemGameData>>> = {
  'zh-CN': () => import('../../data/i18n/game/zh-CN.json'),
  'zh-TW': () => import('../../data/i18n/game/zh-TW.json'),
  ko: () => import('../../data/i18n/game/ko.json'),
  ru: () => import('../../data/i18n/game/ru.json'),
  'pt-BR': () => import('../../data/i18n/game/pt-BR.json'),
  de: () => import('../../data/i18n/game/de.json'),
  fr: () => import('../../data/i18n/game/fr.json'),
  es: () => import('../../data/i18n/game/es.json'),
  ja: () => import('../../data/i18n/game/ja.json'),
};
export const PHRASE_LOADERS: Partial<Record<Lang, Json<Phrases>>> = {
  ko: () => import('../../data/i18n/phrases/ko.json'),
  ru: () => import('../../data/i18n/phrases/ru.json'),
  'pt-BR': () => import('../../data/i18n/phrases/pt-BR.json'),
  de: () => import('../../data/i18n/phrases/de.json'),
  'zh-CN': () => import('../../data/i18n/phrases/zh-CN.json'),
  fr: () => import('../../data/i18n/phrases/fr.json'),
  es: () => import('../../data/i18n/phrases/es.json'),
  ja: () => import('../../data/i18n/phrases/ja.json'),
};

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE', 'OPTION', 'NOSCRIPT']);

/** A node's English and what this layer last wrote there. */
interface Kept { en: string; out: string }
/** Every node and attribute this layer has said, for the whole visit: a change of language starts from their English. */
const KEPT = { texts: new Map<Text, Kept>(), attrs: new Map<Element, Map<string, Kept>>() };
/** Past this many kept nodes (or elements), the ones the page dropped are forgotten. */
const KEEP_LIMIT = 20000;

/** How many text nodes and elements the layer keeps (tests). */
export function keptCounts(): { texts: number; attrs: number } {
  return { texts: KEPT.texts.size, attrs: KEPT.attrs.size };
}

/** Whether a node sits where nothing is said again. */
function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute('translate') === 'no' || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

/**
 * `s` in the language. The step cards start a result's words with a capital ("The Fracturing Orb locks an unwanted suffix"),
 * which the phrases files write as the planner does, in small letters: said that way when it has no wording of its own.
 */
export function sayStart(tr: TextTranslator, s: string): string {
  const small = s.replace(/^(\s*)(\p{Lu})(?=\p{Ll}|\s)/u, (_, w: string, c: string) => w + c.toLowerCase());
  const upper = (t: string): string => t.replace(/^(\s*)(\p{Ll})/u, (_, w: string, c: string) => w + c.toUpperCase());
  // Built from its parts in small letters: with its capital it would be looked for by its words, and cut in the wrong place (2026-12-31).
  if (small !== s && !isMade(s) && isMade(small)) return upper(tr.say(small));
  const said = tr.say(s);
  if (small === s) return said;
  // The first English word can stand further on in the language: "Two suffixes … land" read "salen Dos sufijos" (2026-12-31).
  if (said !== s && /^\s*\p{Ll}/u.test(said)) { const low = tr.say(small); if (low !== said && low.toLowerCase() === said.toLowerCase()) return upper(low); }
  if (said !== s && !said.trimStart().startsWith(s.trimStart().split(' ')[0]!)) return said;
  const other = tr.say(small);
  if (other === small || other.trimStart().startsWith(small.trimStart().split(' ')[0]!)) return said;
  return upper(other);
}

/** Applies `tr` to everything under `root`, and to whatever changes there, until the returned stop is called. */
export function sayPage(root: Element, tr: TextTranslator, keepLimit = KEEP_LIMIT): () => void {
  // Nodes said in an earlier language keep their English, so this language starts from it.
  const { texts, attrs } = KEPT;

  const sayText = (n: Text): void => {
    const v = n.nodeValue ?? '';
    const kept = texts.get(n);
    const en = kept && v === kept.out ? kept.en : v;
    if (!/\p{L}/u.test(en) || skipped(n.parentElement)) { if (kept && v === kept.out) n.nodeValue = kept.en; texts.delete(n); return; }
    const out = sayStart(tr, en);
    if (out === en && !kept) return;
    texts.set(n, { en, out });
    if (v !== out) n.nodeValue = out;
  };
  const sayAttrs = (el: Element): void => {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v === null) continue;
      let m = attrs.get(el);
      const kept = m?.get(a);
      const en = kept && v === kept.out ? kept.en : v;
      const out = sayStart(tr, en);
      if (out === en && !kept) continue;
      if (!m) { m = new Map(); attrs.set(el, m); }
      m.set(a, { en, out });
      if (v !== out) el.setAttribute(a, out);
    }
  };
  const sayTree = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) { sayText(node as Text); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (skipped(el)) return;
    sayAttrs(el);
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) sayText(n as Text);
      else sayAttrs(n as Element);
    }
  };

  sayTree(root);
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') sayText(r.target as Text);
      else if (r.type === 'attributes') sayAttrs(r.target as Element);
      else r.addedNodes.forEach(sayTree);
    }
    // Forget nodes and elements the page dropped, so the maps do not grow for the whole visit (a kept element holds
    // the whole subtree the page removed with it).
    if (texts.size > keepLimit) texts.forEach((_, n) => { if (!n.isConnected) texts.delete(n); });
    if (attrs.size > keepLimit) attrs.forEach((_, el) => { if (!el.isConnected) attrs.delete(el); });
  });
  obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  return () => obs.disconnect();
}

/** Puts back the English this layer replaced and forgets it all: a change to English, or to a language with nothing
 *  to say. */
export function forgetAll(): void {
  const kept = KEPT;
  kept.texts.forEach((k, n) => { if (n.nodeValue === k.out) n.nodeValue = k.en; });
  kept.attrs.forEach((m, el) => m.forEach((k, a) => { if (el.getAttribute(a) === k.out) el.setAttribute(a, k.en); }));
  kept.texts.clear();
  kept.attrs.clear();
}

/** Loads the language's words and keeps the page said in it. Draws nothing. */
export function GameTextLayer() {
  const { lang } = useI18n();
  const [tr, setTr] = useState<{ lang: Lang; tr: TextTranslator } | null>(null);
  useEffect(() => {
    let live = true;
    // English needs no words: a translator left from another language is ignored below (its lang differs).
    if (lang === 'en') { setItemReader(undefined); return; }
    void Promise.all([
      GAME_LOADERS[lang]?.().then((m) => m.default).catch(() => undefined),
      PHRASE_LOADERS[lang]?.().then((m) => m.default).catch(() => undefined),
    ]).then(([game, phrases]) => {
      // A test page may collect what nothing could say: `window.__gameTextMisses = new Set()` before the page loads.
      const misses = (window as { __gameTextMisses?: Set<string> }).__gameTextMisses;
      if (!live) return;
      // An item pasted from a game client in this language reads as its English copy (itemTextLang.ts).
      setItemReader(makeItemReader(game));
      setTr({ lang, tr: makeTextTranslator(game, phrases, misses ? (s) => misses.add(s) : undefined) });
    });
    return () => { live = false; };
  }, [lang]);
  useEffect(() => {
    if (!tr || tr.lang !== lang) { setCurrentText(SAME); forgetAll(); return; }
    setCurrentText(tr.tr);
    const stop = sayPage(document.body, tr.tr);
    return () => { stop(); };
  }, [tr, lang]);
  return null;
}
