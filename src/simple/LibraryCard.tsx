// One craft in the library (RecipeLibrary.tsx): its base's art, its mods in their colours, a button per grade with
// its cost, which prices it is at, its opens, the week's trend, Save, and behind a button its costs this week and the
// crafts one mod away (libraryBrowse.ts).
import { useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { GRADES, costWords, gradeTargets, namedIn, type RecipeCost } from './recipes.ts';
import {
  ASKED, NO_FILTERS, cardId, consideredGrades, difficultyOf, eachMod, gradeTiers, leadGrade, modCount, shownGrade, similarTo, statusOf, trendOf, typeWords,
  type Defence, type Entry, type EntryGrade, type EntryMod, type EntryStats, type Filters, type Trend,
} from './libraryBrowse.ts';
import { baseArtUrl, currencyArtUrl } from './art.ts';
import { modAtTierOrBetter } from './libraryRanges.ts';
import { ImplicitRows } from './ItemCard.tsx';
import { useI18n } from './I18n.tsx';
import { anySell, bestProfit, profitOf, signClass, toldProfit, type Profit, type Sells } from './libraryProfit.ts';
import { agoWords } from '../lib/sellPrice.ts';
import { formatIn } from '../lib/currency.ts';
import type { Translator } from '../lib/i18n.ts';
import gameInfo from '../../data/simple/game.json';

/** A compact card shows at most this many lines of mods: a long craft says how many more. */
const COMPACT_MODS = 3;

/** Orbs a craft can be worked out with or without (orbOptions.ts), as its card names them. */
const ORBS: Readonly<Record<'fracture' | 'whittle', string>> = { fracture: 'Fracturing Orb, Forgemarks', whittle: 'Omen of Whittling' };
/** What sets a card apart from another with the same item, mods and tiers (libraryBrowse.ts `apart`), a line each. */
function differsWords(e: Entry, T: Translator): string[] {
  const { t, tp } = T;
  const o = e.options;
  if (!o || !e.differs) return [];
  const out: string[] = [];
  if (e.differs.includes('split')) out.push(t(o.split === 'prefixes' ? 's3.orderPrefixes' : o.split === 'suffixes' ? 's3.orderSuffixes' : 'lib.bothOrders'));
  if (e.differs.includes('spare')) out.push(`${t('s2.slots')}: ${t(o.spare ? 's2.slotsAny' : 's2.slotsEmpty')}`);
  for (const on of [true, false]) {
    const orbs = (['fracture', 'whittle'] as const).filter((k) => e.differs!.includes(k) && o[k] === on).map((k) => ORBS[k]);
    if (orbs.length > 0) out.push(t(on ? 'lib.tried' : 'lib.notTried', { orbs: orbs.join(', ') }));
  }
  if (e.differs.includes('runes')) out.push(tp('lib.runes', o.runes));
  if (e.differs.includes('quality') && o.quality !== undefined) out.push(`${t('quality.box')}: ${o.quality}%`);
  return out;
}

const DEFENCE_KEY: Readonly<Record<Defence, string>> = { str: 'lib.kindArmour', dex: 'lib.kindEvasion', int: 'tag.energy_shield' };

const sideClass = (m: EntryMod): string => (m.desecrated ? 'mc-desecrated' : m.side === 'suffix' ? 'mc-suffix' : 'mc-prefix');

/** "▼ 12% cheaper than on 2026-11-24", or the same, or dearer; past double, what it was then ("3082% dearer" says little). */
export function trendWords(tr: Trend, T: Translator): string {
  if (tr.pct === 0) return T.t('lib.trendSame', { date: tr.since });
  if (tr.pct > 100) return T.t('lib.trendWas', { cost: formatIn({ key: 'divine', label: 'div', perExalt: 1 }, tr.from), date: tr.since });
  return tr.pct < 0 ? T.t('lib.trendDown', { pct: -tr.pct, date: tr.since }) : T.t('lib.trendUp', { pct: tr.pct, date: tr.since });
}

export interface LibraryCardProps {
  readonly e: Entry;
  readonly all: readonly Entry[];
  readonly data: PatchData;
  readonly filters: Filters;
  readonly budget: number | undefined;
  readonly today: string | undefined;
  readonly saved: boolean;
  readonly onSave: (e: Entry) => void;
  readonly onOpen: (e: Entry, gradeId: string, label: string) => void;
  /** What its grades sell for (libraryProfit.ts); absent when the page knows no league to look them up in. */
  readonly sells?: Sells | undefined;
  /** Now, for how long ago a price was checked (RecipeLibrary's clock). */
  readonly now?: number;
  /** The compact card (the library's "Compact" view): picture beside the name, the grades in one row, no small print. */
  readonly compact?: boolean;
  /** Sorts the library: a click on the card's DPS or defence line sorts by it. */
  readonly onSort?: (sort: 'dps' | 'defence') => void;
}

export function LibraryCard({ e, all, data, filters, budget, today, saved, onSave, onOpen, sells, now, compact = false, onSort }: LibraryCardProps) {
  const T = useI18n();
  const { t, tp } = T;
  const [more, setMore] = useState(false);
  const r = e.recipe?.recipe;
  const title = r ? namedIn(T, `recipe.${r.id}`, e.title) : e.title;
  const gradeName = (id: string): string => {
    if (id === ASKED) return t('lib.asked');
    const g = GRADES.find((x) => x.id === id);
    return g ? namedIn(T, `grade.${g.id}`, g.label) : id;
  };
  const art = baseArtUrl((e.base || e.kind?.like) ?? undefined);
  const titleId = cardId(e.key);
  const considered = consideredGrades(e, filters);
  const unknownOnly = budget !== undefined && !considered.some((g) => statusOf(g, budget) === 'within');

  // Which prices each cost is at: one line when every grade's are the same, else one per day.
  const groups: { today: boolean; date: string; grades: string[] }[] = [];
  for (const g of e.grades) {
    if (!g.cost) continue;
    const at = groups.find((x) => x.date === g.cost!.pricesOf);
    if (at) at.grades.push(g.id); else groups.push({ today: !!today && g.cost.pricesOf === today, date: g.cost.pricesOf, grades: [g.id] });
  }
  const namesOf = (ids: string[]): string => ids.map(gradeName).join(', ');
  const pricesLine = groups.length === 1
    ? (groups[0]!.today ? t('lib.pricesToday') : t('lib.pricesOf', { dates: groups[0]!.date }))
    : groups.map((x) => (x.today ? t('lib.pricesTodayFor', { grades: namesOf(x.grades) }) : t('lib.pricesOfFor', { date: x.date, grades: namesOf(x.grades) }))).join(' ');
  const anyOpen = e.grades.some((g) => !g.cost);

  const textOf = (id: string): string => eachMod(e.mods).find((m) => m.id === id)?.text ?? id;
  const capNotes = r ? GRADES.flatMap((g) => {
    const { capped } = gradeTargets(data, r, g.id);
    if (capped.length === 0) return [];
    return [`${gradeName(g.id)}: ${capped.map((c) => (c.why === 'level'
      ? t('lib.capLevel', { mod: textOf(c.modId), tier: c.tierDisplay, level: e.level })
      : t('lib.capAny', { mod: textOf(c.modId), tiers: data.mods.get(c.modId)?.tiers.length ?? c.tierDisplay }))).join('; ')}`];
  }) : [];
  const jewel = e.type === 'Jewels';
  const runeNames = r && r.runes.length ? ` · ${tp('lib.runes', r.runes.length)}` : '';
  const typeName = namedIn(T, `type.${e.type}`, typeWords(e.type));
  const defences = (e.kind?.defences ?? []).map((d) => t(DEFENCE_KEY[d])).join(' + ');
  const differs = differsWords(e, T);
  const lead = leadGrade(e, filters);
  const trend = lead ? trendOf(lead.history) : null;
  const similar = more ? similarTo(e, all) : [];
  const divArt = currencyArtUrl('Divine Orb');

  // The numbers printed on the mods are for one grade: the one the page's "How good the mods must be" switch picks,
  // else the card's leading grade (the cheapest it knows).
  const shown = shownGrade(e, filters);
  const tiers = shown ? gradeTiers(data, e, shown.id) : new Map<string, number>();
  // The finished item's damage per second or defences at that grade; a click sorts the library by it.
  const stat = shown ? statButton(e.stats?.[shown.id], t) : undefined;

  // A compact card always shows the groups first in line for its few rows: "any 1 of these" is what the craft asks.
  const room = COMPACT_MODS - 1;
  const first = [...e.mods.filter((m) => m.anyOf?.members), ...e.mods.filter((m) => !m.anyOf?.members)].slice(0, room);
  const rows = compact && e.mods.length > COMPACT_MODS ? e.mods.filter((m) => first.includes(m)) : e.mods;
  const left = modCount(e.mods) - modCount(rows);
  const wordsOf = (m: EntryMod): string => {
    // A player's craft says each mod's tier itself: one mod can stand in two total resistances, at a tier in each.
    const tier = m.tier ?? tiers.get(m.id);
    return (tier !== undefined ? modAtTierOrBetter(data, m.id, tier, e.level) : null) ?? m.text;
  };
  /** Nothing is better than tier 1. */
  const tierText = (tier: number): string => (tier === 1 ? t('tier.plain', { tier }) : t('lib.tierOrBetter', { tier }));

  return (
    <article className={`lib-card${compact ? ' lib-compact' : ''}`} aria-labelledby={titleId}>
      <header className="lib-band">
        <div className="lib-card-title">
          {/* The name and the picture open the craft too, at the grade its numbers show: a player clicks the card. */}
          <h2 id={titleId}>{shown ? <button type="button" className="lib-title-open" onClick={() => onOpen(e, shown.id, gradeName(shown.id))}>{title}</button> : title}</h2>
        </div>
        <button className={`lib-save${saved ? ' on' : ''}`} aria-pressed={saved} title={t('lib.saveWhere')} aria-label={`${saved ? t('lib.saved') : t('lib.save')}: ${title}`} onClick={() => onSave(e)}>
          <span aria-hidden="true">{saved ? '★' : '☆'}</span><span className="lib-save-word">{saved ? t('lib.saved') : t('lib.save')}</span>
        </button>
      </header>
      {/* The picture opens the craft too, for the mouse: the name is the way in a keyboard and a screen reader use. */}
      <div className={`lib-art${shown ? ' lib-art-open' : ''}`} onClick={shown ? () => onOpen(e, shown.id, gradeName(shown.id)) : undefined}>
        {art && <img src={art} alt={e.base || title} loading="lazy" onError={(ev) => { ev.currentTarget.parentElement?.classList.add('lib-art-missing'); }} />}
      </div>
      {/* Under the picture, as the game's tooltip has it: the base, its kind, its item level. */}
      <div className="lib-ident">
        {e.base && e.base !== title && <p className="lib-base">{e.base}</p>}
        {defences && <p className="lib-base">{defences}</p>}
        {typeName !== title && <p className="lib-sub">{typeName}</p>}
        <p className="lib-sub">{t('lib.ilvl')}: <b>{e.level}</b></p>
      </div>
      {unknownOnly && <p className="lib-unknown">{t('lib.unknown')}</p>}
      <ImplicitRows base={e.base || undefined} />
      <div className="ic-sep lib-sep" role="separator" aria-hidden="true"><span /></div>
      <ul className="lib-mods">
        {rows.map((m, i) => {
          if (m.anyOf?.members) return <AnyOfRow key={`${i}-${m.id}`} need={m.anyOf.need} members={m.anyOf.members} wordsOf={wordsOf} tierText={tierText} />;
          const tier = m.tier ?? tiers.get(m.id);
          return (
            <li key={`${i}-${m.id}`} className={sideClass(m)}>
              <span className="lib-tag" title={tier !== undefined ? tierText(tier) : undefined}>{m.side === 'prefix' ? 'P' : 'S'}{tier ?? ''}</span>
              <span className="lib-mod-text">{wordsOf(m)}{m.tier !== undefined && !r && <span className="lib-tier"> · {tierText(m.tier)}</span>}</span>
            </li>
          );
        })}
        {left > 0 && <li className="lib-more-mods">{tp('lib.moreMods', left)}</li>}
      </ul>
      {stat && (
        <button className={`lib-stat${filters.sort === stat.sort ? ' on' : ''}`} aria-pressed={filters.sort === stat.sort}
          title={t('lib.statSortHint', { sort: t(`lib.${stat.sort}`) })} onClick={() => onSort?.(stat.sort)}>
          {stat.lines.map((l) => <span key={l}>{l}</span>)}
        </button>
      )}
      {/* The pills under the mods: how hard, how many mods and runes, which game patch. */}
      <p className="lib-pills">
        <span className={`lib-diff lib-diff-${difficultyOf(e)}`} title={t('lib.difficultyNote')}>{t(`lib.diff.${difficultyOf(e)}`)}</span>
        <span className="lib-pill">{tp('lib.mods', modCount(e.mods))}{runeNames}</span>
        {e.worn && <span className="lib-pill lib-worn" title={t('lib.wornTitle', { date: e.worn.read })}>{t('lib.wornPill', { by: e.worn.by.toLocaleString(), of: e.worn.of.toLocaleString() })}</span>}
        <span className="lib-pill">{t('lib.patchPill', { patch: gameInfo.patch })}</span>
      </p>
      {differs.length > 0 && <ul className="lib-differs">{differs.map((x) => <li key={x}>{x}</li>)}</ul>}
      <p className="lib-grades-label">{t('lib.openHint')}</p>
      <div className="lib-grades">
        {e.grades.map((g) => {
          const over = statusOf(g, budget) === 'over';
          const chosen = filters.grade === g.id;
          return (
            <button key={g.id} className={`lib-grade${over ? ' over' : ''}${chosen ? ' on' : ''}${g.cost ? '' : ' lib-grade-todo'}`} onClick={() => onOpen(e, g.id, gradeName(g.id))}>
              <span className="lib-grade-label">{gradeName(g.id)}</span>
              {g.cost
                ? <span className="lib-cost">{divArt && <img className="lib-orb" src={divArt} alt="" width={22} height={22} />}{costWords(g.cost, T)}{over && <span className="lib-over"> · {t('lib.over')}</span>}</span>
                : compact
                  ? <span className="lib-work" title={t('lib.work')}><span aria-hidden="true">{t('lib.workShort')}</span><span className="s-sr">{t('lib.work')}</span></span>
                  : <span className="lib-work">{t('lib.work')}</span>}
              {sells && <GradeSell p={profitOf(e, g, sells)} divine={g.cost?.divine} />}
            </button>
          );
        })}
      </div>
      {/* A cost of another day says which: the day's prices move it, and the plan opens at today's. */}
      {groups.some((g) => !g.today) && <p className="lib-fine lib-prices">{pricesLine}</p>}
      {sells && !compact && (more || bestProfit(e, filters, sells) || anySell(e, filters, sells)) && <SellLine e={e} filters={filters} sells={sells} gradeName={gradeName} now={now ?? 0} />}
      {!compact && <div className="lib-foot">
        <p className="lib-meta">
          <span className={e.source === 'pick' ? 'lib-badge-pick' : 'lib-badge-player'}>{e.source === 'pick' ? t('lib.badgePick') : t('lib.badgePlayer')}</span>
          {e.opens > 0 && <span>{tp('lib.opens', e.opens)}</span>}
          {trend && <span className={trend.pct < 0 ? 'lib-down' : trend.pct > 0 ? 'lib-up' : ''}>{trendWords(trend, T)}</span>}
        </p>
        <button className="lib-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>{t('lib.details')}</button>
      </div>}
      {more && (
        <div className="lib-small">
          {shown && r && <p className="lib-fine lib-tag-note">{t('lib.numbersFor', { grade: gradeName(shown.id) })}</p>}
          {capNotes.length > 0 && <ul className="lib-caps">{capNotes.map((n) => <li key={n}>{n}</li>)}</ul>}
          {jewel && <p className="lib-fine">{t('lib.jewel')}</p>}
          <p className="lib-fine">
            {groups.length > 0 && groups.every((g) => g.today) && `${pricesLine} `}
            {anyOpen && t('lib.notYet')}
          </p>
        </div>
      )}
      {more && <Details e={e} lead={lead} similar={similar} gradeName={gradeName} onOpen={onOpen} />}
    </article>
  );
}

/** A group in a player's craft, one line: "Any 1 of these 3:" and its mods, in their own colours, all of them. */
function AnyOfRow({ need, members, wordsOf, tierText }: {
  need: number; members: readonly EntryMod[]; wordsOf: (m: EntryMod) => string; tierText: (tier: number) => string;
}) {
  const { t } = useI18n();
  const sides = [...new Set(members.map((m) => (m.side === 'prefix' ? 'P' : 'S')))].join('/');
  const tier = members.every((m) => m.tier === members[0]!.tier) ? members[0]!.tier : undefined;
  return (
    <li className={`lib-any ${sideClass(members[0]!)}`}>
      <span className="lib-tag" title={tier !== undefined ? tierText(tier) : undefined}>{sides}{tier ?? ''}</span>
      <span className="lib-mod-text">
        <b>{t('card.groupHead', { need, count: members.length })}</b>{tier !== undefined && <span className="lib-tier"> · {tierText(tier)}</span>}
        {members.map((m) => (
          <span key={m.id} className={`lib-any-mod ${sideClass(m)}`}>{wordsOf(m)}{tier === undefined && m.tier !== undefined && <span className="lib-tier"> · {tierText(m.tier)}</span>}</span>
        ))}
      </span>
    </li>
  );
}

/** In divine at the cost's own rate, as the card's costs are (one unit per view). */
const inDiv = (exalts: number, divine: number): string => formatIn({ key: 'divine', label: 'div', perExalt: divine }, exalts);

/** Under a grade's cost: "sells ~2.4 div · +0.8 div". Text and sign, never colour alone. */
function GradeSell({ p, divine }: { p: Profit | null; divine: number | undefined }) {
  const T = useI18n();
  if (!p || !divine) return null;
  const n = inDiv(Math.abs(p.profit), divine);
  // A bound's own sign: "≥ +0.8 div" (a cost of "at most"), "≤ −0.8 div" (a cost of "at least").
  const signed = `${p.bound === 'lower' ? '≥ ' : p.bound === 'upper' ? '≤ ' : ''}${p.profit >= 0 ? '+' : '−'}${n}`;
  return (
    <span className={`lib-sell${signClass(p) ? ` ${signClass(p)}` : ''}`}>
      {T.t('lib.sellsShort', { price: inDiv(p.price, divine), profit: signed })}
    </span>
  );
}

/** One line under the grades: the best profit, with its price's age; or that no player has checked one yet. */
function SellLine({ e, filters, sells, gradeName, now }: { e: Entry; filters: Filters; sells: Sells; gradeName: (id: string) => string; now: number }) {
  const T = useI18n();
  const { t } = T;
  // Only a profit whose sign is known is said in words: a bound on the wrong side of the price can't tell (`signKnown`).
  const best = toldProfit(e, filters, sells);
  const rate = e.grades.find((g) => g.cost)?.cost?.divine;
  if (!best) {
    const s = anySell(e, filters, sells);
    if (s && rate) return <p className="lib-sell-line">{t('lib.sellCantTell', { price: inDiv(s.price, rate), ago: agoWords(s.at, now, t) })}</p>;
    // How to get a price is said once above the list (RecipeLibrary), not on every card.
    return <p className="lib-sell-line lib-fine">{t('lib.sellNoneShort')}</p>;
  }
  const g = e.grades.find((x) => x.id === best.gradeId)!;
  const div = g.cost!.divine;
  const key = best.profit >= 0 ? (best.bound === 'exact' ? 'lib.sellUp' : 'lib.sellUpAtLeast') : (best.bound === 'exact' ? 'lib.sellDown' : 'lib.sellDownAtLeast');
  const who = best.sell.players > 1 ? t('lib.sellPlayers', { n: best.sell.players }) : t('lib.sellOnePlayer');
  return (
    <p className={`lib-sell-line ${best.profit >= 0 ? 'lib-gain' : 'lib-loss'}`}>
      {e.grades.length > 1 && <b>{gradeName(best.gradeId)}: </b>}
      {t(key, { price: inDiv(best.price, div), profit: inDiv(Math.abs(best.profit), div), ago: agoWords(best.sell.at, now, t), who })}
    </p>
  );
}

function Details({ e, lead, similar, gradeName, onOpen }: {
  e: Entry; lead: EntryGrade | undefined; similar: ReturnType<typeof similarTo>; gradeName: (id: string) => string;
  onOpen: (e: Entry, gradeId: string, label: string) => void;
}) {
  const T = useI18n();
  const { t } = T;
  const days = lead?.history ?? [];
  const divOf = (d: { cost: number; divine: number }): number => d.cost / d.divine;
  const top = Math.max(...days.map(divOf), 0);
  const words = (c: RecipeCost): string => costWords(c, T);
  const asCost = (d: { cost: number; divine: number; date: string }): RecipeCost => ({ exalts: d.cost, divine: d.divine, div: divOf(d), bound: lead!.cost?.bound ?? 'exact', pricesOf: d.date });
  return (
    <div className="lib-details">
      <h3>{t('lib.week')}{lead && e.grades.length > 1 ? ` · ${gradeName(lead.id)}` : ''}</h3>
      {days.length < 2 ? <p className="lib-fine">{t('lib.weekNone')}</p> : (
        <>
          <ol className="lib-bars">
            {days.map((d) => (
              <li key={d.date} title={`${d.date}: ${words(asCost(d))}`}>
                <span className="lib-bar" style={{ height: `${top > 0 ? Math.max(4, Math.round((divOf(d) / top) * 100)) : 4}%` }} />
                <span className="lib-bar-day">{d.date.slice(5)}</span>
              </li>
            ))}
          </ol>
          <p className="lib-fine">{t('lib.weekNote')}</p>
        </>
      )}
      <h3>{t('lib.similar')}</h3>
      {similar.length === 0 ? <p className="lib-fine">{t('lib.similarNone')}</p> : (
        <>
          <p className="lib-fine">{t('lib.similarNote')}</p>
          <ul className="lib-similar">
            {similar.map((s) => {
              const g = leadGrade(s.entry, NO_FILTERS) ?? s.entry.grades[0]!;
              return (
                <li key={s.entry.key}>
                  <button onClick={() => onOpen(s.entry, g.id, gradeName(g.id))}>
                    <span><span className={sideClass(s.in)}>{s.in.text}</span> {t('lib.instead', { out: s.out.text })}</span>
                    <span className="lib-cost">{g.cost ? words(g.cost) : t('lib.work')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}


/** The card's one stat line: "DPS 231.4–262.8" for a weapon, "Armour 412–455 · Evasion …" for armour; with the sort a
 *  click picks. Undefined when the item shows neither. */
function statButton(s: EntryStats | undefined, t: (key: string, params?: Record<string, string | number>) => string):
  { sort: 'dps' | 'defence'; lines: string[] } | undefined {
  if (!s) return undefined;
  const span = (a: string, b: string): string => (a === b ? a : `${a}–${b}`);
  const int = (n: number): string => Math.round(n).toLocaleString('en-US');
  if ((s.high.totalDps ?? 0) > 0 && s.low.totalDps !== undefined && s.high.totalDps !== undefined) {
    return { sort: 'dps', lines: [t('lib.statDps', { value: span(s.low.totalDps.toFixed(1), s.high.totalDps.toFixed(1)) })] };
  }
  const lines: string[] = [];
  const def = (key: string, a: number | undefined, b: number | undefined): void => {
    if (a !== undefined && b !== undefined && b > 0) lines.push(t(key, { value: span(int(a), int(b)) }));
  };
  def('card.stat.armour', s.low.armour, s.high.armour);
  def('card.stat.evasion', s.low.evasion, s.high.evasion);
  def('card.stat.es', s.low.es, s.high.es);
  def('card.stat.ward', s.low.ward, s.high.ward);
  return lines.length ? { sort: 'defence', lines } : undefined;
}
