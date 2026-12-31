// WHAT ONE PART OF A CRAFT HANDS THE NEXT: the one record of it. Each part is solved on its own, the next one from the item this one is
// asked to leave. What it really leaves, which of the next part's mods may be on it already, and whose item it is were read apart by the
// cost, the cards and the overlay, and three scans in a row found two of them reading it differently (2026-12-31).
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD } from '../../packages/engine/src/comesFractured.ts';
import type { ExistingItem } from '../lib/engineTypes.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { noteError } from '../lib/siteErrors.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { indexEndings, knownEndings, landedEndings, okayEndings, startsOf, type Ending } from './carry.ts';

type Side = 'prefix' | 'suffix';
/** A part as asked and as solved: its table, where it was solved to the end. */
export interface Part { readonly req: SolveRequest; readonly title: string; readonly routes?: RouteTable | undefined; /** It throws the player's item away at once. */ readonly tossed?: boolean }

export interface HandOver {
  /** Every way the part ends, as the next part reads it, the likeliest first. */
  readonly ends: readonly Ending[];
  /** Each one's item in the next part's plan. */
  readonly at: readonly number[];
  /** The side the next part works on, where this one may have left mods. */
  readonly side: Side;
  /** `ends` with the mods left okay counted as okay ("Anything except mods I don't want"), not as this part's own table reads them. */
  readonly asOkay: boolean;
}

/** The item a part starts from, or undefined for a white base. */
export const startItemOf = (req: SolveRequest): ExistingItem | undefined => (req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined);

/** The side a part works on. A rune socketed last names its parts otherwise: its middle one was read as the prefixes' (2026-12-30). */
const sideOf = (title: string): Side => (/\.suffixes$|\.rl2$/.test(title) ? 'suffix' : 'prefix');

/**
 * What `a` hands `b`. `starts`: where `a` itself starts, on a middle part. `okay`: how often a mod left on `b`'s side is one the player
 * is fine with. Undefined where the endings are not worked out yet (`carryLater`), `'unread'` where some ending is no item of `b`'s plan.
 */
export function handOver(a: Part, b: Part, starts: ReturnType<typeof startsOf> | undefined, okay: (side: Side) => number): HandOver | undefined | 'unread' {
  if (!a.routes || !b.routes) return undefined;
  const ended = knownEndings(a.routes, starts ?? undefined);
  if (!ended) return undefined;
  const side = sideOf(b.title);
  // What it left on the other side is now and then a mod the next part wants (`landedEndings`), or one that is okay.
  const plain = landedEndings(ended, b.routes);
  const read = b.routes.rolls ? plain : okayEndings(plain, b.routes, side, okay(side));
  const found = read !== plain && read.length ? indexEndings(b.routes, read) : null;
  const at = found ?? (plain.length ? indexEndings(b.routes, plain) : null);
  return at ? { ends: found ? read : plain, at, side, asOkay: found !== null } : 'unread';
}

/** Why `b` can't follow `a`, in words for the maintainer; none when it can. `sameMod`: whether two ids are one mod to the player (an Essence's copy). */
export function handOverProblems(a: Part, b: Part, sameMod: (x: string, y: string) => boolean = (x, y) => x === y): string[] {
  const item = startItemOf(b.req);
  if (!item) return [`starts from a white base, not from what "${a.title}" leaves`];
  // What `a` can leave for sure: the mods it is asked for, and those of the item it starts from, unless it throws that item away.
  const own = a.tossed ? undefined : startItemOf(a.req);
  const left = [...a.req.targets, ...(own ? [...own.prefixes, ...own.suffixes] : [])].map((t) => t.modId);
  // The mod that opens a slot on a jewel (Potent Liquid Contempt's) comes with the emotion the part uses.
  const mods = [...item.prefixes, ...item.suffixes].filter((m) => m.modId !== ALLOWED_PREFIX_MOD && m.modId !== ALLOWED_SUFFIX_MOD);
  const missing = mods.filter((m) => !left.some((id) => sameMod(id, m.modId)));
  const locked = mods.filter((m) => m.fractured && !missing.includes(m) && a.tossed);
  return [
    ...missing.map((m) => `needs ${m.modId}, which "${a.title}" does not leave`), ...locked.map((m) => `needs ${m.modId} locked, and "${a.title}" throws the locked item away`),
    ...(startItemOf(a.req)?.baseId !== undefined && startItemOf(a.req)!.baseId !== item.baseId ? [`is on ${item.baseId}`] : []),
  ];
}

/** The next part's mods this one may already land: the next aims for them, this one does not. To the part after the next they are junk until then. */
export const landsForNext = (a: SolveRequest, b: SolveRequest | undefined): ReadonlySet<string> => {
  const mine = new Set(a.targets.map((t) => t.modId));
  return new Set((b?.targets ?? []).map((t) => t.modId).filter((id) => !mine.has(id)));
};

/** A plan's parts each follow the one before; where one does not, the owner's error list says why, and a test fails. Not after part 0, which hands on its lock alone. */
export function partsFit(parts: readonly Part[], sameMod?: (x: string, y: string) => boolean): boolean {
  const why = parts.slice(1).flatMap((b, i) => handOverProblems(parts[i]!, b, sameMod).map((w) => `"${b.title}" ${w}`));
  if (why.length === 0) return true;
  const error = new Error(`Parts do not fit: ${why.join('; ')}`);
  if (import.meta.env.MODE === 'test') throw error;
  noteError(error, 'plan');
  return false;
}
