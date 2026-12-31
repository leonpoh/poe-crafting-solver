// A solved answer's finished states and what carrying it into a step 2 needs, kept in the answer's note (answers.mjs)
// so a recipe's cost never reads the answer itself. The functions live in src/simple/planNote.ts since 2026-12-16:
// the browser that solved a plan works the note out too (serverCache.ts `sendPlan`), as this server checks no plan.
export { carryNote, goalsOf, sentNote } from '../src/simple/planNote.ts';

/** More start overs a craft than any played-out plan makes (the replay stops long before): not a real count. */
const MOST_AGAIN = 1e9;

/**
 * The note a browser sends with its plan (src/simple/planNote.ts, serverCache.ts `sendPlan`): { goals, carry, bases }, its
 * shape checked, else null. One with no `bases` (a tab from before 2026-12-27) is kept: its quality counts the first base only.
 * Untrusted, as the plan's cost is: it prices the recipe library, never a plan's moves.
 */
export function noteOf(n) {
  if (!n || typeof n !== 'object' || !Array.isArray(n.goals) || n.goals.length > 100_000) return null;
  if (!n.goals.every((g) => g && typeof g === 'object' && g.isGoal === true)) return null;
  const c = n.carry;
  if (!c || typeof c !== 'object') return null;
  const list = (v) => v === null || Array.isArray(v);
  if (!list(c.endings) || !list(c.values)) return null;
  const f = c.flux;
  const flux = f && typeof f === 'object' && typeof f.price === 'number' && f.price >= 0 && Number.isFinite(f.price)
    && typeof f.wanted === 'string' && Array.isArray(f.members) && f.members.every((x) => typeof x === 'string') ? { price: f.price, wanted: f.wanted, members: f.members } : undefined;
  const b = n.bases;
  const known = b && typeof b === 'object' && typeof b.again === 'number' && b.again >= 0 && b.again <= MOST_AGAIN;
  // What the omen's plan raises its bases with, and how many of them use it (qualityPlan.ts `Raised`).
  const raised = (known && Array.isArray(b.raised) ? b.raised.slice(0, 50) : []).filter((r) => r && typeof r === 'object' && typeof r.name === 'string'
    && typeof r.quality === 'number' && r.quality > 0 && r.quality <= 100 && typeof r.share === 'number' && r.share >= 0 && r.share <= 1).map(({ name, quality, share }) => ({ name, quality, share }));
  return { goals: n.goals, carry: { endings: c.endings, values: c.values, ...(flux ? { flux } : {}), ...(landsRead(c.lands) ? { lands: c.lands } : {}), ...(overRead(c.over, c.values) ? { over: { clean: c.over.clean, chance: c.over.chance } } : {}) }, ...(known ? { bases: { again: b.again, white: b.white === true, omen: b.omen === true, ...(raised.length > 0 ? { raised } : {}) } } : {}) };
}

/** A note's `over` (carry.ts `CarryNote`), one chance (null: not known) for each of its values, else the step is read as it was solved. */
const overRead = (o, values) => !!o && typeof o === 'object' && typeof o.clean === 'number' && Number.isFinite(o.clean) && o.clean >= 0
  && Array.isArray(values) && Array.isArray(o.chance) && o.chance.length === values.length && o.chance.every((x) => x === null || (typeof x === 'number' && x >= 0 && x <= 1));

/** A note's `lands` (carry.ts `Lands`) in the shape carrying reads, else the junk is all read as junk. */
function landsRead(l) {
  const shares = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && x >= 0 && x <= 1);
  return !!l && typeof l === 'object' && (l.side === 'prefix' || l.side === 'suffix') && Array.isArray(l.floors) && l.floors.every((x) => typeof x === 'number')
    && Array.isArray(l.mods) && l.mods.length <= 30 && l.mods.every((m) => m && typeof m.key === 'string' && shares(m.hit, l.floors.length) && shares(m.low, l.floors.length))
    && (l.okay === undefined || (!!l.okay && Array.isArray(l.okay.keys) && l.okay.keys.length <= 30 && l.okay.keys.every((x) => typeof x === 'string' && /_\d+$/.test(x)) && shares(l.okay.hit, l.floors.length)))
    && (l.takes === undefined || (Array.isArray(l.takes) && l.takes.length === l.floors.length && l.takes.every((x) => shares(x, 2))))
    && Array.isArray(l.groups) && l.groups.every((g) => Array.isArray(g) && g.every((x) => typeof x === 'string'));
}

/** An answer as far as a cost reads it (tools/recipes/fillCore.mjs `cheapestWay`), from its note alone. */
export function answerOfNote(note) {
  return { markov: { applicable: true, feasible: true, expectedCost: note.expectedCost, bound: note.bound, nodes: Array.isArray(note.goals) ? note.goals : [], carry: note.carry, ...(note.bases ? { bases: note.bases } : {}) } };
}
