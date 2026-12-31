// The Crafting tips page (TipsView.tsx): what every orb, omen and essence does and the rules plans play by,
// searchable (the maintainer's call, 2026-12-05, from the poe2craft.xyz scan). Read from data/simple/tips.json.
//
// A tip with a `move` says exactly what a step card says for that move (`effectOf`, words.ts): one sentence for
// both, so the page can never disagree with a plan. Pure, so the search is tested without a page.
import file from '../../data/simple/tips.json';
import { effectOf } from './words.ts';
import { currentText, SAME } from '../lib/gameText.ts';

export interface TipTopic { readonly id: string; readonly label: string }
export interface Tip {
  readonly id: string;
  readonly topic: string;
  readonly title: string;
  /** What the tip says: a step card's own words for `move`, else the tip's `body`. */
  readonly body: string;
  readonly note?: string;
  /** The move the body is read from (engineMap.ts `actionLabel`), when it is one. */
  readonly move?: string;
}

interface RawTip { id?: unknown; topic?: unknown; title?: unknown; move?: unknown; body?: unknown; note?: unknown }

/** The tips file, read strictly: a tip with no words, or an unknown topic, throws, naming it. */
export function readTips(x: unknown): { topics: TipTopic[]; tips: Tip[] } {
  const f = (x ?? {}) as { topics?: unknown; tips?: unknown };
  const fail = (what: string): never => { throw new Error(`tips.json: ${what}`); };
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v.trim() !== '' ? v : fail(`${what} must be text`));
  if (!Array.isArray(f.topics) || !Array.isArray(f.tips)) fail('topics and tips must be lists');
  const topics = (f.topics as { id?: unknown; label?: unknown }[]).map((t, i) => ({ id: text(t.id, `topic ${i} id`), label: text(t.label, `topic ${i} label`) }));
  const ids = new Set<string>();
  const tips = (f.tips as RawTip[]).map((t, i) => {
    const id = text(t.id, `tip ${i} id`);
    if (ids.has(id)) fail(`tip ${id} is listed twice`);
    ids.add(id);
    const topic = text(t.topic, `${id}: topic`);
    if (!topics.some((x) => x.id === topic)) fail(`${id}: no topic "${topic}"`);
    const move = t.move === undefined ? undefined : text(t.move, `${id}: move`);
    const said = move ? effectOf(move) : '';
    if (move && !said) fail(`${id}: no step card words for the move "${move}"`);
    const body = move ? `${said}.` : text(t.body, `${id}: body`);
    const note = t.note === undefined ? undefined : text(t.note, `${id}: note`);
    return { id, topic, title: text(t.title, `${id}: title`), body, ...(note ? { note } : {}), ...(move ? { move } : {}) };
  });
  return { topics, tips };
}

const READ = readTips(file);
export const TOPICS: readonly TipTopic[] = READ.topics;
export const TIPS: readonly Tip[] = READ.tips;

/** Lower case, accents and quotes dropped, so "Hinekora’s" finds "hinekoras". */
const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ'’"“”]/g, '');

/** The tips a search keeps: every word in the title, the body or the note, within the topic ('' for all). */
export function findTips(tips: readonly Tip[], query: string, topic = ''): Tip[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  // A tip as the page shows it in the player's language (gameText's sentences) matches too, beside the English.
  const tr = currentText();
  const local = (t: Tip): string => (tr === SAME ? '' : fold([t.title, t.body, t.note ?? ''].map((x) => tr.say(x)).join(' ')));
  return tips.filter((t) => {
    if (topic && t.topic !== topic) return false;
    const en = fold(`${t.title} ${t.body} ${t.note ?? ''}`);
    if (words.every((w) => en.includes(w))) return true;
    const said = local(t);
    return said !== '' && words.every((w) => en.includes(w) || said.includes(w));
  });
}

/** How many tips each topic holds, for its button. */
export function topicCounts(tips: readonly Tip[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tips) out.set(t.topic, (out.get(t.topic) ?? 0) + 1);
  return out;
}
