// Which runes a pasted item says it has, read off their effect lines: a paste may lack the "(rune)" tags.
import type { ItemBase } from '../../packages/engine/src/types.ts';
import { RUNES, runesFor } from '../../packages/engine/src/runes.ts';

/**
 * Runes a pasted item says it has, read off their effect lines (the paste may lack "(rune)" tags).
 *
 * On a jewel a Potent Liquid Contempt can reshape (`ItemBase.contempt`), "+1 Suffix Modifier allowed" is that
 * jewel's own crafted prefix (mods.json `Jewels/CraftedJewelAdditionalSuffixAllowed` prints the same words as
 * Serle's Triumph), which the reader already lists as a mod. Taken as the rune as well, it lifted the jewel's
 * suffix cap a second time on top of the Contempt the solve counts, so there it is never a rune.
 */
export function runesInText(text: string, base: ItemBase | undefined): string[] {
  if (!base) return [];
  const contempt = base.contempt !== undefined;
  const fit = runesFor(base).map((r) => r.id);
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    if (!contempt && /\+1 Suffix Modifier allowed/i.test(line)) found.add('serles-triumph');
    if (/additional Crafted Modifier|second crafted modifier/i.test(line)) found.add('astrids-creativity');
    const pool = /Can roll (\w+) modifiers/i.exec(line);
    if (pool) {
      const r = RUNES.find((x) => x.effect.kind === 'pool' && 'tag' in x.effect && x.effect.tag === pool[1]!.toLowerCase());
      if (r) found.add(r.id);
    }
  }
  return [...found].filter((id) => fit.includes(id));
}
