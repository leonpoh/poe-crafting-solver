// "Mods already on it": the item a craft starts from, picked mod by mod (the maintainer's design, 2027-01-02). It only edits the
// list; startPick.ts writes that out as an item, which the page then treats as it does a pasted one.
import { useId, useMemo, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import type { Msg } from '../lib/i18n.ts';
import { useI18n } from './I18n.tsx';
import { ModBrowser } from './ModBrowser.tsx';
import { ModPickRow, modTag, useModChances } from './ModRarity.tsx';
import { NoModFound } from './NothingFound.tsx';
import { startTier } from './modPick.ts';
import { offeredMods } from './keepMods.ts';
import { pickable, useModSearch } from './useModSearch.ts';
import { tierNumbers } from '../lib/modTemplate.ts';
import { modName } from './words.ts';
import { alwaysFractured, canBeMagic, fracturedOn, noRoom, rarityOf, tiersAt, withMod, type StartPick } from './startPick.ts';

export function StartPicker({ data, baseId, level, runes, pick, isWanted, left, onPick }: {
  data: PatchData;
  /** The base the item is on (`pickBase`). */
  baseId: string;
  level: number; runes: readonly string[];
  pick: StartPick;
  /** Whether the craft wants this mod; undefined while it wants none yet, when nothing is said of any. */
  isWanted: ((modId: string) => boolean) | undefined;
  /** Mods the base picked last can't have, by their words. */
  left: readonly string[];
  onPick: (p: StartPick) => void;
}) {
  const T = useI18n();
  const { t } = T;
  const id = useId();
  const [search, setSearch] = useState('');
  const [browse, setBrowse] = useState(false);
  const [problem, setProblem] = useState<Msg | null>(null);
  const mods = useMemo(() => { const { prefixes, suffixes } = offeredMods(data, baseId, runes); return [...prefixes, ...suffixes]; }, [data, baseId, runes]);
  const byId = useMemo(() => new Map(mods.map((m) => [m.id, m])), [mods]);
  const chances = useModChances(data, baseId, level, runes, mods);
  const found = useModSearch(mods, search, chances, false);
  const words = (modId: string): string => modName(byId.get(modId) ?? { text: data.mods.get(modId)?.text, tiers: data.mods.get(modId)?.tiers ?? [] });

  const change = (p: StartPick): void => { setProblem(null); onPick(p); };
  const add = (m: EngineMod): void => {
    setSearch('');
    if (pick.mods.some((x) => x.modId === m.id)) return;
    const tiers = tiersAt(m, level);
    if (tiers.length === 0) { setProblem({ k: 'pick.level', p: { mod: modName(m), level, needs: Math.min(...m.tiers.map((x) => x.ilvl)) } }); return; }
    const no = noRoom(data, baseId, runes, pick.mods, m.id);
    if (no) {
      setProblem(no.k === 'kind' ? { k: 'pick.kind', p: { mod: modName(m), other: words(no.other) } } : { k: `pick.full.${no.side}`, n: no.most, p: { mod: modName(m) } });
      return;
    }
    // The tier a wanted mod starts at, or the best the item level allows.
    const tier = Math.max(startTier(m.tiers.length), tiers[0]!.display);
    change({ ...pick, mods: withMod(data, pick.mods, m.id, tier) });
  };
  const rarity = rarityOf(data, baseId, pick);
  const magic = canBeMagic(data, baseId, pick.mods);
  const fractured = pick.mods.find((m) => m.fractured);
  const stuck = fractured !== undefined && alwaysFractured(data, fractured.modId);

  return (
    <div className="sp">
      <p className="sp-title" id={`${id}-t`}>{t('pick.title')}</p>
      <p className="s-fine">{t('pick.lede')}</p>
      <div className="s-search-row">
        <input className="s-search" type="text" aria-labelledby={`${id}-t`} placeholder={t('pick.search')} value={search} onChange={(e) => { setSearch(e.target.value); setProblem(null); }} />
        <button type="button" className="s-secondary" aria-expanded={browse} onClick={() => setBrowse(!browse)}>{t(browse ? 'browse.close' : 'browse.open')}</button>
      </div>
      {search.trim() !== '' && found.length === 0 && <NoModFound data={data} search={search.trim()} baseId={baseId} canChangeBase />}
      {browse && <ModBrowser data={data} mods={pickable(mods)} chances={chances} wanted={new Set(pick.mods.map((m) => m.modId))} onAdd={add} />}
      {found.length > 0 && <ul className="s-pick">{found.map((m) => <ModPickRow key={m.id} mod={m} tag={modTag(m, t)} chance={undefined} onAdd={add} />)}</ul>}
      {problem && <p className="s-error" role="alert">{T.say(problem)}</p>}
      {left.length > 0 && <p className="s-caveat" role="note">{t('pick.left', { mods: left.join(' · ') })}</p>}
      {pick.mods.length > 0 && (
        <ul className="sp-list" aria-labelledby={`${id}-t`}>
          {pick.mods.map((m) => {
            const mod = byId.get(m.modId);
            const name = words(m.modId);
            const remove = <button type="button" className="s-x" aria-label={t('s2.removeAria', { mod: name })} onClick={() => change({ ...pick, mods: pick.mods.filter((x) => x !== m) })}>{t('common.remove')}</button>;
            // A rune's own mod, once the rune is taken off the list below.
            if (!mod) return <li key={m.modId}><div className="sp-top"><span>{name}</span>{remove}</div></li>;
            const tierOf = mod.tiers.find((x) => x.display === m.tierDisplay);
            return (
              <li key={m.modId} className={m.fractured ? 'sp-locked' : undefined}>
                <div className="sp-top">
                  <span className={`mc-${mod.type}`}>{name} <span className="s-muted">{t(`side.${mod.type}`)}{modTag(mod, t)}</span></span>
                  {remove}
                </div>
                <div className="sp-set">
                  <select aria-label={t('pick.tierAria', { mod: name })} value={m.tierDisplay}
                    onChange={(e) => change({ ...pick, mods: pick.mods.map((x) => (x === m ? { ...m, tierDisplay: Number(e.target.value) } : x)) })}>
                    {tiersAt(mod, level, m.tierDisplay).map((x) => (
                      <option key={x.display} value={x.display}>
                        {x.values.length > 0 ? t('tier.best', { tier: x.display, range: tierNumbers(x.text ?? mod.text, x.values, (a, b) => t('range.pair', { a, b })) }) : t('pick.tier', { tier: x.display })}
                      </option>
                    ))}
                  </select>
                  <label className="s-check">
                    <input type="checkbox" aria-label={t('pick.fracturedAria', { mod: name })} checked={m.fractured === true} disabled={stuck}
                      onChange={(e) => change({ ...pick, mods: fracturedOn(pick.mods, m.modId, e.target.checked) })} />
                    {t('pick.fractured')}
                  </label>
                </div>
                {tierOf !== undefined && tierOf.ilvl > level && <p className="s-error">{t('pick.tierLevel', { needs: tierOf.ilvl, level })}</p>}
                {stuck && m.fractured && <p className="s-fine">{t('pick.comes')}</p>}
                {isWanted && !isWanted(m.modId) && <p className="s-fine">{t('pick.notWanted')}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {pick.mods.length > 0 && (
        <div className="s-slots">
          <span className="s-muted" id={`${id}-r`}>{t('pick.rarity')}</span>
          <div className="s-tabs s-tabs-even" role="radiogroup" aria-labelledby={`${id}-r`}>
            {(['magic', 'rare'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={rarity === r} className={rarity === r ? 'on' : ''} disabled={r === 'magic' && !magic}
                onClick={() => change({ ...pick, rare: r === 'rare' })}>{t(`pick.${r}`)}</button>
            ))}
          </div>
          {!magic && <p className="s-fine">{t(fractured ? 'pick.onlyRare' : 'pick.magicHolds')}</p>}
        </div>
      )}
    </div>
  );
}
