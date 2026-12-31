// The whole plan as a map: every step card of the plan (the same cards, folded and numbered as LevelLadder.tsx
// draws them one at a time), set out in one column per level, with an arrow for every result of every move.
// Pure: PlanMap.tsx lays it out and draws it.
import type { EnginePolicyNode, EngineMarkovResult, EnginePolicyEdge } from '../lib/engineTypes.ts';
import type { Dest } from './cardResults.ts';
import { spotIn, type PlanView } from './planView.ts';
import { visitsOf, type WalkStep } from './words.ts';

/** Where one result of a move leaves you. */
export type Where =
  | { readonly kind: 'card'; readonly id: string }
  | { readonly kind: 'done' }
  | { readonly kind: 'again' }
  | { readonly kind: 'restart' };

/** One result of a card's move, as the card lists it. */
export interface MapResult {
  readonly p: number;
  /** The roll in words, as the recipe has it ("Fire Resistance lands"). */
  readonly what: string;
  readonly to: Where;
  /** A move the result takes before it reaches the next card ("Orb of Annulment"). */
  readonly via?: string;
  /** More moves than `via` lie between (a plan past the cap of cards). */
  readonly far?: true;
}

export interface MapCard {
  /** The card as the step cards name it: `${level}-${row}`, read "2.3". */
  readonly id: string;
  readonly no: string;
  /** Index of its level in `levels`. */
  readonly col: number;
  readonly lead: WalkStep;
  /** The item it holds, in words (`PlanView.have`). */
  readonly have: string;
  /** How many look-alike items the card stands for (1: just itself). */
  readonly count: number;
  readonly onRoute: boolean;
  /** Times an average finished craft reaches this card. */
  readonly visits: number;
  /** Every result of its move, likeliest first. */
  readonly results: readonly MapResult[];
}

export interface MapColumn {
  /** The level's number, as the step cards say it ("Level 2"). */
  readonly no: number;
  /** Wanted mods the level's entry item holds. */
  readonly held: number;
  /** The mods that usually take the item up from this level, in the plan's words. */
  readonly aims: readonly string[];
  readonly cards: readonly MapCard[];
}

/** An arrow between two cards (or a card and the finished item), its chance and how many crafts take it. */
export interface MapEdge {
  readonly from: string;
  /** A card's id, or 'done' for the finished item. */
  readonly to: string;
  readonly p: number;
  /** Times an average finished craft goes this way: the card's visits times the chance. */
  readonly flow: number;
  readonly kind: 'up' | 'side' | 'back' | 'done';
}

export interface PlanMapData {
  readonly columns: readonly MapColumn[];
  readonly edges: readonly MapEdge[];
  readonly byId: ReadonlyMap<string, MapCard>;
  /** Wanted mods the finished item holds. */
  readonly total: number;
}

/** Where a result's link leads on the step card (cardResults.ts `Dest`), as the map draws it. */
function whereOf(d: Dest | undefined, no: number): Where {
  switch (d?.k) {
    case 'finished': case 'nextPart': case 'lockIn': return { kind: 'done' };
    case 'newWhite': case 'startOver': return { kind: 'restart' };
    case 'card': return { kind: 'card', id: `${no}-${d.row + 1}` };
    case 'spot': return { kind: 'card', id: d.spot };
    case 'level': return { kind: 'card', id: `${d.n}-1` };
    default: return { kind: 'again' };
  }
}

/**
 * The plan as a map: a column per level, a card per step card, and every result of every move, as the step card says them
 * (planView.ts). `m` is the solve the cards came from, for how often each is reached.
 */
export function planMap(m: EngineMarkovResult, view: PlanView): PlanMapData {
  const start = m.nodes.find((n) => n.isStart);
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  const visits = start ? visitsOf(m, start, new Map(m.nodes.map((n) => [n.key, n])), out) : new Map<string, number>();
  const byId = new Map<string, MapCard>();
  const edges: MapEdge[] = [];
  const columns: MapColumn[] = view.levels.map((_, li) => {
    const L = view.level(li), no = L.N(li);
    const cards = L.rows.map((row, ri): MapCard => {
      const card = L.card(ri), id = spotIn(L, li, ri);
      // One line per result that reads the same and goes to the same place.
      const merged = new Map<string, MapResult>();
      for (const r of card.results) {
        // In the recipe's words: the roll's own call a suffix "for part 2" unwanted, and a second copy of a mod "nothing you need" (2026-12-31).
        const what = card.said(r), to = whereOf(card.dest(r), no), via = r.then?.use, far = r.then?.far === true;
        const k = `${what}|${JSON.stringify(to)}|${via ?? ''}|${far}`, g = merged.get(k);
        merged.set(k, g ? { ...g, p: g.p + r.p } : { p: r.p, what, to, ...(via ? { via } : {}), ...(far ? { far: true as const } : {}) });
      }
      return { id, no: id.replace('-', '.'), col: li, lead: row.states[0]!, have: view.have(row.states[0]!.node), count: row.states.length, onRoute: row.states.some((x) => x.onRoute),
        visits: row.states.reduce((a, st) => a + (visits.get(st.node.key) ?? 0), 0), results: [...merged.values()].sort((a, b) => b.p - a.p) };
    });
    for (const c of cards) byId.set(c.id, c);
    return { no, held: L.held, aims: L.head().wantNow, cards };
  });

  for (const c of byId.values()) {
    // Arrows add up by destination: two rolls that land on the same card are one arrow with both chances.
    const to = new Map<string, number>();
    for (const r of c.results) {
      const k = r.to.kind === 'card' ? r.to.id : r.to.kind === 'done' ? 'done' : null;
      if (k === null || k === c.id) continue;
      to.set(k, (to.get(k) ?? 0) + r.p);
    }
    for (const [k, p] of to) {
      const col = k === 'done' ? Infinity : byId.get(k)?.col ?? c.col;
      const kind: MapEdge['kind'] = k === 'done' ? 'done' : col > c.col ? 'up' : col < c.col ? 'back' : 'side';
      edges.push({ from: c.id, to: k, p, flow: c.visits * p, kind });
    }
  }
  return { columns, edges, byId, total: view.total };
}

/** The share of a card's results that start the craft over on a new base, or change nothing. */
export function chipsOf(c: MapCard): { again: number; restart: number } {
  let again = 0, restart = 0;
  for (const r of c.results) {
    if (r.to.kind === 'again') again += r.p;
    else if (r.to.kind === 'restart') restart += r.p;
  }
  return { again, restart };
}

/** The item a card draws, for its slot boxes. */
export const nodeOf = (c: MapCard): EnginePolicyNode => c.lead.node;

/** A card is one of a level's main steps when it is on the route or reached by at least 1 craft in 10. */
export const MAIN_VISITS = 0.1;
/** At most this many cards besides the route's are shown per level until the level is opened. */
export const MAIN_MAX = 11;

/** The folded rest of a level: one chip standing for its rarer cards. */
export interface MapFold {
  readonly id: string; readonly col: number; readonly count: number;
  /** Every card folded is reached by fewer than 1 craft in 10 (expected visits under `MAIN_VISITS`, which bounds the chance). */
  readonly rare: boolean;
}

export interface FoldedMap {
  /** Each level's cards on show: the route's first, then the most reached. */
  readonly shown: readonly (readonly MapCard[])[];
  /** Each level's chip for the cards it folds away (absent: nothing folded). */
  readonly folds: readonly (MapFold | undefined)[];
  /** The arrows between what is on show: an arrow into a folded card goes into its level's chip. */
  readonly edges: readonly MapEdge[];
  /** The id on show for a card: itself, or its level's chip. */
  readonly shownAs: ReadonlyMap<string, string>;
}

export const foldId = (col: number): string => `fold-${col}`;

/**
 * The map with each level's rarely reached cards folded into one chip, except in the levels listed in `open`
 * (or every level when `open` is 'all'). A level that would fold only one or two cards shows them instead.
 */
export function foldMap(d: PlanMapData, open: ReadonlySet<number> | 'all'): FoldedMap {
  const shownAs = new Map<string, string>();
  const shown: MapCard[][] = [];
  const folds: (MapFold | undefined)[] = [];
  d.columns.forEach((c, ci) => {
    // The route in the plan's own order, so its line runs left to right; by how often each is reached it doubled back.
    const route = c.cards.filter((x) => x.onRoute);
    const rest = c.cards.filter((x) => !x.onRoute).sort((a, b) => b.visits - a.visits);
    const order = [...route, ...rest];
    let main = rest.filter((x) => x.visits >= MAIN_VISITS).slice(0, MAIN_MAX);
    if (open === 'all' || open.has(ci) || rest.length - main.length <= 2) main = rest;
    const keep = new Set([...route, ...main]);
    const here = order.filter((x) => keep.has(x));
    shown.push(here);
    const folded = order.length - here.length;
    folds.push(folded > 0 ? { id: foldId(ci), col: ci, count: folded, rare: order.every((x) => keep.has(x) || x.visits < MAIN_VISITS) } : undefined);
    for (const x of order) shownAs.set(x.id, keep.has(x) ? x.id : foldId(ci));
  });
  // Arrows out of folded cards are left off (the chip opens them); arrows into them add up on the chip.
  const merged = new Map<string, MapEdge>();
  for (const e of d.edges) {
    if (shownAs.get(e.from) !== e.from) continue;
    const to = e.to === 'done' ? 'done' : shownAs.get(e.to) ?? e.to;
    const k = `${e.from}>${to}`;
    const g = merged.get(k);
    merged.set(k, g ? { ...g, p: g.p + e.p, flow: g.flow + e.flow } : { ...e, to });
  }
  return { shown, folds, edges: [...merged.values()], shownAs };
}
