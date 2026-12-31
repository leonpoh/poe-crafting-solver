// The base box: type a game base's name ("Bladed Shoes") or the kind of item ("boots"), pick from the list, each
// base with its picture. Or "Browse pictures": the kinds of item as buttons across the top, and every base of the
// chosen kind as a picture with its name and the item level it first drops at, highest first.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { searchBases, type BaseHit } from './baseSearch.ts';
import { useI18n } from './I18n.tsx';
import { baseArtUrl, baseDropLevel } from './art.ts';
import { namedIn } from './recipes.ts';

/** Every base of every family, once each by name (a base two families share goes to the first), grouped by kind. */
export function basesByCategory(data: PatchData, families: readonly { id: string }[], kindOf: (id: string) => string): Map<string, BaseHit[]> {
  const out = new Map<string, BaseHit[]>();
  const seen = new Set<string>();
  for (const { id } of families) {
    const b = data.bases.get(id);
    if (!b) continue;
    const list = out.get(b.category) ?? [];
    for (const name of b.bases ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      list.push({ id, name, kind: kindOf(id) });
    }
    out.set(b.category, list);
  }
  for (const list of out.values()) list.sort((a, b) => (baseDropLevel(b.name) ?? 0) - (baseDropLevel(a.name) ?? 0) || a.name.localeCompare(b.name));
  return out;
}

function Pic({ name, size }: { name: string; size: number }) {
  const src = baseArtUrl(name);
  return src
    ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
    : <span style={{ width: size, height: size, display: 'inline-block' }} />;
}

export function BasePicker({ label, data, families, kindOf, current, currentId, onPick }: {
  /** The box's label, drawn above it ("Base, by its in-game name"). */
  label?: string;
  data: PatchData;
  families: readonly { id: string }[];
  kindOf: (id: string) => string;
  /** What the box shows when the player isn't typing: the picked base's name. */
  current: string;
  /** The picked base's family: the picture grid opens on its kind. */
  currentId?: string;
  onPick: (hit: BaseHit) => void;
}) {
  const T = useI18n();
  const { t } = T;
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [browse, setBrowse] = useState(false);
  const [cat, setCat] = useState<string | null>(null);
  const listId = useId();
  const gridId = useId();
  const inputId = useId();
  const box = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  // Focus we hand back to the box (after a grid pick, or Escape) must not clear what it shows.
  const quiet = useRef(false);
  const refocus = (): void => { quiet.current = true; box.current?.focus({ preventScroll: true }); quiet.current = false; };
  const hits = useMemo(() => (query === null ? [] : searchBases(data, families, kindOf, query)), [data, families, kindOf, query]);
  const groups = useMemo(() => (browse ? basesByCategory(data, families, kindOf) : new Map<string, BaseHit[]>()), [browse, data, families, kindOf]);
  const shownCat = cat ?? (currentId ? data.bases.get(currentId)?.category : undefined) ?? [...groups.keys()][0];
  const open = query !== null && hits.length > 0;
  const pick = (hit: BaseHit): void => { onPick(hit); setQuery(null); setActive(0); if (browse) { setBrowse(false); refocus(); } };
  // The grid opens with the picked base in view.
  useEffect(() => { if (browse) { const el = grid.current?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' }); } }, [browse, shownCat]);
  const kindName = (c: string): string => namedIn(T, `type.${c}`, c.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
  const level = (name: string): string => { const n = baseDropLevel(name); return n === undefined ? '' : t('base.drops', { level: n }); };

  return (
    <div className="s-basepick">
      {label && <label htmlFor={inputId} className="s-basepick-label">{label}</label>}
      <div className="s-basepick-row">
        <input id={inputId} ref={box} type="text" role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          placeholder={t('base.placeholder')}
          value={query ?? current}
          onFocus={(e) => { if (quiet.current) return; setQuery(''); e.target.select(); }}
          // Picking a base leaves the cursor in the box, so a second click or the next letter brings no focus of its own.
          onClick={() => { if (query === null) setQuery(''); }}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onBlur={() => setTimeout(() => setQuery(null), 150)}
          onKeyDown={(e) => {
            if (query === null && (e.key === 'ArrowDown' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey))) { setQuery(''); return; }
            if (!open) { if (e.key === 'Escape') setQuery(null); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); const h = hits[active]; if (h) pick(h); }
            else if (e.key === 'Escape') { setQuery(null); }
          }} />
        <button type="button" className={`s-basepick-browse${browse ? ' on' : ''}`} aria-expanded={browse} aria-controls={gridId}
          onClick={() => setBrowse((b) => !b)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
          {t('base.browse')}
        </button>
      </div>
      {open && (
        <ul id={listId} role="listbox" className="s-basepick-list">
          {hits.map((h, i) => (
            <li key={`${h.id}|${h.name}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              className={i === active ? 'on' : undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }}
              onMouseEnter={() => setActive(i)}>
              <Pic name={h.name} size={30} />
              <span className="s-basepick-name"><span>{h.name}</span> <span className="s-muted">{h.kind}{level(h.name) ? ` · ${level(h.name)}` : ''}</span></span>
            </li>
          ))}
        </ul>
      )}
      {query !== null && query.trim().length >= 2 && hits.length === 0 && <p className="s-fine">{t('base.none')}</p>}
      {browse && (
        <div id={gridId} className="s-basegrid-wrap" onKeyDown={(e) => { if (e.key === 'Escape') { setBrowse(false); refocus(); } }}>
          <div className="s-basegrid-cats" role="group" aria-label={t('base.kinds')}>
            {[...groups.keys()].map((c) => [c, kindName(c)] as const).sort((a, b) => a[1].localeCompare(b[1])).map(([c, name]) => (
              <button key={c} type="button" className="lib-chip" aria-pressed={c === shownCat} onClick={() => setCat(c)}>
                {name}
              </button>
            ))}
          </div>
          <p className="s-fine">{t('base.gridNote')}</p>
          <ul className="s-basegrid" ref={grid}>
            {(groups.get(shownCat ?? '') ?? []).map((h, i, all) => (
              <li key={h.name}>
                <button type="button" className={`s-basegrid-item${h.name === current ? ' on' : ''}`} aria-pressed={h.name === current} title={h.kind}
                  aria-label={level(h.name) ? `${h.name}, ${level(h.name)}` : h.name} onClick={() => pick(h)}>
                  {/* The level only where it changes: a run of bases at one level reads at a glance. */}
                  {baseDropLevel(h.name) !== undefined && (i === 0 || baseDropLevel(all[i - 1]!.name) !== baseDropLevel(h.name)) && <i>{level(h.name)}</i>}
                  <Pic name={h.name} size={64} />
                  <span>{h.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
