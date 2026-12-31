// An item copied (Ctrl+C or Ctrl+Alt+C) from a game client in another language, turned back into the English text the
// item reader takes (packages/engine/src/parseItem.ts reads English only, and resolveMods matches English lines).
//
// The words come from the same per-language game data the page is shown in (data/i18n/game/<lang>.json, built by
// tools/refresh/game_i18n.mjs from Exiled Exchange 2): `item` holds the copy's own labels (rarity, item level, the
// advanced copy's modifier headers), `names` the base names and `mods` each modifier's wording, keyed by the English
// line's shape. A copy is read in the page's language or in English; a line this cannot turn back stays as it is,
// so the reader reports it unread rather than guessing.
//
// Pure: no DOM. src/simple/GameTextLayer.tsx sets the reader for the page's language (`setItemReader`).
import type { GameData } from './gameText.ts';

export interface ItemWords {
  readonly rarity?: string; readonly itemClass?: string; readonly itemLevel?: string; readonly quality?: string;
  readonly normal?: string; readonly magic?: string; readonly rare?: string; readonly unique?: string;
  readonly corrupted?: string; readonly mirrored?: string; readonly fracturedItem?: string; readonly sanctified?: string;
  readonly unmodifiable?: string; readonly unidentified?: string;
  readonly prefix?: string; readonly suffix?: string; readonly implicit?: string;
  readonly crafted?: string; readonly fractured?: string; readonly desecrated?: string;
  /** The tier's label in an advanced copy's header: `(Tier: 3)` in English. */
  readonly tier?: string;
}
export interface ItemGameData extends GameData {
  readonly item?: ItemWords;
  /** Other wordings a client prints for a line, by its shape: read, never shown (game_i18n_more.mjs). */
  readonly also?: Readonly<Record<string, readonly string[]>>;
}

/** Text as the item reader takes it: an English copy unchanged, a copy in another language turned into English. */
export type ItemReader = (text: string) => string;

const SAME: ItemReader = (text) => text;
let current: ItemReader = SAME;
/** The page language's reader; English (no change) until a language's game data has loaded. */
export const setItemReader = (r: ItemReader | undefined): void => { current = r ?? SAME; };
/** A pasted item's text, in English when it was copied in the page's language. */
export const englishItemText = (text: string): string => {
  // The page's language and any other the text may be in (pasteLang.ts loads those). A whole item is read by the one that
  // knows most of its lines, as two languages can share a label; bare lines by each, one that knows none changing nothing.
  const able = [...new Set([current, ...languagesOf(text).flatMap((l) => readers.get(l) ?? [])])];
  const before = text.split(/\r\n?|\n/);
  const turned = (said: string): number => said.split('\n').filter((l, i) => l !== before[i]).length;
  const items = able.map((r) => r(text)).filter((t) => t !== text && /^Rarity:/m.test(t)).sort((a, b) => turned(b) - turned(a));
  return items[0] ?? able.reduce((t, r) => r(t), text);
};

/** A language an item may be copied in: the page's own, and Traditional Chinese, which has no page. */
export type PasteLang = 'ko' | 'ru' | 'pt-BR' | 'de' | 'fr' | 'es' | 'ja' | 'zh-CN' | 'zh-TW';
const readers = new Map<PasteLang, ItemReader>();
export const keepReader = (lang: PasteLang, r: ItemReader): void => { readers.set(lang, r); };
export const hasReader = (lang: PasteLang): boolean => readers.has(lang);

/** The four languages one alphabet can't tell apart, by words their modifier lines and copies' labels are full of. Every
 *  line of each names its language by itself, and no English line names one (pasteLang.test.tsx checks all of them). */
const LATIN: readonly (readonly [PasteLang, RegExp])[] = [
  ['de', /\b(?:erhöhte[rsn]?|verringerte[rsn]?|zu|zur|bis|beschleunigte[rsn]?|haben|hat|pro|für|wieder|mit|maximale[rsnm]?|leben|schaden|seltenheit|gegenstandsstufe|stärke|geschick|intelligenz|des|der|das|den|dem|werden|wird|auch|von|ihr|euch|eure[rnms]?|nicht|bei|auf|und|erlaubt|verursacht|verursachen|gegner|verlängerte[rsn]?|vergrößerte[rsn]?|zusätzliche[rsnm]?|gewährt|mehr|schneller|gegen|dass|beim|wenn|nutzungen|sekunden|gezielter|schuss|fügt|karte|kann|keine)\b|widerst[aä]nd|geschwindigkeit|modifikator|-platz\b|chance auf|schaden/giu],
  ['fr', /(?<!\p{L})(?:augmentation|réduction|de|des|les|pour|par|avec|peuvent|aux?|à|la|maximale|vie|dégâts|rareté|résistances?|vitesse|niveau|dextérité|vous|votre|vos|est|sont|une?|infligez|autorisés?|modificateurs?|du|ne|peut|possède|améliore|supplémentaires?|emplacement|utilisations)(?!\p{L})|(?<!\p{L})[dl]['’]\p{L}/giu],
  ['es', /(?<!\p{L})(?:aumentad[oa]s?|aumento|reducid[oa]s?|del|los|las|por|para|de|al|la|máxim[oa]s?|vida|daño|rareza|resistencias?|velocidad|nivel|fuerza|destreza|adicional(?:es)?|modificadores|vacíos|puede[ns]?|cuando|tiene[ns]?|aumenta|han|usos|agrega|apuntado|enjoyado|ganas|tus?|golpes)(?!\p{L})/giu],
  ['pt-BR', /(?<!\p{L})(?:aumentad[oa]s?|aumento|reduzid[oa]s?|do|da|os|por|para|com|de|ao|à|máxim[oa]s?|vida|dano|raridade|resistências?|velocidade|nível|força|destreza|adicional|adicionais|mais|não|têm|tem|são|infligem|imune|cont[êé]m|restam|adiciona|captura|alvos|podem|certeiro|golpes?|seus|purifica|recebem?)(?!\p{L})/giu],
];

/** The languages a pasted text may be in, likeliest first; none for English. */
export function languagesOf(text: string): PasteLang[] {
  if (/[\u3040-\u30ff]/.test(text)) return ['ja'];
  if (/[\uac00-\ud7af]/.test(text)) return ['ko'];
  if (/[\u4e00-\u9fff]/.test(text)) return ['zh-CN', 'zh-TW', 'ja'];
  if (/\p{Script=Cyrillic}{2}/u.test(text)) return ['ru'];
  if (/^\s*Rarity:/m.test(text)) return [];
  const scored = LATIN.map(([lang, re]) => ({ lang, n: (text.match(re) ?? []).length })).filter((x) => x.n > 0);
  return scored.sort((a, b) => b.n - a.n).map((x) => x.lang);
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A value as a copy prints it: a sign, the number, and in an advanced copy the tier's range after it, `42(40-49)`. */
const NUM = String.raw`([+-]?\d+(?:[.,]\d+)?)(?:\([^)]*\))?`;
const SEPARATOR = /^-{4,}$/;
/** The annotations the game appends to a modifier line (a crafted mod can be fractured too), kept as they are. */
const ANNOTATION = /((?:\s*\((?:implicit|rune|enchant|fractured|desecrated|crafted|scourge)\))+)\s*$/i;

/** `order[i]`: which of the English line's values the i-th one printed is. */
interface ModRule { readonly re: RegExp; readonly shape: string; readonly order: readonly number[] }

/** A label's spellings: `|` separates them where clients print more than one (tools/refresh/chinese-item-words.json). */
const spellings = (label: string): string[] => label.split('|');
const CJK = /[\u3040-\u30ff\u4e00-\u9fff]/;

/** English lines some language prints alike ("Leeches #% of Physical Damage as Life" on a weapon, "Leech #% of Physical
 *  Attack Damage as Life" elsewhere): only the base tells which, so the item reader tries the others (`twinLines`). */
const twins = new Map<string, Set<string>>();
/** `line` as each other English line the same words of a loaded language can stand for. */
export function twinLines(line: string): string[] {
  const values = line.match(/[+-]?\d+(?:\.\d+)?/g) ?? [];
  const shape = line.toLowerCase().replace(/[+-]?\d+(?:\.\d+)?/g, '#');
  return [...(twins.get(shape) ?? [])].map((t) => { let i = 0; return t.replace(/#/g, () => values[i++] ?? '#'); });
}

const CJK_LETTER = /[\uac00-\ud7af\u3040-\u30ff\u4e00-\u9fff]/;
/** Bases some language calls alike (Japanese has one name for the Array Buckler and the Arrayed Focus), by English name. */
const sameName = new Map<string, Set<string>>();
/** The other bases a copied base's name can stand for: its modifiers tell which (`readPastedItem`). */
export const twinBases = (name: string): readonly string[] => [...(sameName.get(name) ?? [])];

/** A label line, `Label: value`, with the spacing some languages put before the colon. */
const labelled = (label: string | undefined): RegExp | undefined =>
  label ? new RegExp(`^\\s*(?:${spellings(label).map(escapeRe).join('|')})\\s*[:：]\\s*(.*)$`, 'iu') : undefined;

export function makeItemReader(game: ItemGameData | undefined): ItemReader {
  const w = game?.item;
  const rarityRe = labelled(w?.rarity);
  if (!game || !w || !rarityRe) return SAME;
  const classRe = labelled(w.itemClass);
  const levelRe = labelled(w.itemLevel);
  const qualityRe = labelled(w.quality);
  const tierRe = w.tier ? new RegExp(`[(（]\\s*(?:${spellings(w.tier).map(escapeRe).join('|')})\\s*[:：]?\\s*(\\d+)\\s*[)）]`, 'iu') : undefined;

  const rarities = new Map<string, string>();
  for (const [key, en] of [['normal', 'Normal'], ['magic', 'Magic'], ['rare', 'Rare'], ['unique', 'Unique']] as const) {
    const local = w[key];
    if (local) for (const s of spellings(local)) rarities.set(s.toLowerCase(), en);
  }
  const flags = new Map<string, string>();
  for (const [key, en] of [['corrupted', 'Corrupted'], ['mirrored', 'Mirrored'], ['fracturedItem', 'Fractured Item'],
    ['sanctified', 'Sanctified'], ['unmodifiable', 'Unmodifiable'], ['unidentified', 'Unidentified']] as const) {
    const local = w[key];
    if (local) for (const s of spellings(local)) flags.set(s.toLowerCase(), en);
  }

  // A base's name in the language → its English name. Longest first, so a name inside a longer one never wins.
  const names = new Map<string, string>();
  for (const [en, local] of Object.entries(game.names)) {
    // A few names carry a space at their end in the game's own files (the Russian Vicious Talisman), which no copied line keeps.
    const said = local.trim().toLowerCase();
    const first = names.get(said);
    if (first === undefined) names.set(said, en);
    else for (const [a, b] of [[first, en], [en, first]] as const) sameName.set(a, (sameName.get(a) ?? new Set()).add(b));
  }
  const byLength = [...names.keys()].sort((a, b) => b.length - a.length);
  const englishName = (line: string): string => {
    const l = line.trim().toLowerCase();
    const exact = names.get(l);
    if (exact) return exact;
    // A Magic item's name wraps the base in its affixes' words: find the base inside it.
    // Two letters are a whole name in Korean and Chinese ("루비", "蓝玉": the Ruby and Sapphire jewels), and too few to look for
    // elsewhere. One letter ("옷", the Garment) has to stand as a word of its own.
    const words = new Set(l.split(/\s+/));
    const inside = byLength.find((n) => (n.length === 1 ? words.has(n) && CJK_LETTER.test(n) : n.length >= (CJK_LETTER.test(n) ? 2 : 3) && l.includes(n)));
    return inside ? names.get(inside)! : line;
  };

  const rules: ModRule[] = [];
  const seen = new Map<string, string>();
  // A Chinese line with one value at an end is read with it at either ("火焰抗性 +42%", "+42% 火焰抗性"): poe2db and copies differ.
  const turned = (t: string): string[] => {
    const m = !/[\u4e00-\u9fff]/.test(t) || /[\u3040-\u30ff]/.test(t) || (t.match(/#/g) ?? []).length !== 1 ? null : /^(.+?)\s*(#%?)$/.exec(t) ?? /^(#%?)\s*(.+)$/.exec(t);
    return m ? [`${m[2]!} ${m[1]!}`] : [];
  };
  const every = [...Object.entries(game.mods), ...Object.entries(game.also ?? {}).flatMap(([shape, list]) => list.map((t) => [shape, t] as const)),
    ...Object.entries(game.mods).flatMap(([shape, t]) => turned(t).map((x) => [shape, x] as const))];
  for (const [shape, local] of every) {
    const order = [...local.matchAll(/#|\{(\d)\}/g)].map((m, i) => (m[1] ? Number(m[1]) - 1 : i));
    if (order.length !== (shape.match(/#/g) ?? []).length ) continue;
    const first = seen.get(local);
    if (first !== undefined) {
      if (first !== shape) for (const [a, b] of [[first, shape], [shape, first]] as const) twins.set(a, (twins.get(a) ?? new Set()).add(b));
      continue;
    }
    seen.set(local, shape);
    // Chinese and Japanese put spaces around a value or leave them out.
    const cjk = CJK.test(local);
    const src = local.split(/[+-]?(?:#|\{\d\})/).map((part) => escapeRe(cjk ? part.trim() : part).replace(/\s+/g, cjk ? '\\s*' : '\\s+')).join(cjk ? `\\s*${NUM}\\s*` : NUM);
    rules.push({ re: new RegExp(`^${src}$`, 'iu'), shape, order });
  }
  // "강화 1회" before "강화 #회": a number that is part of the words is the closer match.
  rules.sort((a, b) => a.order.length - b.order.length);
  // What an advanced copy says after a modifier with nothing to scale ("— Unscalable Value") is in the client's own words,
  // which no data here has: a line nothing reads is tried without it.
  const englishMod = (line: string): string => {
    const said = englishWords(line);
    const cut = said === line ? /^(.+?)\s+[—–]+\s*[^—–\d{}()]+((?:\s*\(\w+\))*)\s*$/u.exec(line) : null;
    if (!cut) return said;
    const bare = `${cut[1]!}${cut[2]!}`;
    const again = englishWords(bare);
    return again === bare ? line : again;
  };
  const englishWords = (line: string): string => {
    // A line copied off this site (not the game) carries its no-break marks: read it as the game prints it.
    const plain = line.replace(/\u2060/g, '').replace(/\u2011/g, '-');
    const note = ANNOTATION.exec(plain);
    const body = note ? plain.slice(0, note.index).trim() : plain.trim();
    for (const r of rules) {
      const m = r.re.exec(body);
      if (!m) continue;
      let i = 0;
      const en = r.shape.replace(/#/g, () => (m[r.order.indexOf(i++) + 1] ?? '').replace(',', '.'));
      return note ? `${en} ${note[1]!.trim()}` : en;
    }
    return line;
  };

  /** `{ Präfix-Modifikator "Name" (Level: 3) — Tags }` → `{ Prefix Modifier (Tier: 3) }`. The tier's name is dropped:
   *  it is the language's own word, and the reader settles the tier by its number and the roll. */
  const englishHeader = (line: string): string => {
    const inner = line.replace(/^\{\s*|\s*\}\s*$/g, '');
    const kind = inner.split(/\s+[—–]\s+/)[0] ?? inner;
    const has = (word: string | undefined): boolean => !!word && spellings(word).some((s) => kind.toLowerCase().includes(s.toLowerCase()));
    const words: string[] = [];
    if (has(w.fractured)) words.push('Fractured');
    if (has(w.desecrated)) words.push('Desecrated');
    if (has(w.crafted)) words.push('Crafted');
    if (has(w.prefix)) words.push('Prefix');
    else if (has(w.suffix)) words.push('Suffix');
    else if (has(w.implicit)) words.push('Implicit');
    else return line;
    const tier = tierRe?.exec(inner)?.[1];
    return `{ ${words.join(' ')} Modifier${tier ? ` (Tier: ${tier})` : ''} }`;
  };

  /** A line with no item around it: a modifier, a base's name alone or the item level, else as it is. */
  const englishLine = (line: string): string => {
    const t = line.trim();
    const level = levelRe?.exec(t);
    if (level) return `Item Level: ${level[1]!.trim()}`;
    return names.get(t.toLowerCase()) ?? englishMod(line);
  };

  return (text: string): string => {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.some((l) => /^\s*Rarity:/.test(l))) return text;
    if (!lines.some((l) => rarityRe.test(l))) return lines.map(englishLine).join('\n');
    let section = 0;
    const nameAt: number[] = [];
    const out = lines.map((line, at) => {
      const t = line.trim();
      if (SEPARATOR.test(t)) { section++; return line; }
      if (!t) return line;
      if (section === 0) {
        const r = rarityRe.exec(t);
        if (r) return `Rarity: ${rarities.get(r[1]!.trim().toLowerCase()) ?? r[1]!.trim()}`;
        const c = classRe?.exec(t);
        if (c) return `Item Class: ${c[1]!.trim()}`;
        nameAt.push(at);
        return line;
      }
      const flag = flags.get(t.toLowerCase());
      if (flag) return flag;
      const il = levelRe?.exec(t);
      if (il) return `Item Level: ${il[1]!.trim()}`;
      const q = qualityRe?.exec(t);
      if (q) return `Quality: ${q[1]!.trim()}`;
      if (t.startsWith('{')) return englishHeader(t);
      return englishMod(line);
    });
    // The base is the last name line (a Rare's first is its rolled name); a Magic item's one line holds it inside.
    const last = nameAt.at(-1);
    if (last !== undefined) out[last] = englishName(out[last]!);
    return out.join('\n');
  };
}
