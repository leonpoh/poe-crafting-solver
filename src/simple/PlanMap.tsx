// The whole plan as a map: every step card in one picture, a column per level, an arrow for every result of
// every move, thicker where more crafts go. Opened full screen from the plan; zoom with the buttons, Ctrl and the
// mouse wheel, or two fingers; drag to move around. A click on a card lists every result of its move and where
// each leads; "Open this step" closes the map on that step card (PLAN_GOTO, the event the in-game overlay uses).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import type { Level, WalkStep } from './words.ts';
import { chanceWords } from './words.ts';
import { markedUse } from './cardWords.tsx';
import { planView } from './planView.ts';
import type { FinishOf } from './realFinish.ts';
import { withNumbers } from './withNumbers.ts';
import type { Caps, ItemLook } from './StateStrip.tsx';
import { Shape } from './LevelLadder.tsx';
import { finishTitle } from './why.ts';
import { chipsOf, foldMap, planMap, type FoldedMap, type MapCard, type MapEdge, type MapResult, type PlanMapData } from './planMap.ts';

const CARD_W = 208;
const CARD_H = 100;
const SUB_W = CARD_W + 44;  // pitch of the card columns inside one level
const GAP = 110;            // between two levels, where the arrows up a level bend
const ROW_H = 124;
const HEAD = 78;     // the level titles above each column
const PAD = 28;
const ZMIN = 0.15;
const ZMAX = 2;
/** An arrow taken by fewer crafts than this share of the busiest one is drawn only when asked for. */
const RARE = 0.02;

/** Where each card sits on the map, and the map's size. */
export interface MapLayout {
  readonly at: ReadonlyMap<string, { x: number; y: number }>;
  /** Each level's block: its left edge and width. */
  readonly cols: readonly { readonly x: number; readonly w: number }[];
  readonly done: { x: number; y: number };
  readonly width: number;
  readonly height: number;
}

/**
 * Where everything sits. A level is a block: the route's cards along its top row, alone, so the route reads as one
 * line from card to card; below them the level's other cards, the ones most crafts reach first, wrapping into more
 * card columns when there are many, and last the chip for the cards folded away.
 */
export function layoutOf(f: FoldedMap): MapLayout {
  const all = f.shown.reduce((a, c) => a + c.length, 0);
  const rows = Math.max(4, Math.ceil(Math.sqrt(all * 0.7)));
  const at = new Map<string, { x: number; y: number }>();
  const cols: { x: number; w: number }[] = [];
  let x = PAD;
  let tallest = 1;
  f.shown.forEach((cards, ci) => {
    const route = cards.filter((c) => c.onRoute);
    const rest: string[] = [...cards.filter((c) => !c.onRoute).map((c) => c.id), ...(f.folds[ci] ? [f.folds[ci].id] : [])];
    route.forEach((c, i) => at.set(c.id, { x: x + i * SUB_W, y: PAD + HEAD }));
    const top = route.length > 0 ? 1 : 0;
    const per = Math.max(1, Math.min(rows - top, rest.length));
    rest.forEach((id, i) => at.set(id, { x: x + Math.floor(i / per) * SUB_W, y: PAD + HEAD + (top + (i % per)) * ROW_H }));
    const subs = Math.max(route.length, Math.ceil(rest.length / per), 1);
    const w = (subs - 1) * SUB_W + CARD_W;
    cols.push({ x, w });
    tallest = Math.max(tallest, top + (rest.length ? per : 0));
    x += w + GAP;
  });
  const done = { x, y: PAD + HEAD };
  return { at, cols, done, width: done.x + CARD_W + PAD, height: PAD * 2 + HEAD + (tallest - 1) * ROW_H + CARD_H };
}

/** An arrow's path, and where its chance is written. */
function arrow(e: MapEdge, L: MapLayout, route = false): { d: string; lx: number; ly: number } | undefined {
  const a = L.at.get(e.from);
  const b = e.to === 'done' ? L.done : L.at.get(e.to);
  if (!a || !b) return undefined;
  const ay = a.y + CARD_H / 2, by = b.y + CARD_H / 2;
  if (b.x > a.x + CARD_W / 2) {
    // Rightwards: out of the card's right side into the other's left side.
    const ax = a.x + CARD_W, bx = b.x, k = Math.max(18, (bx - ax) / 2);
    if (!route && bx - ax > GAP + 10) {
      // Past other cards: up into the lane above the first row, along it, and down into the card, so the arrow
      // never reads as joining the cards it passes behind.
      const lane = PAD + HEAD - 14;
      return { d: `M${ax},${ay} C${ax + 22},${ay} ${ax + 22},${lane} ${ax + 40},${lane} L${bx - 40},${lane} C${bx - 22},${lane} ${bx - 22},${by} ${bx},${by}`, lx: bx - 60, ly: lane - 5 };
    }
    return { d: `M${ax},${ay} C${ax + k},${ay} ${bx - k},${by} ${bx},${by}`, lx: bx - Math.min(30, (bx - ax) / 3), ly: by - 7 };
  }
  if (b.x < a.x - CARD_W / 2) {
    // Leftwards (back a level, or to an earlier card column): out of the left side into the other's right side,
    // sagging so it reads apart from the arrows going right.
    const ax = a.x, bx = b.x + CARD_W, k = Math.max(18, (ax - bx) / 2), sag = e.kind === 'back' ? 30 : 12;
    return { d: `M${ax},${ay} C${ax - k},${ay + sag} ${bx + k},${by + sag} ${bx},${by}`, lx: bx + Math.min(30, (ax - bx) / 3), ly: by + 18 };
  }
  // The same card column: out of the card's right side and back into the other's, bending in the gap.
  const x = a.x + CARD_W, bend = 18 + Math.min(20, Math.abs(by - ay) * 0.04);
  return { d: `M${x},${ay} C${x + bend},${ay} ${x + bend},${by} ${x},${by}`, lx: x + bend + 14, ly: by + (by > ay ? -8 : 16) };
}

const PART_SUB = 'Every move of this part, grouped by goal (each goal adds one more wanted mod). Each arrow is a result of a move: the thicker, the more crafts go that way.';
/** Fracture first's part 0: the map holds the roll alone, and said "Part done" where the orb is still to come (LockIn.tsx; 2026-12-30). */
const ROLL_SUB = 'Every move of the roll. The Fracturing Orb’s steps come after it, in the plan. Each arrow is a result of a move: the thicker, the more crafts go that way.';

const pct = (p: number): string => chanceWords(p);

function whereWords(r: MapResult, done: string): string {
  const to = r.to.kind === 'card' ? `step ${r.to.id.replace('-', '.')}` : r.to.kind === 'done' ? done : r.to.kind === 'restart' ? 'start over on a new base' : 'same step again';
  return r.via ? `${r.via}, then ${r.far ? 'more moves, then ' : ''}${to}` : to;
}

export function PlanMap({ part = false, more = false, lockIn = false, m, levels, steps, finishOf, caps, look, icons, money, together = (xs) => xs.map(money), estimate, cost, onOpen, onClose }: {
  /** One step of a craft made of several: the map, its costs and its last card are this step's. */
  part?: boolean;
  /** Another step follows: the last card is this step done, not the item finished. */
  more?: boolean;
  m: EngineMarkovResult;
  levels: readonly Level[];
  /** The walkthrough the step cards draw (every card, `LADDER_CARDS`). */
  steps: readonly WalkStep[];
  /** The item each finishing move really leaves (realFinish.ts), as the step cards have it. */
  finishOf?: FinishOf | undefined;
  caps: Caps;
  look: ItemLook;
  icons: (label: string) => ReactNode;
  money: (exalts: number) => string;
  /** Costs read side by side, all in one unit (money.ts `moneyTogether`). */
  together?: (exalts: readonly number[]) => string[];
  /** The plan rests on a weight the game doesn't publish: its chances and costs are estimates. */
  estimate: boolean;
  /** Fracture first's step 0: its cost takes the orb to lock each of the item's mods equally often, an estimate (fractureFirst.ts). */
  lockIn?: boolean;
  /** What this part of the craft costs: the exact average, and the half-way and 9-in-10 marks of its played-out crafts. */
  cost: { readonly avg: number; readonly half?: number | undefined; readonly ninety?: number | undefined; readonly runs?: number | undefined };
  /** Show this state's step card (the map closes). */
  onOpen: (key: string) => void;
  onClose: () => void;
}) {
  const data = useMemo(() => planMap(m, planView({ levels, steps, goal: m.nodes.find((n) => n.isGoal), finishOf, look, caps, more, lockIn, ...(look.nextPart === undefined ? {} : { nextPart: look.nextPart }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `look` and `caps` are fresh each draw and say the same: every card is read once
    [m, levels, steps, finishOf, look.slotOf]);
  // Levels opened past their main steps, or every level ('all': "Show every step").
  const [open, setOpenLevels] = useState<ReadonlySet<number> | 'all'>(() => new Set());
  const f = useMemo(() => foldMap(data, open), [data, open]);
  const L = useMemo(() => layoutOf(f), [f]);
  const maxFlow = useMemo(() => Math.max(1e-9, ...f.edges.map((e) => e.flow)), [f]);
  const folded = f.folds.reduce((a, x) => a + (x?.count ?? 0), 0);
  const named = (w: string): string => look.wanted(w).join(', ') || w;
  // The plan's own words, with the numbers asked for in every wanted mod they name (withNumbers.ts).
  const inNumbers = useMemo(() => withNumbers([...data.byId.values()].map((c) => c.lead.node), look.wanted, data.columns.flatMap((c) => c.aims)), [data, look.wanted]);
  const moveOf = (lead: WalkStep): string => markedUse(lead.use, lead, look);
  // Worked out once: a plan of thousands of steps is drawn again at every move of the mouse.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `moveOf` is a fresh function that says the same each draw
  const labels = useMemo(() => new Map([...data.byId.values()].map((c) => [c.id, `Step ${c.no}: ${moveOf(c.lead)} on ${inNumbers(c.lead.have)}`])), [data, inNumbers]);
  const [sel, setSel] = useState<string | undefined>(undefined);
  const [hover, setHover] = useState<string | undefined>(undefined);
  // The key (what the colours and boxes mean): beside the map on a wide screen, behind a button on a phone.
  const [key, setKey] = useState(false);
  const focus = sel ?? hover;
  const card = sel ? data.byId.get(sel) : undefined;
  // Looked up by every card drawn: read off the arrows each time, a plan of thousands of steps froze under the mouse (2026-12-30).
  const near = useMemo(() => ({ next: new Set(f.edges.flatMap((e) => (e.from === focus ? [e.to] : []))), prev: new Set(f.edges.flatMap((e) => (e.to === focus ? [e.from] : []))) }), [f, focus]);

  // ── Zoom and pan ───────────────────────────────────────────────────────────────────────────────────────────
  const vp = useRef<HTMLDivElement>(null);
  // Opens fitted to the screen, but never so small the cards can't be read: a big plan opens on its start instead.
  const [z, setZ] = useState(() => {
    if (typeof window === 'undefined') return 1;
    const phone = window.innerWidth <= 760;
    const w = window.innerWidth - (phone ? 0 : 360), h = window.innerHeight - (phone ? 200 : 170);
    return Math.min(1, Math.max(0.55, Math.min(w / L.width, h / L.height)));
  });
  const zRef = useRef(z);
  useLayoutEffect(() => { zRef.current = z; }, [z]);
  // A zoom keeps the point under the pointer (or the middle of the view) where it was: the scroll is set after the draw.
  const pending = useRef<{ px: number; py: number; cx: number; cy: number } | null>(null);
  const zoomTo = (nz: number, cx?: number, cy?: number) => {
    const el = vp.current;
    const next = Math.min(ZMAX, Math.max(ZMIN, nz));
    if (!el) { setZ(next); return; }
    const ox = cx ?? el.clientWidth / 2, oy = cy ?? el.clientHeight / 2;
    pending.current = { px: (el.scrollLeft + ox) / zRef.current, py: (el.scrollTop + oy) / zRef.current, cx: ox, cy: oy };
    setZ(next);
  };
  useLayoutEffect(() => {
    const el = vp.current, p = pending.current;
    if (!el || !p) return;
    pending.current = null;
    el.scrollLeft = p.px * z - p.cx;
    el.scrollTop = p.py * z - p.cy;
  }, [z]);
  const fitZoom = (): number => {
    const el = vp.current;
    if (!el) return 1;
    return Math.min(1, (el.clientWidth - 16) / L.width, (el.clientHeight - 16) / L.height);
  };
  // Ctrl or ⌘ and the wheel (a trackpad's pinch sends the same) zoom around the pointer; a plain wheel scrolls.
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTo(zRef.current * Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
    };
    // Two fingers pinch to zoom; one finger scrolls the map as the browser always does.
    let pinch: { d: number; z: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const tstart = (e: TouchEvent) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zRef.current }; };
    const tmove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - r.left, cy = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - r.top;
      zoomTo(pinch.z * (dist(e.touches) / pinch.d), cx, cy);
    };
    const tend = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('touchstart', tstart, { passive: true });
    el.addEventListener('touchmove', tmove, { passive: false });
    el.addEventListener('touchend', tend);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', tstart);
      el.removeEventListener('touchmove', tmove);
      el.removeEventListener('touchend', tend);
    };
  }, []);
  // A mouse drags the map around from anywhere but a card.
  const drag = useRef<{ x: number; y: number; l: number; t: number; moved: boolean } | null>(null);
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as HTMLElement).closest('.pm-card')) return;
    const el = vp.current!;
    drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop, moved: false };
    el.setPointerCapture?.(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = vp.current;
    if (!d || !el) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
    el.scrollLeft = d.l - (e.clientX - d.x);
    el.scrollTop = d.t - (e.clientY - d.y);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    // A click on the empty map (not a drag) puts the selection down.
    if (d && !d.moved) { setSel(undefined); setKey(false); }
  };
  /** Bring a card into the middle of the view. */
  const show = (id: string) => {
    const p = L.at.get(id), el = vp.current;
    if (!p || !el) return;
    el.scrollTo({ left: (p.x + CARD_W / 2) * zRef.current - el.clientWidth / 2, top: (p.y + CARD_H / 2) * zRef.current - el.clientHeight / 2, behavior: 'smooth' });
  };

  /** Show a card: open its level if it is folded away, select it, and bring it into view once drawn. */
  const want = useRef<string | null>(null);
  const pick = (id: string) => {
    if (f.shownAs.get(id) !== id && open !== 'all') {
      const col = data.byId.get(id)?.col;
      if (col !== undefined) setOpenLevels(new Set([...open, col]));
    }
    setSel(id);
    want.current = id;
  };
  useLayoutEffect(() => {
    const id = want.current;
    if (id === null || !L.at.has(id)) return;
    want.current = null;
    show(id);
  });

  // Escape closes the map; the page underneath doesn't scroll while it is open.
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeBtn.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if ((e.key === '+' || e.key === '=') && !e.ctrlKey && !e.metaKey) zoomTo(zRef.current * 1.25);
      else if (e.key === '-' && !e.ctrlKey && !e.metaKey) zoomTo(zRef.current / 1.25);
    };
    window.addEventListener('keydown', key);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: onClose is a fresh function each draw
  }, []);

  const route = (e: MapEdge): boolean => !!data.byId.get(e.from)?.onRoute && (e.to === 'done' || !!data.byId.get(e.to)?.onRoute);
  const lit = (e: MapEdge): 'out' | 'in' | 'dim' | '' => (focus === undefined ? '' : e.from === focus ? 'out' : e.to === focus ? 'in' : 'dim');
  // An arrow few crafts take is drawn only once its card is looked at, or rare paths are asked for.
  const [rare, setRare] = useState(false);
  const quiet = (e: MapEdge): boolean => !rare && !route(e) && e.flow < RARE * maxFlow;
  const anyQuiet = f.edges.some(quiet);
  // Selected arrows draw last, over the rest.
  const drawn = f.edges.filter((e) => !quiet(e) || lit(e) === 'out' || lit(e) === 'in')
    .sort((a, b) => (lit(a) === 'out' ? 1 : 0) - (lit(b) === 'out' ? 1 : 0) || a.flow - b.flow);
  const paths = drawn.map((e) => ({ e, p: arrow(e, L, route(e)) }));

  // The costs: one number when all three round alike (a craft that always costs the same).
  // Read side by side, so in one unit (money.ts `moneyTogether`).
  const words = together([cost.avg, cost.half ?? cost.avg, cost.ninety ?? cost.avg]);
  const avg = words[0]!;
  const half = cost.half === undefined ? undefined : words[1];
  const ninety = cost.ninety === undefined ? undefined : words[2];
  const same = half !== undefined && ninety !== undefined && half === avg && ninety === avg;
  const skew = cost.half !== undefined && cost.avg > 1.5 * cost.half;
  const ap = estimate || lockIn ? '≈ ' : '';
  const title = part ? 'Map of this part' : 'Map of the whole plan';
  const costsOf = part ? 'What this part costs' : 'What this craft costs';

  return (
    <div className={`pm${card || key ? ' pm-sheet-up' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="pm-top">
        <div className="pm-title">
          <h2>{title}</h2>
          <p className="pm-sub">{lockIn ? ROLL_SUB : part ? PART_SUB : 'Every step of the plan, grouped by goal (each goal adds one more wanted mod). Each arrow is a result of a move: the thicker, the more crafts go that way.'}</p>
        </div>
        <button ref={closeBtn} className="pm-close" onClick={onClose} aria-label="Close the map">×</button>
        <div className="pm-costs-box">
          {same ? (
            <dl className="pm-costs" aria-label={costsOf}><div className="pm-cost"><dt>Cost</dt><dd>{ap}{avg}</dd><span className="pm-why">nearly every craft costs this</span></div></dl>
          ) : (
            <dl className="pm-costs" aria-label={costsOf}>
              <div className="pm-cost"><dt>Average</dt><dd>{ap}{avg}</dd></div>
              {half !== undefined && <div className="pm-cost"><dt>Half of crafts</dt><dd>{`under ≈ ${half}`}</dd></div>}
              {ninety !== undefined && <div className="pm-cost pm-cost-bad"><dt>9 crafts in 10</dt><dd>{`under ≈ ${ninety}`}</dd></div>}
            </dl>
          )}
          <p className="pm-fine">
            {skew && <>The average sits above most crafts because a few very unlucky ones cost far more. </>}
            {estimate ? 'Some odds rest on a weight the game doesn’t publish, so all of these are estimates.'
              : lockIn ? 'An estimate: a Fracturing Orb is taken to lock each of the item’s mods equally often.'
              : same ? `Worked out exactly from the plan, and the same in ${cost.runs ? `${cost.runs.toLocaleString('en')} ` : ''}crafts played out by it.`
              : cost.half !== undefined ? `The average is exact; the other two come from ${cost.runs ? `${cost.runs.toLocaleString('en')} ` : ''}crafts played out by the plan, so they are estimates.` : 'The average is worked out exactly from the plan.'}
          </p>
        </div>
      </header>

      <div className="pm-body">
        <div className="pm-stage">
        <div className="pm-view" ref={vp} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
          <div className="pm-size" style={{ width: L.width * z, height: L.height * z }}>
            <div className="pm-layer" style={{ width: L.width, height: L.height, transform: `scale(${z})` }}>
              {data.columns.map((c, ci) => (
                <div key={c.no} className="pm-col" style={{ left: L.cols[ci]!.x - 10, top: PAD - 6, width: L.cols[ci]!.w + 20, height: L.height - PAD * 2 + 12 }}>
                  <span className="pm-level">Goal {c.no} <span className="pm-held">· {c.held} of {data.total} wanted mods</span></span>
                  <span className="pm-aims">{c.aims.length ? `Aims for ${c.aims.map(named).join(' or ')}` : finishTitle(lockIn ? 'roll' : more && look.nextPart !== undefined ? look.nextPart - 1 : undefined)}</span>
                </div>
              ))}
              <svg className="pm-edges" width={L.width} height={L.height} aria-hidden="true">
                <defs>
                  {(['up', 'side', 'back', 'route', 'lit'] as const).map((k) => (
                    <marker key={k} id={`pm-a-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                      <path d="M0,0 L10,5 L0,10 z" className={`pm-ah pm-ah-${k}`} />
                    </marker>
                  ))}
                </defs>
                {paths.map(({ e, p }) => {
                  if (!p) return null;
                  const l = lit(e);
                  const r = route(e);
                  const kind = l === 'out' ? 'lit' : r ? 'route' : e.kind === 'done' ? 'up' : e.kind;
                  const w = 1.2 + 7 * Math.sqrt(e.flow / maxFlow);
                  return (
                    <g key={`${e.from}>${e.to}`} className={`pm-e pm-e-${e.kind}${r ? ' pm-e-route' : ''}${l ? ` pm-e-${l}` : ''}`} data-from={e.from} data-to={e.to}>
                      <path d={p.d} fill="none" style={{ strokeWidth: l === 'out' ? Math.max(2.5, w) : r ? Math.max(3, w) : w }} markerEnd={`url(#pm-a-${kind})`} />
                    </g>
                  );
                })}
              </svg>
              {f.shown.flat().map((cd) => {
                const p = L.at.get(cd.id)!;
                const { again, restart } = chipsOf(cd);
                const state = focus === undefined ? '' : cd.id === focus ? ' pm-card-sel'
                  : near.next.has(cd.id) ? ' pm-card-next'
                  : near.prev.has(cd.id) ? ' pm-card-prev' : ' pm-card-dim';
                return (
                  <button key={cd.id} type="button" className={`pm-card${cd.onRoute ? ' pm-card-route' : ''}${state}`} data-card={cd.id}
                    style={{ left: p.x, top: p.y, width: CARD_W, height: CARD_H }}
                    aria-pressed={sel === cd.id}
                    aria-label={labels.get(cd.id)}
                    onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(cd.id); }} onPointerLeave={() => setHover(undefined)}
                    onClick={() => setSel(sel === cd.id ? undefined : cd.id)}>
                    <span className="pm-card-top">
                      <span className="pm-no">{cd.no}</span>
                      <Shape node={cd.lead.node} caps={caps} look={look} />
                      {cd.count > 1 && <span className="pm-more" title={`This step stands for ${cd.count} items that look alike`}>×{cd.count}</span>}
                    </span>
                    <span className="pm-move">{icons(cd.lead.label)}<span>{moveOf(cd.lead)}</span></span>
                    <span className="pm-chips">
                      {again >= 0.005 && <span className="pm-chip pm-chip-again" title="Nothing changes: do the same step again"><span className="pm-chip-word">↻ again</span> {pct(again)}</span>}
                      {restart >= 0.005 && <span className="pm-chip pm-chip-restart" title="The item is given up: start over on a new base"><span className="pm-chip-word">start over</span> {pct(restart)}</span>}
                    </span>
                  </button>
                );
              })}
              {f.folds.map((fd) => {
                if (!fd) return null;
                const p = L.at.get(fd.id)!;
                const state = focus === undefined ? '' : near.next.has(fd.id) ? ' pm-card-next' : ' pm-card-dim';
                return (
                  <button key={fd.id} type="button" className={`pm-card pm-fold${state}`} data-card={fd.id}
                    style={{ left: p.x, top: p.y, width: CARD_W, height: CARD_H }}
                    onClick={() => setOpenLevels(open === 'all' ? open : new Set([...open, fd.col]))}>
                    <span className="pm-fold-n">{fd.count === 1 ? '+1 rarer step' : `+${fd.count} rarer steps`}</span>
                    <span className="pm-fold-sub">{fd.rare ? 'each reached by fewer than 1 craft in 10' : 'reached less often than the ones shown'} · show them</span>
                  </button>
                );
              })}
              <div className="pm-card pm-done" style={{ left: L.done.x, top: L.done.y, width: CARD_W, height: CARD_H }}>
                <span className="pm-done-word">{lockIn ? 'Roll done' : more ? 'Part done' : 'Finished'}</span>
                <span className="pm-done-sub">{lockIn ? 'then: the Fracturing Orb' : more ? `${data.total} of ${data.total} mods this part needs` : `${data.total} of ${data.total} wanted mods`}</span>
              </div>
              {/* The chances, over the cards so none is hidden behind one: the route's, and the looked-at card's. */}
              <svg className="pm-edges pm-labels" width={L.width} height={L.height} aria-hidden="true">
                {paths.map(({ e, p }) => (p && (lit(e) === 'out' || (focus === undefined && route(e)))
                  ? <text key={`${e.from}>${e.to}`} x={p.lx} y={p.ly} textAnchor="middle">{pct(e.p)}</text> : null))}
              </svg>
            </div>
          </div>
        </div>
        <div className="pm-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoomTo(z / 1.25)} aria-label="Zoom out">−</button>
          <span className="pm-zv">{Math.round(z * 100)}%</span>
          <button type="button" onClick={() => zoomTo(z * 1.25)} aria-label="Zoom in">+</button>
          <button type="button" className="pm-fit" onClick={() => zoomTo(fitZoom())}>Fit</button>
          <button type="button" className="pm-fit pm-key-btn" aria-pressed={key} onClick={() => { setKey(!key); setSel(undefined); }}>Key</button>
        </div>
        <div className="pm-toggles">
          {(folded > 0 || open === 'all') && (
            <button type="button" className="pm-toggle" aria-pressed={open === 'all'} onClick={() => setOpenLevels(open === 'all' ? new Set() : 'all')}>
              {open === 'all' ? 'Main steps only' : `Show every step (${data.byId.size})`}
            </button>
          )}
          {(anyQuiet || rare) && (
            <button type="button" className="pm-toggle" aria-pressed={rare} onClick={() => setRare(!rare)}>{rare ? 'Hide rare paths' : 'Show rare paths'}</button>
          )}
        </div>
        </div>

        <aside className="pm-side" aria-live="polite">
          {card ? <CardDetail card={card} data={data} icons={icons} words={inNumbers} moveOf={moveOf} estimate={estimate}
            done={lockIn ? 'roll done' : more ? 'part done' : 'finished'} onPick={pick} onOpen={() => onOpen(card.lead.node.key)} onBack={() => setSel(undefined)} />
            : <MapKey />}
        </aside>
      </div>
    </div>
  );
}

/** A sentence of several parts as one piece of text each, so each is said in the player's language on its own (gameText.ts). */
const pieces = (s: string): string[] => s.split(/(; | · )/);

/** What the map's colours, boxes and chips mean. */
function MapKey() {
  return (
    <div className="pm-help">
      <p><b>Click a step</b> to see every result of its move and where each one leads.</p>
      <ul className="pm-key">
        <li><span className="pm-k pm-k-route" />The route most crafts take</li>
        <li><span className="pm-k pm-k-up" />A wanted mod lands: on to the next goal</li>
        <li><span className="pm-k pm-k-side" />To another step for the same goal</li>
        <li><span className="pm-k pm-k-back" />A wanted mod is lost: back a goal</li>
        <li><span className="pm-chip pm-chip-again">↻ again</span>nothing changes, do the same step</li>
        <li><span className="pm-chip pm-chip-restart">start over</span>the item is given up for a new base</li>
        <li><span className="shape" aria-hidden="true"><span className="shape-c shape-want" /><span className="shape-c shape-junk" /><span className="shape-c shape-empty" /><span className="shape-bar" /><span className="shape-c shape-low" /><span className="shape-c shape-empty" /></span>the item&apos;s prefixes | suffixes: blue a wanted mod, orange one below your tier, grey one you didn&apos;t ask for, empty a free slot</li>
        <li><span className="pm-k-box pm-k-next" />where the selected step can lead</li>
        <li><span className="pm-k-box pm-k-prev" />steps that lead to it</li>
      </ul>
      <p className="pm-fine">Drag to move around. Zoom with the buttons, Ctrl and the mouse wheel, or two fingers.</p>
    </div>
  );
}

function CardDetail({ card, data, icons, words, moveOf, estimate, done, onPick, onOpen, onBack }: {
  /** What finishing reads as (`whereWords`). */
  done: string;
  card: MapCard; data: PlanMapData; icons: (label: string) => ReactNode; words: (sentence: string) => string; moveOf: (lead: WalkStep) => string; estimate: boolean;
  onPick: (id: string) => void; onOpen: () => void; onBack: () => void;
}) {
  const col = data.columns[card.col];
  const approx = estimate || card.count > 1 ? '≈' : '';
  const kindOf = (r: MapResult): string => {
    if (r.to.kind === 'done') return 'done';
    if (r.to.kind === 'restart') return 'restart';
    if (r.to.kind === 'again') return 'same';
    const to = data.byId.get(r.to.id);
    return !to ? 'same' : to.col > card.col ? 'progress' : to.col < card.col ? 'setback' : 'onward';
  };
  return (
    <div className="pm-detail">
      <p className="pm-d-head">
        <span className="pm-no">{card.no}</span> Goal {col?.no}{card.onRoute ? ' · on the main route' : ''}
        <button type="button" className="pm-d-x" onClick={onBack} aria-label="Close this step">×</button>
      </p>
      <p className="pm-d-have">You have: {pieces(words(card.lead.have))}{card.count > 1 && ` (and ${card.count - 1} items like it)`}</p>
      <p className="pm-d-move">{icons(card.lead.label)}<b>{moveOf(card.lead)}</b></p>
      <p className="pm-fine">{card.visits < 0.1 ? 'Fewer than 1 craft in 10 reaches this step.' : `An average craft reaches this step about ${card.visits < 10 ? Math.round(card.visits * 10) / 10 : Math.round(card.visits)} ${card.visits >= 0.95 && card.visits < 1.05 ? 'time' : 'times'}.`}</p>
      <h3 className="pm-d-title">Every result</h3>
      <ul className="pm-results">
        {card.results.map((r, i) => {
          const to = r.to;
          return (
            <li key={i} className={`pm-r pm-r-${kindOf(r)}`}>
              <span className="pm-r-p">{approx}{pct(r.p)}</span>
              <span className="pm-r-what">{pieces(r.what)}</span>
              {to.kind === 'card'
                ? <button type="button" className="sc-link pm-r-to" onClick={() => onPick(to.id)}>→ {whereWords(r, done)}</button>
                : <span className="pm-r-to">→ {whereWords(r, done)}</span>}
            </li>
          );
        })}
      </ul>
      <button type="button" className="s-primary pm-open" onClick={onOpen}>{`Open step ${card.no} in the plan`}</button>
    </div>
  );
}
