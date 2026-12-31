// THE RULES EVERY STEP CARD KEEPS, checked against the plan itself with no page drawn: a plan's thousands of cards in well under
// a second. Each came from a card a player or a scan found wrong. Give it a solved plan; it returns what is wrong, in words.
import { sideCap } from '../../packages/engine/src/item.ts';
import type { ItemBase } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { afterWords, type After, type Did } from '../simple/cardFacts.ts';
import type { WalkStep } from '../simple/words.ts';

/** How many mods sit on each side of an item, as its picture draws them. */
function sides(n: EnginePolicyNode): { prefix: number; suffix: number } {
  const all = [...n.present, ...n.blocked, ...(n.obstacles ?? [])];
  const of = (side: 'prefix' | 'suffix', junk: number) => all.filter((m) => m.type === side).length + junk
    + (n.allowedMod === side ? 1 : 0) + (n.craftedJunk === side ? 1 : 0);
  return { prefix: of('prefix', n.junkPrefixes), suffix: of('suffix', n.junkSuffixes) };
}

/** How many mods a move can add and take off, by its name; undefined where the move remakes the item or its count is not fixed. */
function reach(label: string): { adds: number; takes: number } | undefined {
  if (/Hinekora/.test(label)) return undefined;
  if (/^Exalt/.test(label)) return { adds: /Greater Exaltation/.test(label) ? 2 : 1, takes: 0 };
  if (/^Annul/.test(label)) return { adds: 0, takes: 1 };
  if (/^Chaos/.test(label)) return { adds: 1, takes: 1 };
  if (/^(Augment|Regal|Transmut)/.test(label)) return { adds: 1, takes: 0 };
  return undefined;
}
const count = (did: Did, on: 'lands' | 'removed'): number => did.changes.reduce((t, c) => {
  const each = c.either ? 1 : c.mods?.length ?? c.n ?? 1;
  // A swap is one off and one on.
  return t + (c.on === on || c.on === 'swapped' ? each : 0);
}, 0);

/** Everything wrong with these cards; empty when every rule holds. `base`: what the item is made on, for how much it holds. */
export function cardProblems(m: EngineMarkovResult, steps: readonly WalkStep[], base: ItemBase): string[] {
  const out: string[] = [];
  const cardOf = new Map(steps.map((s) => [s.n, s]));
  const odds = new Map<string, number>();
  for (const e of m.edges) odds.set(e.from, (odds.get(e.from) ?? 0) + e.prob);
  for (const s of steps) {
    const bad = (what: string): void => { out.push(`card ${s.n} (${s.label}): ${what}`); };
    // A Fracturing Orb takes a Rare with at least four mods and none fractured: never a Magic item.
    if (/^Fracturing Orb/.test(s.label)) {
      const has = sides(s.node), mods = has.prefix + has.suffix;
      if (s.node.rarity !== 'rare' || mods < 4 || s.node.fracturedTarget || s.node.fracturedJunk) bad(`used on a ${s.node.rarity} item with ${mods} mods`);
    }
    // The results on the card are all of the move's results.
    const said = s.chance + s.otherwise.reduce((t, o) => t + o.chance, 0);
    if (Math.abs(said - (odds.get(s.node.key) ?? 0)) > 1e-9) bad(`its chances add up to ${said}, the plan's to ${odds.get(s.node.key)}`);
    if (Math.abs(said - 1) > 1e-6) bad(`its chances add up to ${said}`);
    const results: { did: Did; after: After; node: EnginePolicyNode | undefined; says: string }[] = [
      { did: s.did, after: s.after, node: s.nextNode, says: s.next },
      ...s.otherwise.map((o) => ({ did: o.did, after: o.after, node: o.node, says: o.then }))];
    for (const { did, after, node, says } of results) {
      if (!node) { bad('a result with no item'); continue; }
      const at = `the result that says "${says}"`;
      if (says !== afterWords(after)) bad(`${at} was not made from its facts`);
      // The link and the picture are one item.
      const { end, move } = after;
      if (move === undefined) {
        if (end.k === 'done' && !node.isGoal) bad(`${at} shows an item that isn't finished`);
        if (end.k === 'again' && node.key !== s.node.key) bad(`${at} shows a different item from this card's`);
        if (end.k === 'restart' && node.isRestart !== true && node.action !== START_OVER) bad(`${at} shows an item the plan keeps`);
        if (end.k === 'step' && cardOf.get(end.n)?.node.key !== node.key) bad(`${at} shows another item than step ${end.n} does`);
      } else if (node.isGoal) bad(`${at} shows a finished item and names a next move`);
      if ((did.done === true) !== (node.isGoal && node.key !== s.node.key)) bad(`${at} says the wrong thing about being finished`);
      if (node.isRestart) continue;
      // What the item can hold.
      const n = sides(node);
      const allowed = node.allowedMod ? 1 : 0;
      if (n.prefix > sideCap(base, node.rarity, 'prefix') + allowed || n.suffix > sideCap(base, node.rarity, 'suffix') + allowed) bad(`${at} shows ${n.prefix} prefixes and ${n.suffix} suffixes on a ${node.rarity} item`);
      // One orb does one orb's work. On a plan that ends with a Flux the walk's one finished item stands for others, with another
      // resistance on, and the page looks the real one up (realFinish.ts): nothing here can say what the orb did to it.
      const can = reach(s.label);
      if (can && !(node.isGoal && m.flux) && (count(did, 'lands') > can.adds || count(did, 'removed') > can.takes)) bad(`${at} changes more than one ${s.label} can`);
      if (can && !node.isGoal && node.key !== s.node.key) {
        const was = sides(s.node), d = n.prefix + n.suffix - was.prefix - was.suffix;
        if (d !== can.adds - can.takes) bad(`${at} leaves ${d} more mods than before`);
      }
      // A fractured mod never comes off.
      if (s.node.fracturedTarget && !node.isGoal && node.fracturedTarget !== s.node.fracturedTarget) bad(`${at} lost the fractured ${s.node.fracturedTarget}`);
      if (s.node.fracturedJunk && !node.isGoal && node.fracturedJunk !== s.node.fracturedJunk) bad(`${at} lost the fractured ${s.node.fracturedJunk}`);
    }
  }
  return out;
}
