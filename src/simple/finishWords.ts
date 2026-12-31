// The words of a finished item (src/lib/finishes.ts): each wanted mod at the tier it landed, for the plan's "You'll
// probably get something better" card (LikelyResult.tsx) and the "Sell it?" card's tiers (SellPicks.tsx).
import type { EngineMod } from '../lib/engineTypes.ts';
import type { Lang } from '../lib/i18n.ts';
import { modTemplate } from '../lib/modTemplate.ts';
import type { Finish, Landed } from '../lib/finishes.ts';
import { fillValues, type CardItem, type CardLine } from './ItemCard.tsx';
import { modWords } from './words.ts';

export type ModsById = ReadonlyMap<string, EngineMod>;

/** Two decimals of nothing: a share as whole per cent, never 0% for something that happened. */
export const percent = (share: number): string => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`);

/** "(155–169)% increased Physical Damage": a landed mod with its tier's numbers. */
export function landedText(l: Landed, mods: ModsById): string {
  const m = mods.get(l.modId);
  const tier = m?.tiers.find((t) => t.display === l.tier);
  return m && tier ? fillValues(tier.text ?? m.text, tier.values).join(', ') : modWords(m?.text ?? l.modId);
}

/** The tier's numbers alone, each with the per cent its own place in the words has: "155–169%", "39–42% / 42–49". */
export function landedRange(l: Landed, mods: ModsById): string {
  const m = mods.get(l.modId);
  const tier = m?.tiers.find((t) => t.display === l.tier);
  if (!m || !tier) return '';
  const places = modTemplate(m.text, tier.values.length).match(/#%?/g) ?? [];
  return tier.values.map((v, i) => `${v}${places[i] === '#%' ? '%' : ''}`).join(' / ');
}

/** A mod's short name for a table: "Physical Damage". Only in English: elsewhere the game's own line, which is translated as drawn. */
export function shortName(modId: string, mods: ModsById, lang: Lang): string {
  const text = mods.get(modId)?.text ?? modId;
  if (lang !== 'en') return modWords(text.split('\n')[0]!);
  return text.split('\n').map((line) => {
    // Flat attack damage keeps its lowest tier's number ("Adds # to 3 Physical Damage"): the pair goes whole, or the name read "Adds to 3 Physical Damage" (2026-12-30).
    const pair = line.replace(/\b(Adds|deal) (?:#|\d+(?:\.\d+)?) to (?:#|\d+(?:\.\d+)?) /g, '$1 ');
    const name = pair.replace(/^[+-]?#%?\s+(?:(?:to|increased|more|of)\s+)?(?:maximum\s+)?/, '').replace(/#\s*(?:to\s*#\s*)?/g, '').replace(/\s+/g, ' ').trim();
    return name.charAt(0).toUpperCase() + name.slice(1);
  }).join(' + ');
}

/** The finished item as an item box, on the asked item's own base and picture. */
export function finishCard(f: Finish, asked: CardItem, mods: ModsById): CardItem {
  return {
    rarity: asked.rarity, base: asked.base, ...(asked.art ? { art: asked.art } : {}),
    lines: f.map((l): CardLine => {
      const m = mods.get(l.modId);
      const tier = m?.tiers.find((t) => t.display === l.tier);
      return {
        lines: m && tier ? fillValues(tier.text ?? m.text, tier.values) : [landedText(l, mods)],
        ...(m ? { side: m.type } : {}), tier: l.tier, ...(m?.source === 'desecrated' ? { desecrated: true } : {}),
      };
    }),
  };
}

/** The asked item without what only the planner's own box needs, its "or better" numbers said plainly ("135% or more"). */
export function askedCard(asked: CardItem, lang: Lang): CardItem {
  const { stats: _s, slots: _o, name: _n, goal: _g, properties: _p, ...rest } = asked;
  return { ...rest, lines: asked.lines.map((l) => {
    const line = l.lines[0] ?? '';
    // English only: another language's line is the game's own, translated as drawn, and reads "or better" beside it.
    if (lang !== 'en' || !l.note || l.group || l.lines.length !== 1 || (line.match(/\(/g) ?? []).length !== 1) return l;
    const { note: _note, ...said } = l;
    const plain = line.replace(/\((\d+(?:\.\d+)?)–\d+(?:\.\d+)?\)(%?)/, '$1$2 or more');
    return plain === line ? l : { ...said, lines: [plain] };
  }) };
}
