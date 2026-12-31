// A step of the craft as the item itself: one small card per state the item passes through, its prefix
// and suffix slots drawn, what to use there, and where each result takes it. States a player can't tell
// apart are merged, so the strip stays short.
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { WalkStep } from './words.ts';
import { chanceWords, modWords, MARK_LINE } from './words.ts';
import { ItemCard, type CardItem, type CardLine } from './ItemCard.tsx';
import type { GameTier } from '../lib/gameTier.ts';
import type { CardSocket } from './sockets.ts';
import type { MiniLine } from './MiniCard.tsx';
import { asMade } from './essenceCarried.ts';
import { isSpare } from './lowRoll.ts';

type Slot = { kind: 'want'; text: string; tier?: number; carved?: boolean } | { kind: 'low'; text: string } | { kind: 'junk'; carved?: boolean } | { kind: 'empty' };

/**
 * Whether `x` is the mod a bone placed. The state names it by its words, which an essence's copy of the mod shares: a bone
 * never places that one, so it is the other copy, on the item at its tier or below it (`blocked`). A ring's Rarity of Items found
 * is a prefix and a suffix: the state says which side the bone's is on (the untouched suffix was drawn green, 2026-12-29).
 */
export const isCarved = (n: EnginePolicyNode, x: PolicyMod): boolean => {
  if (n.boneId !== undefined && x.id !== undefined) return x.id === n.boneId;
  const it = (y: PolicyMod): boolean => y.text === n.desecratedTarget && (n.desecratedSide === undefined || y.type === n.desecratedSide);
  return it(x) && x === ([...n.present, ...n.blocked].find((y) => it(y) && !y.essence) ?? n.present.find(it));
};

/**
 * Whether `x` is the mod an orb locked: by its side too, where the item holds these words on both, and by where it came from, where
 * it holds an Essence's copy and a rolled one. Both were drawn locked, and an Orb of Annulment that took the low rolled one off
 * showed nothing removed (2026-12-30).
 */
export const isLocked = (n: EnginePolicyNode, x: PolicyMod): boolean => {
  if (n.lockedIds !== undefined && x.id !== undefined) return n.lockedIds.includes(x.id);
  const all = [...n.present, ...n.blocked, ...(n.obstacles ?? [])].filter((y) => y.text === n.fracturedTarget && (n.fracturedSide === undefined || y.type === n.fracturedSide));
  return x === (all.find((y) => (y.essence !== undefined) === (n.fracturedMade === true)) ?? all[0]);
};

/** The slots of one side, wanted mods first, then mods below tier, then unwanted ones, then empty. */
function slotsOf(n: EnginePolicyNode, side: 'prefix' | 'suffix', cap: number, slotOf?: ItemLook['slotOf']): Slot[] {
  const mine = (list: readonly PolicyMod[]) => list.filter((x) => x.type === side);
  // An essence's copy of a mod the item also holds rolled is junk, as the step cards say: the finished item said Life twice (2026-12-30).
  const spare = (x: PolicyMod): boolean => isSpare(n, x, { slotOf }, [modWords(x.text)]);
  const out: Slot[] = [
    // The wanted mod a Desecration placed is drawn desecrated, as the game draws it.
    ...mine(n.present).filter((x) => !spare(x)).map((x): Slot => (x.extra ? { kind: 'junk', ...(isCarved(n, x) ? { carved: true } : {}) } : { kind: 'want', text: modWords(x.text), ...(x.tier ? { tier: x.tier } : {}), ...(isCarved(n, x) ? { carved: true } : {}) })),
    // On a finished item every wanted mod is there, so a low roll beside them is a mod you did not ask for.
    ...mine(n.blocked).map((x): Slot => (n.isGoal ? { kind: 'junk', ...(isCarved(n, x) ? { carved: true } : {}) } : { kind: 'low', text: modWords(x.text) })),
    ...mine(n.present).filter(spare).map((): Slot => ({ kind: 'junk' })),
    ...mine(n.obstacles ?? []).map((): Slot => ({ kind: 'junk' })),
  ];
  const junk = side === 'prefix' ? n.junkPrefixes : n.junkSuffixes;
  for (let i = 0; i < junk; i++) out.push({ kind: 'junk' });
  // A desecrated junk mod may be an unwanted sibling (an obstacle) as well as plain junk: mark one either way.
  if (n.desecratedJunk === side) {
    const i = out.findIndex((x) => x.kind === 'junk');
    if (i >= 0) out[i] = { kind: 'junk', carved: true };
  }
  while (out.length < cap) out.push({ kind: 'empty' });
  return out;
}

/** What a player sees of a state: the mods on each side and the rarity — not what only the solver tracks. */
const lookOf = (n: EnginePolicyNode, caps: Caps): string =>
  `${n.rarity}${n.abyssMark ? '!' : ''}|${JSON.stringify(slotsOf(n, 'prefix', caps.prefixes))}|${JSON.stringify(slotsOf(n, 'suffix', caps.suffixes))}`;

/** `magic`: what the item holds a side while Magic, where it is not one and one (`magicLimits`, item.ts). */
export interface Caps { readonly prefixes: number; readonly suffixes: number; readonly magic?: { readonly prefixes: number; readonly suffixes: number } }

/** The slots of one side of the item at `n`: a jewel's "+1 … Modifier allowed" sits on one side and opens a slot on the other. */
export const capOn = (caps: Caps, side: 'prefix' | 'suffix', n: Pick<EnginePolicyNode, 'allowedMod'>): number =>
  (side === 'prefix' ? caps.prefixes : caps.suffixes) + (n.allowedMod && n.allowedMod !== side ? 1 : 0);

/** The words of the mod Potent Liquid Contempt put on, by the side it sits on. */
export const allowedWords = (on: 'prefix' | 'suffix'): string => `+1 ${on === 'prefix' ? 'Suffix' : 'Prefix'} Modifier allowed (crafted)`;
/** The words of the mod Potent Liquid Ferocity put on that nobody asked for, by the side it sits on. */
export const craftedJunkWords = (on: 'prefix' | 'suffix'): string => `Increased Effect of ${on === 'prefix' ? 'Suffixes' : 'Prefixes'} (crafted, not wanted)`;

/**
 * The plan draws every finish as one item, which does not say it holds the "+1 … Modifier allowed" that made room for it. A side
 * past what the base holds does: only that mod opens a slot the caps do not count.
 */
const withAllowed = (n: EnginePolicyNode, caps: Caps, look: ItemLook): EnginePolicyNode => {
  if (n.allowedMod || !n.isGoal) return n;
  const used = (side: 'prefix' | 'suffix'): number => slotsOf(n, side, 0).length + lockedOn(n, look).filter((l) => l.side === side).length;
  if (used('suffix') > caps.suffixes) return { ...n, allowedMod: 'prefix' };
  return used('prefix') > caps.prefixes ? { ...n, allowedMod: 'suffix' } : n;
};

/** Where an instruction sends you. */
function targetOf(text: string): number | 'done' | 'again' | 'restart' | undefined {
  if (/you are done/.test(text)) return 'done';
  if (/do this step again/.test(text)) return 'again';
  if (/start over/.test(text)) return 'restart';
  const m = /go to step (\d+)/.exec(text);
  return m ? Number(m[1]) : undefined;
}

/** The start item's fractured mods beside a state's own (`ItemLook.locked`): none on a white base, which is a new item. */
export const lockedOn = (n: Pick<EnginePolicyNode, 'rarity'>, look: Pick<ItemLook, 'locked'>): readonly MiniLine[] => (n.rarity === 'rare' ? look.locked ?? [] : []);

/** The item at one state, as the game would draw it: wanted mods with their numbers, then the rest. */
export function cardOf(at: EnginePolicyNode, caps: Caps, look: ItemLook, made: readonly MiniLine[] = []): CardItem {
  const n = withAllowed(at, caps, look);
  const lines: CardLine[] = [];
  for (const side of ['prefix', 'suffix'] as const) {
    for (const sl of slotsOf(n, side, capOn(caps, side, n), look.slotOf)) {
      if (sl.kind === 'want') lines.push({ lines: look.wanted(sl.text, side), side, ...(sl.tier ? { tier: look.tier?.(sl.text, sl.tier, side) ?? sl.tier } : {}), ...(sl.carved || look.desecrated?.(sl.text) ? { desecrated: true } : {}), ...(look.fractured?.(sl.text, side) ? { fractured: true } : {}) });
      else if (sl.kind === 'low') lines.push({ lines: look.wanted(sl.text, side), side, kind: 'low', note: 'below the tier you want' });
      else if (sl.kind === 'junk') lines.push({ lines: [`A ${side} you didn’t ask for`], kind: 'junk', ...(sl.carved ? { desecrated: true } : {}) });
    }
    for (const l of lockedOn(n, look)) if (l.side === side) lines.push({ lines: [l.t], side, ...(l.tier ? { tier: l.tier } : {}), ...(l.k === 'junk' ? { kind: 'junk' as const } : {}), fractured: true });
    if (n.allowedMod === side) lines.push({ lines: [allowedWords(side)], side, kind: 'junk', fractured: true });
    if (n.craftedJunk === side) lines.push({ lines: [craftedJunkWords(side)], side, kind: 'junk' });
  }
  // A mod step 1's essence made reads as the essence's (`made`, essenceCarried.ts), not as the rolled one.
  lines.forEach((l, i) => {
    const m = l.kind || !l.side ? undefined : asMade([{ t: l.lines.join(', '), k: 'want', side: l.side }], made)[0]!;
    if (m?.tier === 'essence') lines[i] = { ...l, lines: [m.t], tier: 'essence' };
  });
  // The Mark's side is not tracked (the bone's side is free either way), so it is drawn without one.
  if (n.abyssMark) lines.push({ lines: [MARK_LINE], kind: 'junk' });
  const open = (side: 'prefix' | 'suffix') => slotsOf(n, side, capOn(caps, side, n)).filter((x) => x.kind === 'empty').length - lockedOn(n, look).filter((l) => l.side === side).length
    - (n.allowedMod === side ? 1 : 0) - (n.craftedJunk === side ? 1 : 0);
  const p = open('prefix'), q = open('suffix');
  return {
    rarity: n.rarity === 'normal' ? 'normal' : n.rarity,
    base: look.base,
    ...(look.art ? { art: look.art } : {}),
    properties: [n.rarity === 'normal' ? 'No modifiers' : `Free slots: ${p} prefix${p === 1 ? '' : 'es'}, ${q} suffix${q === 1 ? '' : 'es'}${n.abyssMark ? ', less the one the Mark sits in' : ''}`],
    lines,
  };
}

/**
 * A finished item by the lines it was drawn with, for one the part before finished with this part's mods on it: the plan's own finish
 * holds one choice of an "any 1 of" group, and "go on with it: Cast Speed" opened a finished item with All Attributes on it.
 */
export function cardOfLines(goal: EnginePolicyNode, all: readonly MiniLine[], caps: Caps, look: ItemLook): CardItem {
  const lines = all.filter((l) => !l.removed);
  const wanted = (l: MiniLine): boolean => l.k === 'want' && !l.extra;
  const allowed = lines.find((l) => l.crafted && l.side && l.t === allowedWords(l.side));
  const other = (side: 'prefix' | 'suffix'): number => lines.filter((l) => !l.locked && l.side === side && l !== allowed).length;
  const { desecratedJunk: _j, desecratedTarget: _t, desecratedSide: _s, abyssMark: _m, allowedMod: _a, craftedJunk: _c, ...rest } = goal;
  const card = cardOf({ ...rest, present: [], blocked: [], obstacles: [], junkPrefixes: other('prefix'), junkSuffixes: other('suffix'), ...(allowed?.side ? { allowedMod: allowed.side } : {}) }, caps, look);
  const order = (l: MiniLine): number => (l.side === 'suffix' ? 2 : 0) + (wanted(l) ? 0 : 1);
  return {
    ...card,
    lines: [...lines].sort((a, b) => order(a) - order(b)).map((l): CardLine => ({
      lines: [wanted(l) || l.locked || l === allowed || !l.side ? l.t : `A ${l.side} you didn’t ask for`],
      ...(l.side && (wanted(l) || l.locked || l === allowed) ? { side: l.side } : {}),
      ...(wanted(l) && l.tier ? { tier: l.tier } : {}), ...(wanted(l) ? {} : { kind: 'junk' as const }),
      ...(l.desecrated ? { desecrated: true } : {}), ...(l.fractured ? { fractured: true } : {}),
    })),
  };
}

/** How the page draws an item: its base name and picture, and a wanted mod's lines with its numbers. */
export interface ItemLook {
  readonly base: string; readonly art?: string; readonly wanted: (text: string, side?: 'prefix' | 'suffix') => string[];
  /** Whether a prefix and a suffix of these words are both asked for: its numbers then depend on the side, and a title names it. */
  readonly bothSides?: (text: string) => boolean;
  /** The exact essence a generic "Perfect Essence" stands for in this craft, for its picture and name. */
  readonly essence?: (generic: string) => string | undefined;
  /** Whether a crafted mod (by its words) comes from an Alloy or a liquid emotion, not an Essence (craftedSlot.ts). */
  readonly notEssence?: (text: string) => boolean;
  /** The tier to print for a wanted mod (by its words) asked at `asked`: an essence mod's ordinary tier. */
  readonly tier?: (text: string, asked: number, side?: 'prefix' | 'suffix') => GameTier;
  /** Whether a wanted mod (by its words) is a desecrated mod, so its line is drawn in the desecrated colour. */
  readonly desecrated?: (text: string) => boolean;
  /** Whether a wanted mod (by its words) is fractured from the start of this step (a held or fracture-first item), drawn gold. */
  readonly fractured?: (text: string, side?: 'prefix' | 'suffix') => boolean;
  /** Whether every tier of a wanted mod (by its words) is good enough: a roll that blocks it is then another mod of its kind. */
  readonly anyTier?: (text: string, side?: 'prefix' | 'suffix') => boolean;
  /** Whether a low roll of it would read as another wanted mod's (lowRoll.ts `lowTwin`). */
  readonly lowTwin?: (text: string) => boolean;
  /** The game's families of a mod (by its words): an item holds one mod of each. */
  readonly families?: (text: string) => readonly string[];
  /**
   * The start item's fractured mods this step does not aim for: on every item of the step (a Rare: a fresh base has none),
   * yet in none of the solver's states, which fold them into the base (markovFromItem.ts).
   */
  readonly locked?: readonly MiniLine[];
  /** The item level of a wanted mod's asked tier (by its words): where Whittling's lowest-level rule puts it. */
  readonly level?: (text: string, side?: 'prefix' | 'suffix') => number | undefined;
  /** The item's level, printed on each step card's item. */
  readonly itemLevel?: number;
  /** A side this step leaves to a later step of the craft: its mods are not aimed for yet, so not called junk. */
  readonly later?: 'prefix' | 'suffix';
  /** The wanted mods (by their words) on the `later` side: a step 1 result can go on with one of them on the item, or `upTo` okay ones. `low`: an orb can also roll it below the tier asked. */
  readonly laterMods?: readonly { readonly low?: boolean; readonly text: string; readonly side: 'prefix' | 'suffix'; readonly id?: string; readonly upTo?: number }[];
  /** The next part's plan goes on with a resistance a Flux turns as it landed: the Flux waits for that part's end (flux.ts). */
  readonly fluxLater?: boolean;
  /** The number of the part after this one ("Go on to part 2"). Absent: one after this part's place in the craft. */
  readonly nextPart?: number;
  /**
   * The slot a wanted mod (by its words) shares with its alternatives ("any 1 of"), how many of them the item needs, and
   * the words of each one the player asked for (`of`).
   */
  readonly slotOf?: (text: string) => { readonly slot: number; readonly need: number; readonly of?: readonly string[] } | undefined;
  /** A wanted mod (by its words) on the player's own item as it was pasted: its real roll and tier, where the paste shows them. `made`: an Essence's. */
  readonly own?: (text: string, side?: 'prefix' | 'suffix') => { readonly t: string; readonly tier?: GameTier; readonly made?: boolean } | undefined;
  /** This part starts on what the one before made of that item, not on the item as pasted. Its fractured mods (true) are on it all the same. */
  readonly ownLater?: (text: string) => boolean;
  /**
   * Fracture first's step 0 (fractureFirst.ts): the mod (by its words) the step locks once the roll its cards show is
   * done, and how often the orb locks it. The roll's finish goes on to the lock-in's own cards (LockIn.tsx: fill to four
   * mods, a Fracturing Orb, Annulments) before the next goal, which starts on a Rare holding only that mod, fractured.
   */
  readonly lockIn?: { readonly mod: string; readonly success: number; readonly bought?: boolean };
  /** The sockets the step's item has (sockets.ts), drawn on every card of the step. */
  readonly sockets?: readonly CardSocket[];
}

export function StateStrip({ steps, caps, icons, idPrefix, look, only, finished = true, note = true }: {
  steps: readonly WalkStep[]; caps: Caps; icons: (label: string) => ReactNode; idPrefix: string; look: ItemLook;
  /** Draw only these cards (one level of the ladder); letters and links still span the whole step. */
  only?: (st: WalkStep) => boolean;
  finished?: boolean;
  note?: boolean;
}) {
  // Merge states that look the same; every reference to a merged one points at the first.
  const firstOfLook = new Map<string, number>();
  const alias = new Map<number, number>();
  const cards: WalkStep[] = [];
  for (const st of steps) {
    const look = lookOf(st.node, caps);
    const seen = firstOfLook.get(look);
    if (seen === undefined) { firstOfLook.set(look, st.n); alias.set(st.n, st.n); cards.push(st); } else alias.set(st.n, seen);
  }
  const label = new Map(cards.map((c, i) => [c.n, String.fromCharCode(65 + i)]));   // A, B, C… for the merged cards
  const goes = (text: string): string => {
    const t = targetOf(text);
    if (t === 'done') return 'Finished';
    if (t === 'again') return 'same item, go again';
    if (t === 'restart') return 'new base, back to A';
    if (typeof t === 'number') return `item ${label.get(alias.get(t) ?? t) ?? '?'}`;
    // A move off the drawn states ("Annul, then go to step 6"): name the move and where it lands.
    const via = /^(.+?), then go to step (\d+)/.exec(text);
    if (via) return `${via[1]}, then item ${label.get(alias.get(Number(via[2])) ?? 0) ?? '?'}`;
    return text;
  };

  /** "item C" becomes a link that scrolls the strip to card C. */
  const linked = (text: string): ReactNode => {
    const m = /^(.*?)item ([A-Z])(.*)$/.exec(text);
    if (!m) return text;
    const go = () => document.getElementById(`${idPrefix}-${m[2]}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    return <>{m[1]}<button className="st-link" onClick={go}>{`item ${m[2]}`}</button>{m[3]}</>;
  };

  const shown = cards.filter((c) => !only || only(c));
  const shownLetters = new Set(shown.map((c) => label.get(c.n)!));
  /** Every result that leads to another card in this row, except the straight arrow to the next card. */
  const links: { from: string; to: string; chance: number }[] = [];
  shown.forEach((c, idx) => {
    const byTo = new Map<string, number>();
    for (const o of [{ chance: c.chance, then: c.next }, ...c.otherwise]) {
      const m = /^item ([A-Z])$/.exec(goes(o.then));
      if (m && shownLetters.has(m[1]!)) byTo.set(m[1]!, (byTo.get(m[1]!) ?? 0) + o.chance);
    }
    const me = label.get(c.n)!;
    const next = shown[idx + 1] ? label.get(shown[idx + 1]!.n) : undefined;
    for (const [to, chance] of byTo) if (to !== me && to !== next && chance >= 0.005) links.push({ from: me, to, chance });
  });

  // Where each card sits in the row, measured after layout, so the lines can be drawn between them.
  const rowRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ w: number; h: number; at: Record<string, { x: number; bottom: number }> } | null>(null);
  const linkKey = links.map((l) => `${l.from}${l.to}`).join(',');
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || links.length === 0) { setGeo(null); return; }
    const at: Record<string, { x: number; bottom: number }> = {};
    for (const el of row.querySelectorAll<HTMLElement>('.st-card[data-letter]')) {
      at[el.dataset.letter!] = { x: el.offsetLeft + el.offsetWidth / 2, bottom: el.offsetTop + el.offsetHeight };
    }
    setGeo({ w: row.scrollWidth, h: row.scrollHeight, at });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-measure when the set of lines changes
  }, [linkKey, steps]);

  if (steps.length === 0) return null;
  return (
    <div className="st-wrap">
      <div className={`st-row${links.length ? ' st-row-links' : ''}`} ref={rowRef}>
        {shown.map((c, idx) => {
          const outs = [{ what: c.hope, chance: c.chance, then: c.next }, ...c.otherwise]
            .map((o) => ({ ...o, to: goes(o.then) }));
          // One line per destination: results that lead to the same place are added together.
          const merged = new Map<string, { chance: number; what: string }>();
          for (const o of outs) {
            const g = merged.get(o.to);
            if (!g) merged.set(o.to, { chance: o.chance, what: o.what });
            else g.chance += o.chance;
          }
          const lines = [...merged.entries()].sort((a, b) => b[1].chance - a[1].chance);
          // The arrow to the card drawn next: the chance this move takes the item there, if it can.
          const nextCard = shown[idx + 1];
          const toNext = nextCard ? merged.get(`item ${label.get(nextCard.n)}`)?.chance ?? 0 : 0;
          return (
            <Fragment key={c.n}>
            <article className={`st-card st-${c.node.rarity}`} id={`${idPrefix}-${label.get(c.n)}`} data-letter={label.get(c.n)}>
              <div className="st-letter-row"><span className="st-letter">{label.get(c.n)}</span></div>
              <ItemCard item={cardOf(c.node, caps, look)} />
              <div className="st-use">{icons(c.label)}<span>{c.use}</span></div>
              <ul className="st-outs">
                {lines.slice(0, 4).map(([to, g]) => (
                  <li key={to}><span className="st-pct">{chanceWords(g.chance)}</span> <span className="st-to">{linked(to)}</span></li>
                ))}
              </ul>
            </article>
            {nextCard && (
              <div className={`st-arrow${toNext > 0 ? '' : ' st-arrow-faint'}`} aria-label={toNext > 0 ? `${chanceWords(toNext)} of the time this leads to item ${label.get(nextCard.n)}` : undefined}>
                <svg viewBox="0 0 40 16" width="40" height="16" aria-hidden="true"><path d="M2 8 H34 M28 3 L35 8 L28 13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                {toNext > 0 && <span>{chanceWords(toNext)}</span>}
              </div>
            )}
            </Fragment>
          );
        })}
        {finished && <article className="st-card st-finished"><div className="st-finished-text">Finished</div></article>}
        {geo && (
          <svg className="st-links" width={geo.w} height={geo.h + 80} aria-hidden="true">
            <defs>
              <marker id={`${idPrefix}-head`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
              </marker>
            </defs>
            {links.map((l, i) => {
              const a = geo.at[l.from];
              const b = geo.at[l.to];
              if (!a || !b) return null;
              const y0 = Math.max(a.bottom, b.bottom) + 4;
              const depth = 22 + Math.min(52, Math.abs(b.x - a.x) / 9) + (i % 3) * 8;
              const sx = a.x + (b.x > a.x ? 18 : -18), ex = b.x + (b.x > a.x ? -18 : 18);
              return (
                <g key={`${l.from}${l.to}`}>
                  <path d={`M${sx},${a.bottom} C${sx},${y0 + depth} ${ex},${y0 + depth} ${ex},${b.bottom + 2}`} fill="none" markerEnd={`url(#${idPrefix}-head)`} />
                  <text x={(sx + ex) / 2} y={y0 + depth * 0.75 + 4} textAnchor="middle">{chanceWords(l.chance)}</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {note && <p className="s-fine">Each card is the item at one point of this step: blue mods are ones you want, orange is a wanted mod below its tier, grey is a mod you didn’t ask for. Underneath: the move to use, and where each result takes the item.</p>}
    </div>
  );
}
