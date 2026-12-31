// Checks on the plan's steps as the home page reads them (walkthrough → ladder).
import type { EngineMarkovResult, EnginePolicyNode, EnginePolicyEdge } from '../../src/lib/engineTypes.ts';
import { walkthrough } from '../../src/simple/words.ts';
import { describeItem, outcomeWords } from '../../src/lib/stateWords.ts';

const count = (n: EnginePolicyNode) => n.present.length + n.blocked.length + (n.obstacles?.length ?? 0) + n.junkPrefixes + n.junkSuffixes;
export function stepFindings(m: EngineMarkovResult, name: string): string[] {
  const f: string[] = [];
  if (!m.nodes?.length) return [`${name}: no nodes`];
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  const restartish = (n: EnginePolicyNode) => /start over/i.test(n.action ?? '') || (n as any).isRestart;
  let bell = 0, sem = 0, sum = 0;
  for (const n of m.nodes) {
    if (n.isGoal || !n.action) continue;
    const es = out.get(n.key) ?? [];
    if (!es.length) { if (!/start over/i.test(n.action)) f.push(`${name}: node ${n.key} (${n.action}) has no outcomes`); continue; }
    const tot = es.reduce((a, e) => a + e.prob, 0);
    if (Math.abs(tot - 1) > 1e-6 && sum++ < 3) f.push(`${name}: outcomes of "${n.action}" at ${describeItem(n, 'white')} sum to ${tot.toFixed(6)}`);
    // Bellman, where every outcome is drawn and none restarts.
    if (es.every((e) => byKey.has(e.to)) && n.actionCost !== undefined && !es.some((e) => restartish(byKey.get(e.to)!) || e.action === undefined)) {
      const rhs = n.actionCost + es.reduce((a, e) => a + e.prob * byKey.get(e.to)!.expectedCost, 0);
      const self = es.filter((e) => e.to === n.key).reduce((a, e) => a + e.prob, 0);
      const lhs = n.expectedCost;
      if (Math.abs(lhs - rhs) > 1e-3 * Math.max(1, lhs) && self < 1 && bell++ < 3) f.push(`${name}: BELLMAN "${n.action}" at ${describeItem(n, 'white')}: V=${lhs.toFixed(2)} but cost+ΣpV=${rhs.toFixed(2)}`);
    }
    // Move semantics.
    const a = n.action;
    for (const e of es) {
      const to = byKey.get(e.to); if (!to || to.isGoal || restartish(to)) continue;
      const d = count(to) - count(n);
      let ok = true;
      if (/^Exalted|Exalted Orb/i.test(a) && !/Greater Exaltation/i.test(a)) ok = d === 1;
      else if (/Greater Exaltation/i.test(a)) ok = d === 2 || d === 1;
      else if (/Annul/i.test(a)) ok = d === -1;
      else if (/^Chaos|Chaos Orb/i.test(a)) ok = d === 0;
      else if (/Transmut/i.test(a)) ok = d === 1 && to.rarity === 'magic';
      else if (/Augment/i.test(a)) ok = d === 1 && to.rarity === 'magic';
      else if (/Regal/i.test(a)) ok = d === 1 && to.rarity === 'rare';
      else if (/Alchemy/i.test(a)) ok = to.rarity === 'rare' && count(to) >= 1 && count(to) <= 4;
      else if (/Fractur/i.test(a)) ok = d === 0;
      else if (/Perfect Essence/i.test(a)) ok = d === 0;
      if (!ok && sem++ < 4) f.push(`${name}: MOVE "${a}" from ${describeItem(n, 'white')} [${count(n)} mods, ${n.rarity}] → ${describeItem(to, 'white')} [${count(to)}, ${to.rarity}]`);
      if (n.present.some((p) => (n as any).fracturedTarget?.text === p.text) && !to.present.some((p) => p.text === (n as any).fracturedTarget?.text)) f.push(`${name}: fractured target lost by ${a}`);
    }
  }
  // As the page reads it: every result that adds a wanted mod (or finishes) must be on the card.
  const describe = (n: EnginePolicyNode) => describeItem(n, 'A plain white base').replace(/#/g, 'X');
  const walk = walkthrough(m, describe, 5000);
  let hid = 0, unl = 0;
  for (const st of walk) {
    const es = out.get(st.node.key) ?? [];
    const listed = st.chance + st.otherwise.reduce((a, o) => a + o.chance, 0);
    if (1 - listed > 0.02 && unl++ < 3) f.push(`${name}: step "${st.use}" at ${st.have}: ${(100 * (1 - listed)).toFixed(1)}% of outcomes not listed`);
    for (const e of es) {
      const to = byKey.get(e.to);
      if (!to || e.prob <= 0) continue;
      const hit = to.isGoal || to.present.length > st.node.present.length;
      if (!hit) continue;
      const words = outcomeWords(st.node, to, e).replace(/#/g, 'X');
      const shown = st.hope === words || st.otherwise.some((o) => o.what === words);
      if (!shown && hid++ < 4) f.push(`${name}: HIDDEN HIT ${(100 * e.prob).toFixed(2)}% "${words}" on step "${st.use}" at ${st.have}`);
      const o = st.otherwise.find((x) => x.what === words);
      if (o && /start over/.test(o.then) && !to.isGoal) f.push(`${name}: a hit "${words}" says "${o.then}"`);
    }
    if (st.chance <= 0 && !st.finishes) f.push(`${name}: step "${st.use}" hopes for a 0% result`);
  }
  return f;
}
