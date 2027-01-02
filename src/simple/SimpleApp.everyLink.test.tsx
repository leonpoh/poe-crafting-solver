// EVERY LINK ON EVERY STEP CARD OPENS THE CARD FOR THE ITEM IT SAYS YOU HOLD (the maintainer's ask, 2026-12-17, after a
// third report of a link opening a card with other mods). Real crafts, solved for real and drawn by the real page;
// each result's link is followed and the card it opens is read against the item the result draws: as many mods on
// each side, the same wanted mods (by their words; a group's "+X … or …" holds its member's words), the same marks.
// A start over has a button, and it opens card 1.1. Left out, as it leads somewhere else by design: a result the plan fixes with
// one more orb first ("Next, use …, then"), whose card holds the item after that orb. A Flux that waits for the end of the
// next part ("The Blazing Flux comes after part 2") is no such orb: that link is checked like any other.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { leftEnglish, textsOf } from '../test/leftEnglish.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { MARK_LINE } from './words.ts';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
/** Answer a whole craft from a bought Magic item as one too big to work out, so that fracturing it first is what is left. */
let noWhole = false;
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try {
        const r = runSolve(engine, req, onProgress);
        const whole = noWhole && req.kind === 'lab' && 'item' in req.from && req.from.item.rarity === 'magic' && req.targets.length > 1;
        ok(whole ? { ...r, markov: { ...r.markov, feasible: false, expectedCost: Infinity } } : r);
      } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

/** An item as a card draws it: per side, its mods' words (wanted) or kind (anything else), and their marks. */
type Line = { side: string; want: boolean; words: string; marks: string };
const words = (t: string) => t.replace(/ \((crafted|essence)\)$/, '').replace(/\(?[\d.]+(?:–[\d.]+)?\)?|\bX\b/g, '#').trim();
function linesOf(card: Element): Line[] {
  const mods = card.querySelector('ul.mc-mods');
  if (!mods) return [];
  return [...mods.querySelectorAll(':scope > li')]
    .filter((li) => /\bmc-(want|junk|low)\b/.test(li.className) && !li.classList.contains('mc-removed'))
    .map((li) => {
      const c = li.cloneNode(true) as HTMLElement;
      c.querySelectorAll('.mc-tag, .mc-new, .mc-gone').forEach((x) => x.remove());
      return {
        side: li.classList.contains('mc-prefix') ? 'prefix' : li.classList.contains('mc-suffix') ? 'suffix' : 'any', want: li.classList.contains('mc-want'), words: words(c.textContent ?? ''),
        marks: `${li.classList.contains('mc-fractured') ? 'F' : ''}${li.classList.contains('mc-desecrated') ? 'D' : ''}`,
      };
    });
}
/** `shown` (a result's item) is the item `opened` (the card a link opens) holds. */
function same(shown: Line[], opened: Line[], yours?: string): string | null {
  if (shown.length !== opened.length) return `${shown.length} mods shown, ${opened.length} on the card`;
  for (const side of ['prefix', 'suffix']) {
    const a = shown.filter((l) => l.side === side).length, b = opened.filter((l) => l.side === side).length;
    if (a !== b) return `${a} ${side}es shown, ${b} on the card`;
  }
  const wa = shown.filter((l) => l.want).map((l) => l.words);
  if (yours) wa.push(words(yours));
  const wb = opened.filter((l) => l.want).map((l) => l.words);
  if (wa.length !== wb.length) return `${wa.length} wanted mods shown, ${wb.length} on the card`;
  const left = [...wb];
  for (const w of wa) {
    const i = left.findIndex((x) => x === w || x.split(' or ').includes(w) || w.split(' or ').includes(x));
    if (i < 0) return `"${w}" shown, not on the card (${wb.join(' / ')})`;
    left.splice(i, 1);
  }
  // A low roll is named on both or on neither: a part's finish calls it plain junk, as the next part's card does (2026-12-29).
  const lows = (ls: Line[]) => ls.map((l) => l.words).filter((w) => w.startsWith('Junk: low')).sort().join(' / ');
  if (lows(shown) !== lows(opened)) return `low rolls "${lows(shown)}" shown, "${lows(opened)}" on the card`;
  const marks = (ls: Line[]) => ls.map((l) => `${l.side}${l.marks}`).filter((m) => /[FD]/.test(m)).sort().join();
  if (!yours && marks(shown) !== marks(opened)) return `marks ${marks(shown)} shown, ${marks(opened)} on the card`;
  return null;
}

/** `ready`: what is on the page once the craft is worked out, where that is not yet a plan. */
async function open(c: SharedCraft, ready = (): boolean => document.querySelectorAll('ol.lv .lv-one').length > 0): Promise<void> {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(c)}`);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  await userEvent.setup().click(await screen.findByRole('button', { name: EN['run.go'] }));
  await waitFor(() => expect(ready()).toBe(true), { timeout: 240_000 });
}

/** Every text of every card walked, for the last test here: numbers as 1, one of each. */
const drawnTexts = new Set<string>();

/** A ladder by its place on the page, read afresh: step 2's is drawn anew when step 1 hands it an item. */
const lv = (i: number): Element => document.querySelectorAll('ol.lv')[i]!;
const current = (ladder: Element) => ladder.querySelector('.lv-one')!;
const cardNo = (ladder: Element) => current(ladder).querySelector('.lv-stepno')?.textContent ?? '';
/** The item the ladder's card holds (a finished item's box when it shows the end). */
const holds = (ladder: Element) => linesOf(current(ladder).querySelector('.fl-from') ?? current(ladder));
const isLink = (b: Element) => /^\d+\.\d+$/.test((b.textContent ?? '').trim()) || /^Go on to part/.test(b.textContent ?? '') || b.closest('.fl-yours') !== null;

/** What a card says about its own item and results that they contradict (the second scan of every card, 2026-12-29). */
function cardWrong(card: Element): string[] {
  const wrong: string[] = [];
  const from = linesOf(card.querySelector('.fl-from')!);
  const outs = [...card.querySelectorAll('li.fl-out')].filter((o) => o.querySelector('.mc'));
  const green = (ls: Line[]) => ls.filter((l) => l.marks.includes('D'));
  const count = (ls: Line[], side: string) => ls.filter((l) => l.side === side).length;
  const aims = /^Aims for (.*)$/.exec(card.querySelector('.lv-title')?.textContent ?? '')?.[1]?.split(' or ').map(words) ?? [];
  for (const a of aims) if (from.some((l) => l.want && l.words === a)) wrong.push(`aims for ${a}, which the item has`);
  if (/\+X\b|\bX%/.test(card.querySelector('.fl-keep')?.textContent ?? '')) wrong.push(`a keep note with no number: ${card.querySelector('.fl-keep')!.textContent}`);
  const drawn = new Set<string>();
  outs.forEach((o, i) => {
    const item = linesOf(o.querySelector('.mc')!);
    if (green(item).length > 1) wrong.push(`result ${i + 1}: ${green(item).length} desecrated mods on one item`);
    const full = /No (prefix|suffix) slot left/.exec(o.textContent ?? '')?.[1];
    // A bone on a full side swaps one of its mods and can't be used again, so there it is the reason, though the side was full before (2026-12-30).
    const bone = green(item).length === 1 && green(from).length === 0;
    // On an item full on both sides it may swap a mod of the other one: where the plan starts over from that, the side a wanted mod still needs is the reason.
    const both = /^Desecrate/.test(card.querySelector('.fl-orb b')?.textContent ?? '') && !!o.querySelector('.fl-over')
      && item.length === from.length && count(from, 'prefix') === 3 && count(from, 'suffix') === 3 && !!full && count(item, full) === 3;
    const swapped = bone && (both || green(item)[0]!.side === full);
    if (full && !swapped && count(item, full) <= count(from, full)) wrong.push(`result ${i + 1}: "no ${full} slot left", and this roll added none`);
    const id = `${o.querySelector('.mc-mods')!.innerHTML}|${o.querySelector('.fl-next')!.textContent}`;
    if (drawn.has(id)) wrong.push(`result ${i + 1}: drawn the same as one before it, and leads to the same place`);
    drawn.add(id);
  });
  // An orb that takes a random mod can take the bone's junk one: one of the results says so.
  const bone = green(from).find((l) => !l.want);
  if (bone && /^Orb of Annulment$|^Chaos Orb$/.test(card.querySelector('.fl-orb b')?.textContent ?? '') && !card.querySelector('.mc-removed.mc-desecrated')) {
    wrong.push('no result takes the desecrated mod off');
  }
  return wrong;
}

/** Follow a ladder's own links to a card with a "Start over" button, press it, and say which card the plan then shows first. */
function startOver(li: number): string {
  const tried = new Set<string>();
  for (let g = 0; g < 500; g++) {
    const btn = current(lv(li)).querySelector('button.fl-over-go');
    if (btn) { fireEvent.click(btn); return cardNo(lv(0)); }
    const next = [...current(lv(li)).querySelectorAll('li.fl-out button.sc-link')].find((b) => /^\d+\.\d+$/.test((b.textContent ?? '').trim()) && !tried.has(b.textContent.trim()));
    if (next) { tried.add(next.textContent.trim()); fireEvent.click(next); continue; }
    const back = [...current(lv(li)).querySelectorAll('button')].find((b) => /Back/.test(b.textContent ?? ''));
    if (!back || back.disabled) break;
    fireEvent.click(back);
  }
  return 'nothing: no card with the button was reached';
}

/**
 * Walk every card of every ladder, following each link of each result, and check where it lands. Returns what it
 * checked and what went wrong.
 */
async function walk(look?: (out: Element) => void): Promise<{ checked: number; wrong: string[]; over: number[]; lows: number }> {
  const count = document.querySelectorAll('ol.lv').length;
  /** The plan's first card, as it opens: where every start over leads (a bought base's own first card is not always 1.1). */
  const first = cardNo(lv(0));
  const wrong: string[] = [];
  /** Per ladder: how many results start the plan over. Each needs a button (a step 2's had none until 2026-12-29). */
  const over: number[] = [];
  let lows = 0;
  let checked = 0;
  // The same item linking to the same numbered card shows on many cards (a Chaos that lands junk, from 1.3 and from 1.5
  // alike): the check reads only that card and that item, so each pair is followed once. Following every copy made
  // this file the suite's slowest (2,769 clicks on the two-step craft, 2026-12-18). Links into the next goal are all
  // followed: the card they open is worked out from the ending itself, which two endings drawn alike may not share.
  const followed = new Set<string>();
  for (let li = 0; li < count; li++) {
    const seen = new Set<string>();
    const visit = async (): Promise<void> => {
      const no = cardNo(lv(li));
      if (!no || seen.has(no)) return;
      seen.add(no);
      const outs = [...current(lv(li)).querySelectorAll('li.fl-out')].length;
      for (const s of textsOf(current(lv(li)))) drawnTexts.add(s.replace(/\d+(?:\.\d+)?/g, '1'));
      for (const w of cardWrong(current(lv(li)))) wrong.push(`ladder ${li + 1}, card ${no}: ${w}`);
      for (let o = 0; o < outs; o++) {
        const out = current(lv(li)).querySelectorAll('li.fl-out')[o]!;
        // The item a result draws is one that can exist: no side past its slots, and every mod on a side by name or as junk
        // ("Any mod" was one the card had lost track of, and matched whatever the next card held: 2026-12-29).
        look?.(out);
        // Step 0's own cards are the exception: what else landed beside the mod to lock really is any mod.
        const zero = lv(li).closest('.s-result')?.querySelector('.s-zero') !== null;
        const drawn = linesOf(out.querySelector('.mc')!);
        const sides = ['prefix', 'suffix'].map((x) => drawn.filter((l) => l.side === x).length);
        // The Mark of the Abyssal Lord is drawn on no side: the planner doesn't say which (words.ts `MARK_LINE`). It takes one of the six slots.
        const marks = drawn.filter((l) => l.words === MARK_LINE).length;
        if (Math.max(...sides) > 3 || marks > 1 || drawn.length > 6 || (!zero && drawn.some((l) => l.side === 'any' && l.words !== MARK_LINE))) wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}: not an item that can exist | ${JSON.stringify(drawn)}`);
        const [added, gone] = ['.mc-added', '.mc-removed'].map((x) => out.querySelectorAll(x).length) as [number, number];
        if (/^Chaos Orb$|^Orb of Annulment$/.test(current(lv(li)).querySelector('.fl-orb b')?.textContent ?? '') && (added > 1 || gone > 1)) {
          wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}: one orb takes ${gone} mods off and adds ${added}`);
        }
        if (/start(s)? over|new (white )?base/i.test(out.querySelector('.fl-next')?.textContent ?? '')) {
          over[li] = (over[li] ?? 0) + 1;
          if (!out.querySelector('.fl-next button')) wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}: starts over with no button | ${out.querySelector('.fl-next')?.textContent}`);
        }
        if (/Next, use|Remove a mod with|Not good enough|new white base|new base|Start over|back to the start/i.test(out.textContent ?? '')) continue;
        // The low rolls' links first: the last link followed draws the next ladder, as before there were any.
        const linksOf = (el: Element) => { const all = [...el.querySelectorAll('button.sc-link')].filter(isLink); const low = (b: Element) => b.closest('[data-low]') !== null; return [...all.filter(low), ...all.filter((b) => !low(b))]; };
        const links = linksOf(out).length;
        for (let k = 0; k < links; k++) {
          const outNow = current(lv(li)).querySelectorAll('li.fl-out')[o]!;
          const btn = linksOf(outNow)[k]!;
          const drawn0 = linesOf(outNow.querySelector('.mc')!);
          const label = (btn.textContent ?? '').trim();
          // "If it is one you want but below your tier": the card it opens names that low roll, never "Junk suffix" (2026-12-30).
          const low = btn.closest('.fl-yours[data-low]') !== null;
          const at = low ? drawn0.findIndex((l) => /, for part #$/.test(l.words) && !l.marks) : -1;
          const shown = low ? drawn0.map((l, i) => (i === at ? { ...l, words: `Junk: ${label} (blocks yours)` } : l)) : drawn0;
          const yours = btn.closest('.fl-yours') && !low ? label : undefined;
          const to = /^Go on to part/.test(label) || yours || low ? li + 1 : li;
          if (to >= count) continue;
          const pair = `${li}|${label}|${JSON.stringify(shown)}`;
          if (to === li && followed.has(pair)) continue;
          if (to === li) followed.add(pair);
          fireEvent.click(btn);
          for (let w = 0; w < 100 && !lv(to)?.querySelector('.lv-one'); w++) await new Promise((r) => setTimeout(r, 20));
          await new Promise((r) => setTimeout(r, 0));
          const into = lv(to);
          if (!into?.querySelector('.lv-one')) { wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}, link "${label}": no card drawn after it (${document.querySelectorAll('ol.lv').length} ladders) ${document.querySelectorAll('.s-result')[to]?.textContent?.slice(0, 600)}`); continue; }
          const say = [...(into.closest('.s-result')?.querySelectorAll('[role=status]') ?? [])].map((s) => s.textContent).join(' ');
          // Step 2 says it has no plan from this item: its cards are its usual ones, and it says so (not a silent mismatch).
          if (to !== li && /has no plan drawn from the item|Starting over is cheaper than going on with the item/.test(say)) continue;
          // Into the next step: its plan is drawn from this very item, and says so (an item it happens to have a card
          // for is not enough: on a bigger craft the usual drawing has none, and the link fell back to another card).
          const done0 = current(into).classList.contains('lv-done');
          // Step 0 always ends on the one item the next step starts from, so there is nothing to say: only the item is checked.
          const fromZero = lv(li).closest('.s-result')?.querySelector('.s-zero') !== null;
          if (to !== li && !done0 && !fromZero && !/starts from the item you finished part 1 with/.test(say)) {
            wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}, link "${label}": step ${to + 1} is not drawn from this item (${say || 'no note'})`);
          }
          // The item is already the step's finished one: its "Done" box, which counts the wanted mods it holds.
          const done = current(into).classList.contains('lv-done');
          const need = Number(/(\d+) of \1 wanted mods/.exec(current(into).textContent ?? '')?.[1] ?? NaN);
          const why = done
            ? (shown.filter((l) => l.want).length + (yours ? 1 : 0) === need ? null : `the finished item's box opened, for an item with ${shown.filter((l) => l.want).length + (yours ? 1 : 0)} of ${need} wanted mods`)
            : same(shown, holds(into), yours);
          checked++;
          if (low) lows++;
          if (why) wrong.push(`ladder ${li + 1}, card ${no}, result ${o + 1}, link "${label}" → ${cardNo(into)}: ${why} | ${JSON.stringify(shown)} | ${JSON.stringify(holds(into))} | ${say} | CARD ${current(lv(li)).textContent?.slice(0, 900)}`);
          // Off that ladder's path again: each entry left there made it longer, past the way back this walk looks for.
          if (low) { const b = [...current(into).querySelectorAll('button')].find((x) => /Back/.test(x.textContent ?? '')); if (b && !b.disabled) fireEvent.click(b); }
          if (to === li) {
            await visit();
            // Back to this card: behind the one opened, or ahead of it when the link went back to a card on the path.
            for (const way of [/Back/, /Forward/]) {
              for (let g = 0; g < 5_000 && cardNo(lv(li)) !== no; g++) {
                const b = [...current(lv(li)).querySelectorAll('button')].find((x) => way.test(x.textContent ?? ''));
                if (!b || b.disabled) break;
                fireEvent.click(b);
              }
            }
            if (cardNo(lv(li)) !== no) throw new Error(`no way back to card ${no} from ${cardNo(lv(li))}`);
          }
        }
      }
    };
    await visit();
    if (over[li]) {
      const at = startOver(li);
      if (at !== first) wrong.push(`ladder ${li + 1}: "Start over" opens ${at || 'no card'}`);
    }
  }
  return { checked, wrong, over, lows };
}

const boots = (targets: SharedCraft['targets'], split: SharedCraft['split']): SharedCraft => ({
  startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', targets, runes: [], baseDiv: '1', budgetDiv: '', spare: true, split, fracture: false, whittle: false,
});

describe('every link on every step card opens the card holding the item it shows', () => {
  it('a one-step craft', async () => {
    await open(boots([{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }], 'auto'));
    const { checked, wrong } = await walk();
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(3);
  }, 600_000);

  it('a two-step craft on a base that costs next to nothing, whose step 2 starts over at card 1.1 (2026-12-29)', async () => {
    await open({ ...boots([{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 3 }, { modId: 'Boots_dex/ColdResistance', tierDisplay: 3 }], 'prefixes'), baseDiv: '0.001' });
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const { checked, wrong, over } = await walk();
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(5);
    expect(over[1]).toBeGreaterThan(0);
  }, 900_000);

  it('a two-step craft, its "Go on to part" and "go on with it: <mod>" links too', async () => {
    await open(boots([{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 4 }, { modId: 'Boots_dex/ColdResistance', tierDisplay: 4 }], 'prefixes'));
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const { checked, wrong, lows } = await walk();
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(5);
    expect(lows).toBeGreaterThan(0);
  }, 900_000);

  // At tier 3 step 1 also ends on a rolled Fire Resistance with an Essence's beside it, and step 2 on either resistance (2026-12-29).
  it.each([4, 3])('a two-step craft with a group ("any 1 of" two resistances) at tier %i, as on the Gold Amulet report', async (tier) => {
    await open({ startMode: 'white', baseId: 'Rings', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'prefixes', fracture: false, whittle: false,
      targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: tier }, { modId: 'Rings/FireResistance', tierDisplay: tier, slot: 1, need: 1 }, { modId: 'Rings/ColdResistance', tierDisplay: tier, slot: 1, need: 1 }] });
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const { checked, wrong } = await walk();
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(5);
  }, 900_000);

  it('a craft that can finish with a Flux says so on the card, and draws the resistance the item really has (2026-12-29)', async () => {
    await open({ ...boots([{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }, { modId: 'Rings/FireResistance', tierDisplay: 4 }], 'prefixes'), baseId: 'Rings', baseName: 'Ruby Ring', spare: false });
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const flux: string[] = [];
    const { wrong } = await walk((out) => { if (/Next, use (a )?Blazing Flux, then/.test(out.textContent ?? '')) flux.push(linesOf(out.querySelector('.mc')!).filter((l) => l.want).map((l) => l.words).join()); });
    expect(wrong).toEqual([]);
    expect(flux.length).toBeGreaterThan(0);
    for (const f of flux) expect(f).toMatch(/Cold|Lightning/);
    for (const f of flux) expect(f).not.toMatch(/Fire/);
  }, 900_000);

  // The plan of part 2 keeps a Cold Resistance as it landed and pays the Flux after its own mods. Part 1 said to use the Flux
  // first, and where the same orb could also land the Fire, the link opened the card of an item with Fire on it (2026-12-29).
  it('part 1 ending on a resistance a Flux turns goes on to part 2 with it, the Flux after part 2', async () => {
    await open({ ...boots([{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }, { modId: 'Rings/FireResistance', tierDisplay: 2 }], 'suffixes'), baseId: 'Rings', baseName: 'Ruby Ring' });
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const tried = new Set<string>(), read = new Set<string>();
    const wrong: string[] = [];
    /** Cards whose move can end part 1 on the Fire and on a sibling, and the siblings' links followed. */
    let both = 0, links = 0;
    for (let g = 0; g < 300 && (both < 3 || links < 12); g++) {
      const no = cardNo(lv(0));
      const ends = () => [...current(lv(0)).querySelectorAll('li.fl-out')].filter((o) => /Go on to part 2/.test(o.textContent ?? ''));
      const isSib = (o: Element) => linesOf(o.querySelector('.mc')!).some((l) => l.want && /Cold|Lightning/.test(l.words)) && !linesOf(o.querySelector('.mc')!).some((l) => l.want && /Fire/.test(l.words));
      if (!read.has(no)) {
        read.add(no);
        const n = ends().length;
        if (ends().some(isSib) && !ends().every(isSib)) both++;
        for (let k = 0; k < n; k++) {
          const out = ends()[k]!;
          const said = out.querySelector('.fl-next')!.textContent ?? '';
          if (isSib(out) !== /The Blazing Flux comes after part 2, if you still need it\./.test(said) || /Next, use/.test(said)) wrong.push(`${no}, result ${k + 1}: ${said}`);
          if (!isSib(out)) continue;
          links++;
          const shown = linesOf(out.querySelector('.mc')!);
          fireEvent.click([...out.querySelectorAll('button.sc-link')].find((b) => /^Go on to part/.test(b.textContent ?? ''))!);
          const why = same(shown, holds(lv(1)));
          if (why) wrong.push(`${no}, result ${k + 1} → ${cardNo(lv(1))}: ${why}`);
        }
      }
      const next = [...current(lv(0)).querySelectorAll('li.fl-out button.sc-link')].find((b) => /^\d+\.\d+$/.test((b.textContent ?? '').trim()) && !tried.has(b.textContent.trim()))
        ?? [...current(lv(0)).querySelectorAll('button')].find((b) => /Back/.test(b.textContent ?? '') && !b.disabled);
      if (!next) break;
      tried.add((next.textContent ?? '').trim());
      fireEvent.click(next);
    }
    expect(wrong).toEqual([]);
    expect(both).toBeGreaterThan(0);
    expect(links).toBeGreaterThan(5);
  }, 900_000);

  // `walk` skipped a result with a Flux still to use, and counted a low roll as any junk: both hid this one (2026-12-29).
  it('Life taken as yours beside a Cold a Flux turns is the finished item, not the card of one with a low resistance', async () => {
    await open({ ...boots([{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }, { modId: 'Rings/FireResistance', tierDisplay: 2 }], 'suffixes'), baseId: 'Rings', baseName: 'Ruby Ring' });
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2), { timeout: 300_000 });
    const tried = new Set<string>();
    let found: { shown: Line[]; btn: Element } | undefined;
    for (let g = 0; g < 300 && !found; g++) {
      for (const out of current(lv(0)).querySelectorAll('li.fl-out')) {
        const btn = out.querySelector('.fl-yours button');
        const shown = linesOf(out.querySelector('.mc')!);
        if (btn && /The Blazing Flux comes after part 2/.test(out.textContent ?? '') && shown.filter((l) => l.words === 'Junk suffix').length === 2) found = { shown, btn };
      }
      if (found) break;
      const next = [...current(lv(0)).querySelectorAll('li.fl-out button.sc-link')].find((b) => /^\d+\.\d+$/.test((b.textContent ?? '').trim()) && !tried.has(b.textContent.trim()))
        ?? [...current(lv(0)).querySelectorAll('button')].find((b) => /Back/.test(b.textContent ?? '') && !b.disabled);
      if (!next) break;
      tried.add((next.textContent ?? '').trim());
      fireEvent.click(next);
    }
    expect(found?.shown.filter((l) => l.want).map((l) => l.words).join()).toMatch(/^\+#% to (Cold|Lightning) Resistance$/);
    fireEvent.click(found!.btn);
    expect(current(lv(1)).classList.contains('lv-done'), `${cardNo(lv(1))}: ${JSON.stringify(holds(lv(1)))}`).toBe(true);
  }, 900_000);

  // A bought base: used as it is or fractured first (FindBases.tsx), and, on a craft that weighs the Fracturing Orb, fractured
  // or bought fractured (StartChoice.tsx), each put on the page. "First" at cheap Fracturing and Annulment Orbs, so that it
  // wins, and with the whole craft out of the way, which can do everything it does.
  it.each([
    ['as it is', '0.3', 1],
    ['fractured first', '0.01', 0.0001],
    ['bought fractured', '0.3', 0.0001],
    // Its own price: at the first one's, the whole craft that one kept would be found again (`noWhole`).
    ['bought and fractured', '0.31', 0.0001],
  ])('a plan from a bought base, %s', async (way, price, orbs) => {
    noWhole = way === 'fractured first' || way === 'bought and fractured';
    const shipped = engine.prices;
    engine.prices = { ...shipped, currency: { ...shipped.currency, fracturing: shipped.currency.fracturing! * orbs, annul: shipped.currency.annul! * orbs } };
    try {
      const weighs = way === 'bought fractured' || way === 'bought and fractured';
      await open({ ...boots([{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 3 }, { modId: 'Boots_dex/IncreasedLife', tierDisplay: 3 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 3 }], 'auto'), fracture: weighs },
        weighs ? () => screen.queryByRole('region', { name: 'Which base should you start with?' }) !== null : undefined);
      const user = userEvent.setup();
      const card = within(await screen.findByRole('region', { name: weighs ? 'Which base should you start with?' : 'Start from a bought base?' }, { timeout: 300_000 }));
      if (weighs) {
        const kind = way === 'bought fractured' ? 'Already fractured' : 'Magic';
        const row = () => [...document.querySelectorAll<HTMLElement>('.sb-row')].find((r) => /Movement Speed/.test(r.textContent ?? '') && within(r).queryByText(kind))!;
        await user.type(within(row()).getByRole('textbox'), price);
        await user.click(await card.findByRole('button', { name: 'Show my plan' }, { timeout: 300_000 }));
        await user.click(await within(row()).findByRole('radio', { name: way === 'bought fractured' ? /^Already locked/ : /^Fracture it/ }, { timeout: 300_000 }));
      } else {
        await user.click(card.getByRole('button', { name: 'Find bases to fracture' }));
        await user.type(card.getByLabelText(/^Price with .*Movement Speed/), price);
        await user.click(card.getByRole('button', { name: 'Compare 1 base' }));
        await card.findByText('Everything we compared', {}, { timeout: 300_000 });
        await user.click(card.getAllByRole('button', { name: /^Use/ })[0]!);
      }
      await screen.findByText(/^(The base|Bases) you buy/, {}, { timeout: 300_000 });
      await waitFor(() => expect(document.querySelectorAll('.s-zero').length).toBe(way === 'fractured first' || way === 'bought and fractured' ? 1 : 0), { timeout: 300_000 });
      const { checked, wrong } = await walk();
      expect(wrong).toEqual([]);
      expect(checked).toBeGreaterThan(2);
    } finally { engine.prices = shipped; noWhole = false; }
  }, 900_000);

  // What the cards above drew, in every other language: a text no language can say whole is one a player reads half in English.
  it('no language leaves a word of the cards in English', () => {
    expect(drawnTexts.size).toBeGreaterThan(50);
    expect(leftEnglish(drawnTexts)).toEqual([]);
  });
});
