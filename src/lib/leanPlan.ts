// A big plan's drawn graph (its `nodes` and `edges`) kept packed, as bytes, and read back only when looked at.
//
// Why: every solver thread and the page share one pool of JavaScript memory per tab (about 4 GB in Chrome), and a
// big step's graph is millions of small objects in it. A held amulet's step 2 with the Fracturing Orb (2026-12-19)
// drew ~100,000 states and ~1,000,000 arrows: ~200 MB of objects per answer. The page kept ~7 such answers (both
// orders, their previews, the start-over round), held 1.4 GB, and with the start-over solve beside it ran the tab out
// of memory. Packed (`pack.ts`), a graph is bytes outside that pool, and only the few last read are kept unpacked.
//
// The packing is the one the solve server already reads plans through: the same numbers and texts come back.
import type { EngineMarkovResult } from './engineTypes.ts';
import { tiersOf } from './engineMap.ts';
import { pack, unpack } from './pack.ts';
import { PackedList } from './planStream.ts';
import { withFields } from '../../packages/optimizer/src/withFields.ts';

export { withFields };

/** Below `min` nodes and edges together a graph stays as it is: small, and read at once anyway. Tests lower it. */
export const leanAt = { min: 20_000 };
/** How many unpacked graphs the page keeps at once: the plan on screen, its other order, and a step either side. */
export const LEAN_KEPT = 4;
/**
 * And how many nodes and edges, all told, past the last one read: a held amulet's step 2 is ~1,150,000 (~200 MB of
 * the tab's JavaScript memory), and four of them kept took ~800 MB of the 4 GB the tab's threads share — the crash
 * of 2026-12-20, 95 min into that craft. Tests lower it.
 */
export const leanKeep = { items: 1_500_000 };

/** `fluxIdle` says how these states are named (engineMap.ts), so it goes where they go. */
type Graph = Pick<EngineMarkovResult, 'nodes' | 'edges' | 'fluxIdle'>;
/** What crosses from the solver thread: the graph's bytes in place of the graph, its states apart from its arrows. */
export type LeanMarkov = Omit<EngineMarkovResult, 'nodes' | 'edges'> & { readonly packedGraph: Uint8Array<ArrayBuffer>; readonly packedEdges: Uint8Array<ArrayBuffer> };

export const isLean = (m: unknown): m is LeanMarkov =>
  typeof m === 'object' && m !== null && ArrayBuffer.isView((m as { packedGraph?: unknown }).packedGraph);

/** `m` with its graph packed, when it is big; else `m` itself. Its bytes are for the message's transfer list. */
export function leanOf(m: EngineMarkovResult): EngineMarkovResult | LeanMarkov {
  if (m.nodes.length + m.edges.length < leanAt.min) return m;
  const { nodes, edges, ...rest } = m;
  // `pack` writes into a fresh `new Uint8Array(size)`: never a shared buffer, so it can be transferred.
  return { ...rest, tiers: tiersOf(nodes), packedGraph: pack(nodes) as Uint8Array<ArrayBuffer>, packedEdges: pack(edges) as Uint8Array<ArrayBuffer> };
}

/**
 * The last lists read, newest last: what a read finds unpacked. A graph is two, its states and its arrows, each read
 * alone: what only counts states (the bases a plan uses, its finished items) never waits for the arrows, about nine
 * in ten of the bytes (over a second of frozen page on a white Greatsword's step 2, 2026-12-27).
 */
const kept: { bytes: Uint8Array; list: readonly unknown[] }[] = [];
/** How many times a list was unpacked (tests, and a check that the page is not thrashing). */
export const leanReads = { unpacked: 0 };

function listOf(bytes: Uint8Array): readonly unknown[] {
  const at = kept.findIndex((k) => k.bytes === bytes);
  if (at >= 0) {
    const hit = kept.splice(at, 1)[0]!;
    kept.push(hit);
    return hit.list;
  }
  const list = unpack(bytes) as readonly unknown[];
  leanReads.unpacked++;
  kept.push({ bytes, list });
  let items = kept.reduce((a, k) => a + k.list.length, 0);
  while (kept.length > 2 * LEAN_KEPT || (kept.length > 2 && items > leanKeep.items)) items -= kept.shift()!.list.length;
  return list;
}

/**
 * `m` as a result again: its `nodes` and `edges` read from its bytes when first asked for, then kept among the last
 * few read. Plain properties (enumerable), so a spread or JSON of it reads them, as it read them before.
 */
export function openLean(m: EngineMarkovResult | LeanMarkov): EngineMarkovResult {
  if (!isLean(m)) return m;
  const { packedGraph, packedEdges, ...rest } = m;
  return readsFrom(rest, packedGraph, packedEdges) as unknown as EngineMarkovResult;
}

/** The bytes a packed plan reads its graph from (`stillPacked`). */
const bytesOf = new WeakMap<object, { readonly nodes: Uint8Array; readonly edges: Uint8Array }>();

/**
 * `m` read from a saved plan with its graph left packed (planStream.ts `PackedList`, a long list each): its `nodes` and
 * `edges` read back when looked at, as a solve's are. Neither packed: `m` as it is.
 */
export function openSaved(m: EngineMarkovResult): EngineMarkovResult {
  const { nodes, edges } = m as unknown as { nodes: unknown; edges: unknown };
  if (!(nodes instanceof PackedList) && !(edges instanceof PackedList)) return m;
  const bytes = (x: unknown): Uint8Array => (x instanceof PackedList ? x.bytes : pack(x));
  return readsFrom(withFields(m, {}, ['nodes', 'edges']), bytes(nodes), bytes(edges)) as EngineMarkovResult;
}

/** `m` with a packed graph handed over as it is, for writing it out (`planPieces`): unpacked a run at a time there. */
export function savedAs(m: EngineMarkovResult): EngineMarkovResult {
  const bytes = bytesOf.get(m);
  if (!bytes) return m;
  const list = (b: Uint8Array): unknown => new PackedList(b as Uint8Array<ArrayBuffer>, 0);
  return withFields(m, { nodes: list(bytes.nodes), edges: list(bytes.edges) } as unknown as Partial<EngineMarkovResult>, ['nodes', 'edges']);
}

/** `out` given a `nodes` and an `edges`, each read from its bytes when asked for. */
function readsFrom(out: object, nodes: Uint8Array, edges: Uint8Array): object {
  Object.defineProperty(out, 'nodes', { get: () => listOf(nodes), enumerable: true, configurable: true });
  Object.defineProperty(out, 'edges', { get: () => listOf(edges), enumerable: true, configurable: true });
  bytesOf.set(out, { nodes, edges });
  return out;
}

/**
 * A solve's answer as it crossed, packed, for the browser's disk: storing it as it is opened read the whole graph and
 * copied it object by object, over a second of frozen page on a big step (2026-12-27). `openResult` opens it again.
 * An answer that is not packed is given back as it is.
 */
export function stillPacked<R extends { readonly markov: EngineMarkovResult }>(r: R): R {
  const bytes = bytesOf.get(r.markov);
  if (!bytes) return r;
  const lean = { packedGraph: bytes.nodes, packedEdges: bytes.edges } as unknown as Partial<EngineMarkovResult>;
  return { ...r, markov: withFields(r.markov, lean, ['nodes', 'edges']) };
}

/**
 * `withFields`, with the graph `graph` in place of `base`'s: kept packed when big (a route the page drew from
 * another item, ~1,000,000 arrows on a held amulet's step 2), and read back when looked at.
 */
export function withGraph<T extends EngineMarkovResult>(base: T, graph: Graph, patch: Partial<T> = {}, drop: readonly (keyof T)[] = []): T {
  const out = withFields(base, { ...patch, ...(graph.fluxIdle ? { fluxIdle: true as const } : {}) }, graph.fluxIdle ? drop : [...drop, 'fluxIdle']);
  if (graph.nodes.length + graph.edges.length < leanAt.min) {
    for (const k of ['nodes', 'edges'] as const) Object.defineProperty(out, k, { value: graph[k], enumerable: true, configurable: true, writable: true });
    return out;
  }
  return readsFrom(out, pack(graph.nodes), pack(graph.edges)) as T;
}

/** `graph` alone, kept packed when big and read back when looked at (as `withGraph`). */
export function leanGraph(graph: Graph): Graph {
  const idle = graph.fluxIdle ? { fluxIdle: true as const } : {};
  if (graph.nodes.length + graph.edges.length < leanAt.min) return { nodes: graph.nodes, edges: graph.edges, ...idle };
  return readsFrom({ ...idle }, pack(graph.nodes), pack(graph.edges)) as Graph;
}

/** A solve's answer with its graph packed (`leanOf`), and the bytes to transfer with it. */
export function leanResult<R extends { readonly markov: EngineMarkovResult }>(r: R): { readonly result: R; readonly transfer: ArrayBuffer[] } {
  const m = leanOf(r.markov);
  if (!isLean(m)) return { result: r, transfer: [] };
  return { result: { ...r, markov: m }, transfer: [m.packedGraph.buffer, m.packedEdges.buffer] };
}

/** A solve's answer as it came from the solver thread, opened (`openLean`). */
export function openResult<R extends { readonly markov: EngineMarkovResult }>(r: R): R {
  return isLean(r.markov) ? { ...r, markov: openLean(r.markov) } : r;
}
