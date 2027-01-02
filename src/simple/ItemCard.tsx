import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameTier } from '../lib/gameTier.ts';
import { currentText } from '../lib/gameText.ts';
import { useI18n } from './I18n.tsx';
import type { BoxStats } from './itemStatLines.ts';
import { baseImplicits, baseSize, EMPTY_SOCKET_URL, socketCells } from './art.ts';
import { modTemplate, unwrapped } from '../lib/modTemplate.ts';
// An item drawn the way players read one when they hover it in game or on the trade site: a rarity-coloured name
// band, the base's picture big in the middle, the item level and how many prefix and suffix slots are used, thin gold
// separators, then the modifiers, each with a tag on the left (P1 = prefix, tier 1). Open slots show as faint rows.
// The same box is drawn in the planner, on the step cards' goal and in the in-game overlay. Every box shows its base's
// implicit lines above the modifiers, as the game does (`withImplicits`). Game art: the base's
// picture, and the tooltip's rare name plate and divider line (public/tip/, polish.css); the rest is our CSS.

export type CardRarity = 'normal' | 'magic' | 'rare' | 'unique';

export interface CardLine {
  /** The modifier as it reads, numbers filled in ("+45% to Fire Resistance"). Several lines for a hybrid. */
  readonly lines: readonly string[];
  readonly side?: 'prefix' | 'suffix';
  /** 1 = best; `'essence'` for an essence-only mod with no ordinary tier (see `gameTier`). */
  readonly tier?: GameTier;
  readonly kind?: 'explicit' | 'implicit' | 'rune' | 'enchant' | 'unread' | 'junk' | 'low';
  readonly fractured?: boolean;
  readonly desecrated?: boolean;
  /** A short note after the line, e.g. "or better". */
  readonly note?: string;
  /** The picture of the socket holding the rune (kind 'rune', `socketFillUrl`): drawn on the item's picture. */
  readonly art?: string;
  /** A member of an "any `need` of `count`" group of interchangeable mods: the card draws the members together in one
   *  framed block under a "Any 1 of these 3" head, wherever the first member sits (`key` tells groups apart). */
  readonly group?: { readonly key: number; readonly need: number; readonly count: number };
}

export interface CardItem {
  /** The item the player is aiming for: framed gold, whatever its rarity (the maintainer's colour for a target). */
  readonly goal?: boolean;
  readonly rarity: CardRarity;
  /** The rolled name, when the item has one. */
  readonly name?: string;
  readonly base: string;
  readonly properties?: readonly string[];
  /** The numbers the game prints at the top of an item (damage, attacks per second, DPS, defences: itemStatLines.ts),
   *  and the one-line note on how they were worked out. */
  readonly stats?: BoxStats;
  readonly lines: readonly CardLine[];
  /** How many rune sockets it has, where that matters (sockets.ts): said as a property, the empty ones drawn on the picture. */
  readonly sockets?: number;
  /** The base's picture, when one is known. */
  readonly art?: string;
  /** How many prefix and suffix slots the item uses of how many it has: a line under the picture, and a faint
   *  "any prefix" / "any suffix" row per slot still open. */
  readonly slots?: { readonly prefixes: number; readonly maxPrefixes: number; readonly suffixes: number; readonly maxSuffixes: number };
  /** The open slots are empty on a real item, not room for any mod: they say so. */
  readonly empty?: boolean;
}

const KIND_ORDER = ['enchant', 'rune', 'implicit', 'explicit', 'unread'] as const;

/** A base's implicit lines as card lines ("+(20-30)% to Fire Resistance" on a Ruby Ring), each trimmed. */
export const implicitLinesOf = (base: string | undefined): CardLine[] =>
  baseImplicits(base).map((text) => ({ lines: [text.trim()], kind: 'implicit' as const }));

/** The item's lines with its base's implicits, as the game prints every item: a caller that read the item's own
 *  implicits (a pasted item, whose implicit may have rolled anywhere in its range) keeps them, every other box gets the
 *  base's lines with their ranges. A base the list does not know (a planner family such as "Boots · Dex + Int") gets none. */
export const withImplicits = (item: CardItem): readonly CardLine[] =>
  item.lines.some((l) => l.kind === 'implicit') ? item.lines : [...implicitLinesOf(item.base), ...item.lines];
/** Kinds drawn in the explicit block: a mod below its tier and an unwanted one sit with the wanted ones. */
const inExplicit = (k: CardLine['kind']): boolean => k === undefined || k === 'explicit' || k === 'junk' || k === 'low';

type ModRow = { readonly line: CardLine } | { readonly key: number; readonly need: number; readonly members: readonly CardLine[] };

/** A block's lines as rows: each group's members gathered at its first member's place, so they read as one block. */
export const rowsOf = (lines: readonly CardLine[]): ModRow[] => {
  const rows: ModRow[] = [];
  const seen = new Set<number>();
  for (const l of lines) {
    if (!l.group) { rows.push({ line: l }); continue; }
    const g = l.group;
    if (seen.has(g.key)) continue;
    seen.add(g.key);
    rows.push({ key: g.key, need: g.need, members: lines.filter((x) => x.group?.key === g.key) });
  }
  return rows;
};

const sideOfRow = (r: ModRow): CardLine['side'] => ('line' in r ? r.line.side : r.members[0]?.side);

/** The rows with the open slots among them: an open prefix right after the last prefix, an open suffix at the end, so
 *  each side reads as one block (the game's own order: prefixes, then suffixes). */
export const withOpen = (rows: readonly ModRow[], open: readonly ('prefix' | 'suffix')[]): (ModRow | { readonly open: 'prefix' | 'suffix' })[] => {
  const pre = open.filter((s) => s === 'prefix').map((s) => ({ open: s }));
  const suf = open.filter((s) => s === 'suffix').map((s) => ({ open: s }));
  let at = -1;
  rows.forEach((r, i) => { if (sideOfRow(r) === 'prefix') at = i; });
  if (at < 0) at = rows.findIndex((r) => sideOfRow(r) === 'suffix') - 1;
  if (at < -1) at = rows.length - 1;
  return [...rows.slice(0, at + 1), ...pre, ...rows.slice(at + 1), ...suf];
};

/** The runes the card names, each once, by the words of its line. */
const runeKeys = (item: CardItem): string[] => item.lines.filter((l) => l.kind === 'rune').map((l) => l.lines.join(' '));

/** Runes that joined the card since it was last drawn (not on its first draw): they seat with a short effect
 *  (polish.css), cleared after it has played. */
function useFreshRunes(item: CardItem): ReadonlySet<string> {
  const keys = runeKeys(item).join('\n');
  const prev = useRef<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = keys;
    if (before === null) return;
    const had = new Set(before ? before.split('\n') : []);
    const added = (keys ? keys.split('\n') : []).filter((k) => !had.has(k));
    if (added.length === 0) return;
    setFresh(new Set(added));
    const id = window.setTimeout(() => setFresh(new Set()), 1200);
    return () => window.clearTimeout(id);
  }, [keys]);
  return fresh;
}

/** `first`: the card at the top of the home page, whose picture is often the largest thing on a phone's first screen
 *  (PageSpeed's "largest contentful paint"), so it loads at once instead of lazily. */
export function ItemCard({ item, caption, children, first = false }: { item: CardItem; caption?: string; children?: ReactNode; first?: boolean }) {
  const { t } = useI18n();
  const stats = item.stats?.say?.(t) ?? item.stats;
  const fresh = useFreshRunes(item);
  const socketed = item.lines.filter((l) => l.kind === 'rune' && l.art);
  const lines = withImplicits(item);
  const kinds = KIND_ORDER
    .map((k) => ({ k, g: lines.filter((l) => (k === 'explicit' ? inExplicit(l.kind) : l.kind === k)) }))
    .filter((x) => x.g.length > 0);
  const groups = kinds.map((x) => x.g);
  // The open slots are modifier rows: they join the explicit block, or start their own below the line when the item
  // has none yet (a white base shows its implicit, a line, then its open slots).
  const explicitLast = kinds.length > 0 && kinds[kinds.length - 1]!.k === 'explicit';
  const open = item.slots
    ? [...Array<'prefix'>(Math.max(0, item.slots.maxPrefixes - item.slots.prefixes)).fill('prefix'),
      ...Array<'suffix'>(Math.max(0, item.slots.maxSuffixes - item.slots.suffixes)).fill('suffix')]
    : [];
  const props = [...(item.properties ?? []), ...(item.sockets ? [t('card.sockets', { count: item.sockets })] : []),
    ...(item.slots ? [t('card.slots', { p: item.slots.prefixes, pmax: item.slots.maxPrefixes, s: item.slots.suffixes, smax: item.slots.maxSuffixes })] : [])];
  return (
    <figure className={`ic ic-${item.rarity}${item.art ? ' ic-has-art' : ''}${item.goal ? ' ic-goal' : ''}`} aria-label={`${item.name ? `${item.name}, ` : ''}${currentText().say(item.base)}`}>
      <header className="ic-head">
        {item.name && <div className="ic-name">{item.name}</div>}
        <div className="ic-base">{item.base}</div>
      </header>
      {item.art && (
        <div className="ic-art">
          <span className="ic-pic">
            <img src={item.art} alt="" loading={first ? 'eager' : 'lazy'} decoding="async" fetchPriority={first ? 'high' : 'auto'}
              onError={(e) => { e.currentTarget.closest('.ic-art')?.classList.add('ic-art-missing'); }} />
            {Math.max(socketed.length, item.sockets ?? 0) > 0 && <Sockets item={item} runes={socketed} fresh={fresh} />}
          </span>
        </div>
      )}
      <div className="ic-main">
      <div className="ic-body">
        {props.length > 0 && (
          <>
            <div className="ic-props">{props.map((p) => <div key={p}>{p}</div>)}</div>
            <Sep />
          </>
        )}
        {stats && stats.lines.length > 0 && (
          <>
            <div className="ic-props ic-stats">
              {stats.lines.map((p) => {
                const at = p.indexOf(': ');
                return <div key={p}>{at > 0 ? <>{p.slice(0, at + 2)}<b>{p.slice(at + 2)}</b></> : p}</div>;
              })}
              <div className="ic-stats-note">{stats.note}</div>
            </div>
            <Sep />
          </>
        )}
        {groups.length === 0 && open.length === 0 && <div className="ic-empty">{t('card.empty')}</div>}
        {groups.map((g, gi) => (
          <div key={gi}>
            {gi > 0 && <Sep />}
            <ul className="ic-mods">
              {withOpen(rowsOf(g), gi === groups.length - 1 && explicitLast ? open : []).map((r, i) => ('open' in r ? <OpenRow key={`open-${i}`} side={r.open} empty={item.empty} />
                : 'line' in r ? <ModLi key={i} l={r.line} fresh={fresh} /> : (
                <li key={`g${r.key}`} className={`ic-group${r.members[0]?.side ? ` ic-${r.members[0].side}` : ''}`}>
                  <div className="ic-group-head">{t('card.groupHead', { need: r.need, count: r.members.length })}</div>
                  <ul className="ic-mods">{r.members.map((l, j) => <ModLi key={j} l={l} fresh={fresh} />)}</ul>
                </li>
              )))}
            </ul>
          </div>
        ))}
        {!explicitLast && open.length > 0 && (
          <>
            {groups.length > 0 && <Sep />}
            <ul className="ic-mods">{open.map((side, i) => <OpenRow key={`open-${i}`} side={side} empty={item.empty} />)}</ul>
          </>
        )}
      </div>
      {caption && <figcaption className="ic-cap">{caption}</figcaption>}
      </div>
      {children}
    </figure>
  );
}

/** The runes seated on the picture where the game draws them: on the item's own cell grid (`socketCells`), each socket
 *  one cell wide; the empty ones after them. A base whose size the list does not know gets a grid two cells wide. */
function Sockets({ item, runes, fresh }: { item: CardItem; runes: readonly CardLine[]; fresh: ReadonlySet<string> }) {
  const n = Math.max(runes.length, item.sockets ?? 0);
  const [w, h] = baseSize(item.base) ?? [Math.min(n, 2), Math.ceil(n / 2)];
  const cells = socketCells(n, w, h);
  const at = (i: number) => {
    const [x, y] = cells[i] ?? [0, 0];
    return { left: `${((x + 0.5) / w) * 100}%`, top: `${((y + 0.5) / h) * 100}%`, width: `${(0.8 / w) * 100}%` };
  };
  return (
    <span className="ic-socks" aria-hidden="true" style={{ aspectRatio: `${w} / ${h}` }}>
      {runes.map((l, i) => {
        const k = l.lines.join(' ');
        return (
          <span key={k} className={`ic-sock${fresh.has(k) ? ' fx-new' : ''}`} style={at(i)}>
            <img src={l.art} alt="" />
          </span>
        );
      })}
      {Array.from({ length: n - runes.length }, (_, i) => (
        <span key={`empty-${i}`} className="ic-sock ic-sock-empty" style={at(runes.length + i)}><img src={EMPTY_SOCKET_URL} alt="" /></span>
      ))}
    </span>
  );
}

/** A slot the item still has free: any mod may land there. */
/** One modifier row: the P/S tag with its tier, the words, then its flags and note. */
function ModLi({ l, fresh }: { l: CardLine; fresh: ReadonlySet<string> }) {
  return (
    <li className={`ic-mod ic-${l.kind ?? 'explicit'}${l.kind === 'rune' && fresh.has(l.lines.join(' ')) ? ' fx-new' : ''}${l.side ? ` ic-${l.side}` : ''}${l.fractured ? ' ic-fractured' : ''}${l.desecrated ? ' ic-desecrated' : ''}`}>
      {l.side && (
        <span className="ic-gutter">
          <span className="ic-tier" title={`${l.side === 'prefix' ? 'Prefix' : 'Suffix'}${l.tier === 'essence' ? ', from an essence' : l.tier ? `, tier ${l.tier}` : ''}`}>
            {l.side === 'prefix' ? 'P' : 'S'}{l.tier === 'essence' ? 'E' : l.tier ?? ''}
          </span>
        </span>
      )}
      <span className="ic-text">
        {l.lines.map((t, j) => <span key={j} className="ic-line">{j > 0 && <br />}{t}</span>)}
      </span>
      {(l.note || l.fractured || l.desecrated) && (
        <span className="ic-tags">
          {l.fractured && <span className="ic-flag">fractured</span>}
          {l.desecrated && <span className="ic-flag">desecrated</span>}
          {l.note && <span className="ic-note">{l.note}</span>}
        </span>
      )}
    </li>
  );
}

function OpenRow({ side, empty = false }: { side: 'prefix' | 'suffix'; empty?: boolean | undefined }) {
  const { t } = useI18n();
  return (
    <li className={`ic-mod ic-open ic-${side}`}>
      <span className="ic-gutter"><span className="ic-tier">{side === 'prefix' ? 'P' : 'S'}</span></span>
      <span className="ic-text">{t(empty ? 'card.openEmpty' : side === 'prefix' ? 'card.openPrefix' : 'card.openSuffix')}</span>
    </li>
  );
}

/** The base's implicit lines for the library's and Profit crafts' framed cards, above their modifiers and a line, as the
 *  game prints them. Nothing when the base has none. */
export function ImplicitRows({ base }: { base: string | undefined }) {
  const rows = implicitLinesOf(base);
  if (rows.length === 0) return null;
  return (
    <>
      <div className="ic-sep lib-sep" role="separator" aria-hidden="true"><span /></div>
      <ul className="lib-mods lib-implicits" data-testid="lib-implicits">
        {rows.map((r) => <li key={r.lines[0]} className="ic-implicit">{r.lines[0]}</li>)}
      </ul>
    </>
  );
}

function Sep() {
  return <div className="ic-sep" role="separator" aria-hidden="true"><span /></div>;
}

/** "#% to Fire Resistance" + ["41–45"] → "+(41–45)% to Fire Resistance". One value per "#", in order. */
export function fillValues(text: string, values: readonly string[]): string[] {
  let i = 0;
  // Some templates print the lowest tier's fixed number where higher tiers roll a range ("Adds 1 to #
  // Lightning Damage" has two ranges, the first (1–19) at the top tier; "5% increased Light Radius" beside
  // "+# to Accuracy Rating"): with a value to spare, that number is a placeholder too, or the values land one
  // place off ("Adds 1 to (1–19)", 2026-11-20; "+15 to Accuracy Rating", 2026-12-11). See `modTemplate`.
  return unwrapped(modTemplate(text, values.length)).split('\n').map((line) => line.replace(/#/g, () => {
    const v = values[i++];
    if (v === undefined) return 'X';
    return /[–-]/.test(v) ? `(${v})` : v;
  }));
}
