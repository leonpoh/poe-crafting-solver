// Two mods the solver can't tell apart (realFinish.ts `twins`), as a card names them. Kept apart from LevelLadder.tsx, which is
// past the size the codebase keeps files under.
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { MiniLine } from './MiniCard.tsx';
import { isCarved } from './StateStrip.tsx';

const markOf = (n: EnginePolicyNode, x: PolicyMod): string => `${isCarved(n, x)}${n.fracturedTarget === x.text || n.fracturedAlso?.includes(x.text) === true}`;

/** Whether the item's copies of these mods carry the same marks: with one of them green, the solver does not say which it is. */
export const markedAlike = (n: EnginePolicyNode, xs: readonly PolicyMod[]): boolean => new Set(xs.map((x) => markOf(n, x))).size <= 1;

/** A mod's words without where it came from, and without its numbers too. */
const plain = (t: string): string => t.replace(/ \((?:essence|crafted)\)$/, '');
const blank = (t: string): string => plain(t).replace(/\(?[\d.]+(?:–[\d.]+)?\)?/g, 'X');

/**
 * A mod asked for once that an item holds twice, one from an essence: the rolled one is the mod, the essence's is junk (lowRoll.ts
 * `isSpare`). A roll that lands or takes one of the two turns which is which, and was drawn as taking one more mod off and adding one
 * more than it does (2026-12-29). The mod stays, by the words it has now; what is left is what the roll did. `lines`: the item
 * after it, marked, with what came off; `was` and `now`: its items. The two are told by their words without the numbers: an essence's
 * Movement Speed is 30% whatever tier you asked for, and an Exalted Orb that landed a 20% beside it "lost" the essence's (2026-12-29).
 */
export function copyKept(lines: readonly MiniLine[], was: readonly MiniLine[], now: readonly MiniLine[]): MiniLine[] {
  // A locked one never leaves, so it was never taken off: it is the one that was there, whichever of the two counts now. Beside a rolled
  // one that landed it was drawn as NEW too (2026-12-30).
  const locked = (l: MiniLine): string | undefined => (l.fractured && (l.spare !== undefined || l.k === 'want') ? `${l.side} ${blank(l.spare ?? l.t)}` : undefined);
  const shut = new Set(was.flatMap((l) => locked(l) ?? []));
  const out = lines.map((l): MiniLine => { const { added, ...old } = l; return added && shut.has(locked(l) ?? '') ? old : l; });
  for (const [spare, landed] of [...now.map((l) => [l, true] as const), ...was.map((l) => [l, false] as const)]) {
    if (spare.spare === undefined) continue;
    const copy = (l: MiniLine): boolean => l.k === 'want' && l.side === spare.side && blank(l.t).split(' or ').includes(blank(spare.spare!));
    const gone = out.findIndex((l) => l.removed && copy(l)), came = out.findIndex((l) => l.added && copy(l));
    if (gone < 0 || came < 0 || (out[gone]!.tier === 'essence') === (out[came]!.tier === 'essence')) continue;
    // The rolled one is the one that landed or came off, however the two are named now: the essence's was drawn as NEW, or as taken
    // off, beside a green mod or a 20% Movement Speed that was (2026-12-29). Two that read the same can't be told apart.
    const apart = !out[gone]!.desecrated !== !out[came]!.desecrated || plain(out[gone]!.t) !== plain(out[came]!.t);
    const said = !apart ? -1 : out.findIndex((l) => l.spare === spare.spare && l.side === spare.side && (landed ? l.added : l.removed));
    if (said >= 0) {
      const still = landed ? said : came, { added: _s, ...held } = out[still]!;
      out[still] = held;
      out.splice(landed ? gone : said, 1);
      continue;
    }
    const { added: _a, ...kept } = out[came]!;
    out[came] = kept;
    out.splice(gone, 1);
    if (out.some((l) => l.added || l.removed)) continue;
    // One junk mod for another: the copy that landed for the junk mod it took the place of, or the other way round.
    const at = out.findIndex((l) => l.k === 'junk' && l.side === spare.side && !l.crafted && !l.fractured && (l.spare !== undefined) === landed);
    if (at < 0) continue;
    out.push({ t: `Junk ${spare.side}`, k: 'junk', side: spare.side, removed: true });
    out[at] = { ...out[at]!, added: true };
  }
  return out;
}

/**
 * A Chaos Orb that takes the plain one of two such mods off and lands it again leaves an item that reads the same: that one is
 * drawn as taken off and NEW. The solver stores the item with the two names the other way round, so one orb was drawn taking
 * two resistances off and adding two (2026-12-29). Two low rolls the same way: that orb was drawn doing nothing, with a link to
 * a card that holds the same item (2026-12-30). Undefined where the item has no such pair.
 */
export function landedAgain(lines: readonly MiniLine[]): MiniLine[] | undefined {
  const marked = (l: MiniLine): boolean => !!l.desecrated || !!l.fractured;
  const i = lines.findIndex((l) => l.k !== 'junk' && !marked(l) && lines.some((x) => x !== l && x.k === l.k && x.t === l.t && x.side === l.side && marked(x)));
  return i < 0 ? undefined : [...lines.map((l, k) => (k === i ? { ...l, added: true } : l)), { ...lines[i]!, removed: true }];
}

/** The mod a "Junk: second X" line stands beside, by the words an offer has: a pick list names the mod, not what it is worth here. */
export const offeredAs = (l: MiniLine, item: readonly MiniLine[]): string | undefined =>
  (l.inWay ? l.t : l.spare === undefined ? undefined : item.find((x) => x.k === 'want' && x.side === l.side && x.tier !== 'essence' && blank(x.t).split(' or ').includes(blank(l.spare!)))?.t);
