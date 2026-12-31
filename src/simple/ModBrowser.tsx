// Every mod the base can have, to browse instead of search: prefixes, suffixes and desecrated mods on tabs, each
// with how likely one roll lands it (any tier, at this item level: rarity.ts) and the game's own tags, likeliest
// first. "Kind of mod" chips narrow the list. A click adds the mod, as a search result does.
import { useMemo, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { rarityWords, type ModChance } from './rarity.ts';
import { modName } from './words.ts';
import { namedIn } from './recipes.ts';
import { useI18n } from './I18n.tsx';
import libraryTags from '../../data/simple/library_tags.json';

type Tab = 'prefix' | 'suffix' | 'desecrated';
const OFFERED: readonly string[] = libraryTags.tags;

/** A mod's chance as one number for sorting: a chance by its odds, then the ones that come another way. */
const rank = (c: ModChance | undefined): number => (c?.kind === 'chance' ? c.p : c?.kind === 'from' ? -1 : c?.kind === 'gated' ? -2 : -3);

/** The mods of one tab, likeliest first, narrowed to every picked kind. */
export function browseList(mods: readonly EngineMod[], tab: Tab, kinds: readonly string[], tagsOf: (m: EngineMod) => readonly string[],
  chanceOf: (m: EngineMod) => ModChance | undefined): EngineMod[] {
  return mods
    .filter((m) => (tab === 'desecrated' ? m.source === 'desecrated' : m.source !== 'desecrated' && m.type === tab))
    .filter((m) => kinds.every((k) => tagsOf(m).includes(k)))
    .sort((a, b) => rank(chanceOf(b)) - rank(chanceOf(a)) || modName(a).localeCompare(modName(b)));
}

export function ModBrowser({ data, mods, chances, wanted, onAdd }: {
  data: PatchData;
  /** Every mod the base can have, one line each. */
  mods: readonly EngineMod[];
  chances: ReadonlyMap<string, ModChance>;
  /** Mods already wanted: marked, not offered again. */
  wanted: ReadonlySet<string>;
  onAdd: (m: EngineMod) => void;
}) {
  const T = useI18n();
  const { t } = T;
  const [tab, setTab] = useState<Tab>('prefix');
  const [kinds, setKinds] = useState<readonly string[]>([]);
  const tagsOf = (m: EngineMod): readonly string[] => data.mods.get(m.id)?.tags ?? [];
  const list = useMemo(() => browseList(mods, tab, kinds, (m) => data.mods.get(m.id)?.tags ?? [], (m) => chances.get(m.id)),
    [mods, tab, kinds, data, chances]);
  const count = (x: Tab): number => browseList(mods, x, [], () => [], () => undefined).length;
  // Only the kinds some mod on this tab has.
  const tabMods = browseList(mods, tab, [], () => [], () => undefined);
  const here = OFFERED.filter((k) => kinds.includes(k) || tabMods.some((m) => tagsOf(m).includes(k)));
  const tabName: Record<Tab, string> = { prefix: t('browse.prefixes'), suffix: t('browse.suffixes'), desecrated: t('browse.desecrated') };
  return (
    <div className="mb">
      <div className="mb-tabs" role="tablist" aria-label={t('browse.title')}>
        {(['prefix', 'suffix', 'desecrated'] as const).filter((x) => count(x) > 0).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} className="mb-tab" onClick={() => { setTab(x); setKinds([]); }}>
            {tabName[x]} <span className="mb-n">{count(x)}</span>
          </button>
        ))}
      </div>
      {here.length > 0 && (
        <div className="mb-kinds" role="group" aria-label={t('lib.tagsAsk')}>
          {here.map((k) => (
            <button key={k} className="mb-kind" aria-pressed={kinds.includes(k)}
              onClick={() => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])}>{namedIn(T, `tag.${k}`, k)}</button>
          ))}
        </div>
      )}
      <p className="s-fine mb-note">{t('browse.note')}</p>
      <ul className="mb-list" role="tabpanel" aria-label={tabName[tab]}>
        {list.map((m) => {
          const c = chances.get(m.id);
          const words = c ? rarityWords(c, T) : '';
          const have = wanted.has(m.id);
          return (
            <li key={m.id}>
              <button className={`mb-row mb-${m.source === 'desecrated' ? 'desecrated' : m.type}`} disabled={have} onClick={() => onAdd(m)}>
                <span className="mb-text">{have ? '✓ ' : '+ '}{modName(m)}</span>
                <span className="mb-chance">{words}</span>
                <span className="mb-tags">{tagsOf(m).filter((k) => OFFERED.includes(k)).map((k) => <span key={k} className="mb-tag">{namedIn(T, `tag.${k}`, k)}</span>)}</span>
              </button>
            </li>
          );
        })}
        {list.length === 0 && <li className="s-muted">{t('browse.none')}</li>}
      </ul>
    </div>
  );
}
