// Fracture first's step 0 after the roll (fractureFirst.ts): top the item up to four mods, a Fracturing Orb, then
// Annulments, drawn as step cards like every other move, from the item the roll finished. Until 2026-12-10 only the
// roll had cards: its last said "Step done! Go on to goal 2", and goal 2 opened on the mod fractured with no card
// spending a Fracturing Orb (a player's report). Split from LevelLadder.tsx, which is past the size files keep under.
import { phrase } from '../lib/gameText.ts';
import type { SideCounts } from '../../packages/engine/src/types.ts';
import { useEffect, type ReactNode } from 'react';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import type { Caps, ItemLook } from './StateStrip.tsx';
import { fillOrbs, ZERO_ORB_NAMES } from './fractureFirst.ts';
import { tickKey, useRecipe, type RecipeLevel } from './recipeContext.ts';

/** An item as the cards draw it. */
export interface LockItem {
  readonly rarity: EnginePolicyNode['rarity']; readonly lines: readonly MiniLine[];
  /** The mod is locked already, and `lines` are what is left to annul (the overlay read it): nothing to top up. */
  readonly locked?: true;
}

/** One lock-in card: the item, the move, its results. */
export interface LockCard {
  readonly kind: 'fill' | 'fracture' | 'annul';
  readonly from: LockItem;
  /** The item's other mods can sit on either side (`from` draws them with none), so its slots in use are left unsaid. */
  readonly loose?: true;
  /** The orbs the move uses, in order (game names). */
  readonly orbs: readonly string[];
  /** Where the roll can end on items that need different numbers of Exalted Orbs: the fewest and the most. */
  readonly many?: readonly [number, number];
  readonly outs: readonly { readonly p: number; readonly item: LockItem; readonly fail?: true }[];
}

const kept = (ls: readonly MiniLine[]) => ls.filter((l) => !l.removed).map(({ added: _a, ...l }) => l);

/**
 * The cards from the item the roll finished (`item`) to the Rare holding only the mod, fractured. `lock` is the
 * mod's line as the cards name it. The orb locks one of the item's mods, each taken as equally likely (an
 * ASSUMPTION, the one step 0's price makes: fractureFirst.ts); a lock on anything else is a dead item. `ends`: every item
 * the roll can finish as, where the player has not said which.
 */
export function lockCards(item: LockItem, lock: (l: MiniLine) => boolean, ends: readonly { readonly rarity: LockItem['rarity']; readonly mods: number }[] = [], onMagic?: SideCounts): LockCard[] {
  const cards: LockCard[] = [];
  let lines = kept(item.lines);
  const orbs = (item.locked ? [] : fillOrbs(item.rarity, lines.length, onMagic)).map((o) => ZERO_ORB_NAMES[o] ?? o);
  if (orbs.length) {
    const filled: MiniLine[] = [...lines, ...orbs.map((): MiniLine => ({ t: 'Any mod', k: 'junk', added: true }))];
    // Rare endings differ only in how many Exalted Orbs they take; a Magic one takes other orbs, so its card names them.
    const need = ends.every((e) => e.rarity === 'rare') ? ends.map((e) => fillOrbs(e.rarity, e.mods, onMagic).length) : [];
    const [min, max] = [Math.min(...need), Math.max(...need)];
    cards.push({ kind: 'fill', from: { rarity: item.rarity, lines }, orbs, ...(need.length && min < max ? { many: [min, max] as const } : {}), outs: [{ p: 1, item: { rarity: 'rare', lines: filled } }] });
    lines = kept(filled);
  }
  const k = lines.length;
  const at = lines.findIndex(lock);
  const other = lines.findIndex((_, i) => i !== at);
  const lockAt = (i: number): MiniLine[] => lines.map((l, j) => (j === i ? { ...l, fractured: true } : l));
  cards.push({
    kind: 'fracture', from: { rarity: 'rare', lines }, orbs: ['Fracturing Orb'],
    outs: [
      { p: 1 / k, item: { rarity: 'rare', lines: lockAt(at) } },
      { p: 1 - 1 / k, item: { rarity: 'rare', lines: lockAt(other) }, fail: true },
    ],
  });
  const locked = lockAt(at);
  cards.push({
    kind: 'annul', from: { rarity: 'rare', lines: locked }, orbs: Array.from({ length: k - 1 }, () => 'Orb of Annulment'),
    outs: [{ p: 1, item: { rarity: 'rare', lines: locked.map((l, j) => (j === at ? l : { ...l, removed: true })) } }],
  });
  return cards;
}

/**
 * The slots in use, only where every mod's side is known: the orbs that fill the item add mods to either side, and the card said
 * "Prefixes 0 of 3 · Suffixes 2 of 3" of an item with four (2026-12-30).
 */
const capsOf = (lines: readonly MiniLine[], caps: Caps | undefined): Caps | undefined => (lines.every((l) => l.removed || l.side) ? caps : undefined);

const pct = (p: number): string => `${Math.round(p * 100)}%`;

/** The lock-in's cards, numbered on from the roll's, one at a time or all at once like the rest of the ladder. */
export function LockInBand({ cards, spots, cur, whole, no, idp, look, caps, icons, nav, to, toStart, onDone, lockName, next, success, part, level, bought = false, listed = 'Then lock it in', end }: {
  cards: readonly LockCard[]; spots: readonly string[]; cur: string | undefined; whole: boolean; no: number; idp: string;
  /** Which part of the craft this is, and the level after the roll's last: the recipe's step list orders by them. */
  part: number; level: number;
  look: ItemLook; caps: Caps; icons: (label: string) => ReactNode;
  nav: (where: 'top' | 'bottom') => ReactNode;
  /** Show the card at spot `to`. */
  to: (spot: string) => void;
  toStart: () => void;
  /** The lock is in: on to the next part, with the item. */
  onDone: (item: LockItem) => void;
  /** `next`: the number of the part after this one. */
  lockName: string; next: number;
  /** How often the orb locks the mod, as step 0 is priced. */
  success: number;
  /** The item was bought, not rolled: a bad lock means buying another. */
  bought?: boolean;
  /** What the recipe's step list calls these cards. */
  listed?: string;
  /** What the last card's result says, where it does not finish a part (ClearBought.tsx). */
  end?: ReactNode;
}) {
  const recipe = useRecipe();
  const numOf = (i: number): string => spots[i]!.replace('-', '.');
  const moveWords = (c: LockCard): string => (c.many ? `Exalted Orbs until it has 4 mods (${c.many[0]}–${c.many[1]})` : c.kind === 'fill' ? fillWords(c.orbs) : c.kind === 'fracture' ? 'Fracturing Orb' : `${c.orbs.length} ${c.orbs.length === 1 ? 'Orb' : 'Orbs'} of Annulment`);
  // As a recipe, the step list and the move count name these cards too: until 2026-12-20 they listed only the roll,
  // so step 0 read as rolling the mod with no Fracturing Orb (a player's report).
  const reported: RecipeLevel | null = recipe.on ? {
    part, level, title: listed,
    rows: cards.map((c, i) => ({ id: `${idp}-${spots[i]}`, num: numOf(i), move: moveWords(c), main: true,
      item: { rarity: c.from.rarity === 'normal' || c.from.rarity === 'magic' ? c.from.rarity : 'rare',
        lines: c.from.lines.map((l) => ({ t: l.t, k: l.k, side: l.side, ...(l.fractured ? { fractured: true } : {}), ...(l.desecrated ? { desecrated: true } : {}) })) } })),
  } : null;
  const reportSig = reported ? JSON.stringify(reported) : '';
  const reportKey = `${idp}|lock`;
  const { report } = recipe;
  useEffect(() => {
    report(reportKey, reportSig ? JSON.parse(reportSig) as RecipeLevel : null);
    return () => report(reportKey, null);
  }, [report, reportKey, reportSig]);
  const shown = cards.map((c, i) => ({ c, i })).filter(({ i }) => whole || cur === spots[i]);
  if (shown.length === 0) return null;
  const tries = Math.round(1 / success);
  const card = (c: LockCard, i: number) => {
    const title = c.kind === 'fill' ? 'Top it up to four mods' : c.kind === 'fracture' ? phrase('Lock in {mod}', { mod: lockName }) : 'Annul the other mods';
    const use = moveWords(c);
    const tk = tickKey(part, { num: numOf(i), move: use });
    const done = recipe.ticked.has(tk);
    const does = c.kind === 'fill' ? 'A Fracturing Orb needs a Rare with at least four mods. Any mod will do here.'
      : c.kind === 'fracture' ? 'Locks one of the item’s mods for good. Each mod is taken as equally likely: an estimate.'
        : 'Each removes a random mod that isn’t fractured, so the locked mod stays.';
    const meta = c.kind === 'fracture' ? `about ${tries} ${tries === 1 ? 'try' : 'tries'}` : '';
    return (
      <div key={c.kind} className={`lv-box${whole ? '' : ' lv-one'}`}>
        {!whole && nav('top')}
        <header className="lv-head">
          <span className="lv-stepno">Step {spots[i]!.replace('-', '.')}</span>
          <b className="lv-title">{title}</b>
          {meta && <span className="lv-meta">{meta}</span>}
        </header>
        <ol className="fl">
          <li id={`${idp}-${spots[i]}`} className={`fl-step fl-lock${recipe.on && done ? ' fl-ticked' : ''}`} {...(recipe.on ? { 'data-recipe-row': numOf(i) } : {})}>
            <div className="fl-from">
              {recipe.on && (
                <button type="button" className="fl-tick" aria-pressed={done} onClick={() => recipe.tick(tk, !done)}
                  aria-label={`Move ${numOf(i)}: ${done ? 'Done, click to untick' : 'Done? Tick it when you have made this move'}`}
                  title={done ? 'Done. Click to untick.' : 'Tick when you’ve made this move'}>
                  <span className="fl-tick-box" aria-hidden="true">{done ? '✓' : ''}</span>{numOf(i)}
                  <span className="fl-tick-word">{done ? 'Done' : 'Done?'}</span>
                </button>
              )}
              <MiniCard rarity={c.from.rarity} base={look.base} lines={c.from.lines} art={look.art} level={look.itemLevel} caps={capsOf(c.from.lines, c.loose ? undefined : caps)} sockets={look.sockets} />
            </div>
            <div className="fl-orb">
              <span className="fl-plus">+</span>
              <span className="sc-icons">{icons([...new Set(c.orbs)].join(' + '))}</span>
              <b>{use}</b>
              <span className="fl-effect">{does}</span>
              {/* The search for a base to fracture can't ask for four mods over both sides, only for no more (stepZeroWays.ts). */}
              {bought && c.kind === 'fracture' && !cards.some((x) => x.kind === 'fill') && <span className="fl-effect">If yours has fewer than four mods, use Exalted Orbs until it has four.</span>}
              <svg viewBox="0 0 60 14" width="60" height="14" aria-hidden="true"><path d="M2 7 H54 M48 2 L55 7 L48 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <ul className="fl-outs">
              {c.outs.map((o, k) => (
                <li key={k} className={`fl-out ${o.fail ? 'fl-restart fl-over-card' : i === cards.length - 1 ? 'fl-done' : 'fl-progress'} fl-go`}>
                  <div className="fl-pct">
                    {c.kind === 'fracture' ? '≈' : ''}{pct(o.p)}
                    {o.fail && <span className="fl-over-tag">Start over</span>}
                    <span className="fl-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(2, o.p * 100))}%` }} /></span>
                  </div>
                  <MiniCard rarity={o.item.rarity} base={look.base} lines={o.item.lines} art={look.art} level={look.itemLevel} caps={capsOf(o.item.lines, caps)} sockets={look.sockets} />
                  <div className="fl-next">
                    {o.fail ? (
                      <div className="fl-over">
                        <span className="fl-over-why">{'Another mod got locked. The plan starts over from here.'}{!bought && <>{' '}{`Set this item aside and take a new white ${look.base}.`}</>}</span>
                        <button type="button" className="fl-over-go" onClick={toStart}><span aria-hidden="true">↺ </span>{bought ? 'Buy another' : `Start over at ${no}.1`}</button>
                      </div>
                    ) : i === cards.length - 1 ? end ?? (
                      <><b className="fl-done">{`Part ${next - 1} done!`}</b> <button className="sc-link" onClick={() => onDone({ rarity: 'rare', lines: o.item.lines.filter((l) => !l.removed) })}>{`Go on to part ${next}`}</button></>
                    ) : (
                      <>{`Next: ${moveWords(cards[i + 1]!)}`} <button className="sc-link" onClick={() => to(spots[i + 1]!)}>{numOf(i + 1)}</button></>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </li>
        </ol>
        {!whole && nav('bottom')}
      </div>
    );
  };
  return <li className="lv-level lv-lock">{shown.map(({ c, i }) => card(c, i))}</li>;
}

/** "Regal Orb, then 2 Exalted Orbs". */
function fillWords(orbs: readonly string[]): string {
  const runs: [string, number][] = [];
  for (const o of orbs) {
    const last = runs.at(-1);
    if (last && last[0] === o) last[1]++; else runs.push([o, 1]);
  }
  return runs.map(([o, n]) => (n > 1 ? `${n} ${o.replace(/^Orb of/, 'Orbs of').replace(/Orb$/, 'Orbs')}` : o)).join(', then ');
}
