// How rare a modifier is, on the simple page: the chance in each search row, the "how rare" line in the
// wanted-mods table, the note that says what the number is, and the "Rarest first" toggle. The numbers
// come from `rarity.ts` (the engine's own draws); this file only lays them out.

import { useMemo } from 'react';
import type { EngineMod } from '../lib/engineTypes.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { modChance, rarityWords, type ModChance } from './rarity.ts';
import { modName } from './words.ts';
import { useI18n } from './I18n.tsx';

/** Every listed mod's any-tier chance, worked out once per base, item level and rune set — not per keystroke. */
export function useModChances(
  data: PatchData, baseId: string, level: number, runes: readonly string[], mods: readonly EngineMod[],
): ReadonlyMap<string, ModChance> {
  return useMemo(() => new Map(mods.map((m) => [m.id, modChance(data, baseId, level, runes, m)])), [data, baseId, level, runes, mods]);
}

const SOURCE_TAG: Partial<Record<EngineMod['source'], string>> = {
  desecrated: 'tag.desecrated', perfect: 'tag.perfect', alloy: 'tag.alloy',
};

/** Where a mod comes from when no orb rolls it, as its row in a search says it: ", desecrated". */
export const modTag = (m: EngineMod, t: (key: string) => string): string => (m.bone === 'altered' ? ', Altered Collarbone' : m.blood ? `, ${m.blood}`
  : m.source === 'perfect' && !/^Perfect /.test(m.tiers[0]?.name ?? 'Perfect ') && / ?Essence\b/.test(m.tiers[0]!.name) ? `, ${m.tiers[0]!.name}`
  : SOURCE_TAG[m.source] ? `, ${t(SOURCE_TAG[m.source]!)}` : '');

/** One search result. Its chance sits in the button's text, so the accessible name carries the visible words. */
export function ModPickRow({ mod, tag, chance, onAdd }: {
  mod: EngineMod; tag: string; chance: ModChance | undefined; onAdd: (m: EngineMod) => void;
}) {
  const T = useI18n();
  const words = chance ? rarityWords(chance, T) : '';
  return (
    <li>
      <button className="s-pickrow" onClick={() => onAdd(mod)}>
        <span>+ <span className={mod.source === 'desecrated' ? 's-desecrated' : undefined}>{modName(mod)}</span> <span className="s-muted">({T.t(`side.${mod.type}`)}{tag})</span></span>
        {words && ' '}
        {words && <span className="s-rarity">{chance?.kind === 'chance' || chance?.kind === 'gated' ? `${T.t('rarity.anyTier')}: ${words}` : words}</span>}
      </button>
    </li>
  );
}

/**
 * How rare a wanted mod is at the asked tier or better, labelled with that tier: a line under the mod's
 * text in the wanted-mods table (a column of its own squeezed the tier select on a desktop).
 */
export function RarityLine({ data, baseId, level, runes, mod, tierDisplay }: {
  data: PatchData; baseId: string; level: number; runes: readonly string[]; mod: EngineMod; tierDisplay: number;
}) {
  const c = useMemo(() => modChance(data, baseId, level, runes, mod, tierDisplay), [data, baseId, level, runes, mod, tierDisplay]);
  const T = useI18n();
  const words = rarityWords(c, T);
  if (!words) return null;
  const anyTier = tierDisplay >= mod.tiers.length;
  return (
    <span className="s-rarity-line">
      {(c.kind === 'chance' || c.kind === 'gated') && (
        <span className="s-rarity-label">{anyTier ? T.t('rarity.anyTier') : T.t(tierDisplay === 1 ? 'rarity.atTierOnly' : 'rarity.atTier', { tier: tierDisplay })}: </span>
      )}
      <span className="s-rarity">{words}</span>
    </span>
  );
}

/** The line under the search list that says what the numbers are. */
export function RarityNote({ level, desecrated, estimate }: { level: number; desecrated: boolean; estimate: boolean }) {
  const { t } = useI18n();
  return (
    <p className="s-rarity-note" role="note">
      {t('rarity.note', { level })}
      {desecrated && ` ${t('rarity.noteDesecrated')}`}
      {estimate && ` ${t('rarity.noteEstimate')}`}
    </p>
  );
}

/** Sort the search list by chance, rarest first. */
export function RarestToggle({ on, onToggle }: { on: boolean; onToggle: (on: boolean) => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className={`s-x s-rarest${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onToggle(!on)}>
      {t('rarity.rarest')}
    </button>
  );
}
