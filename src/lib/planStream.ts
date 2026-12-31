// A saved plan's JSON (src/simple/sharePlan.ts) read and written piece by piece, never as one string.
//
// Why: a Best items plan is ~310 MB of JSON (31 MB zipped), nearly all of it its steps' route tables as numbers
// written out. Read whole, as text and then as one parse, it took a tab to 2.8 GB, and pricing one took the solve
// server past its memory (2026-12-30). Here each long list is parsed in short runs as its bytes arrive: numbers go
// straight into their typed array, and a drawn plan's states and arrows can stay packed (pack.ts) or be left out.
//
// The JSON is the same as before (server/json.mjs, serverCache.ts `toServerWhole`), so every saved link still opens.
// Pure: the browser and the solve server both import it.
import { packedList, unpackParts } from './pack.ts';

const INF = '__Infinity__';
const TYPED = { Float64Array, Int32Array, Uint8Array } as const;
type TypedName = keyof typeof TYPED;
type Typed = InstanceType<(typeof TYPED)[TypedName]>;

/** The long lists of a plan: a drawn plan's states and arrows, a route table's state keys, and any typed array. */
export type PlanList = 'nodes' | 'edges' | 'keys' | 'typed';
/**
 * What becomes of a list: read as it always was, left packed when long (nodes and edges only: `PackedList`), or
 * checked to be JSON and then left out (an empty list in its place).
 */
export type Keep = 'read' | 'packed' | 'drop';

/** A long list left as its bytes (pack.ts): `unpack` reads it. */
export class PackedList {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly length: number;
  // Written out, not as parameter properties: the solve server runs this file with its types only stripped.
  constructor(bytes: Uint8Array<ArrayBuffer>, length: number) { this.bytes = bytes; this.length = length; }
}

/** Entries, and bytes, parsed at a time. */
const RUN = 20_000;
const RUN_BYTES = 1 << 20;
/** A list longer than this stays packed under 'packed'; a shorter one is read. */
const PACKED_MIN = 10_000;

const QUOTE = 0x22, BACKSLASH = 0x5c, COMMA = 0x2c, OPEN = 0x5b, CLOSE = 0x5d, OPEN_OBJ = 0x7b, CLOSE_OBJ = 0x7d;

const special = (x: unknown): unknown => (x === INF ? Infinity : x === `-${INF}` ? -Infinity : x);
const number = (x: unknown): number => { const y = special(x); return typeof y === 'number' ? y : NaN; };

const isTyped = (name: string): name is TypedName => Object.keys(TYPED).includes(name);
const typedOf = (name: TypedName, got: readonly unknown[]): Typed => {
  const out = new TYPED[name](got.length);
  for (let i = 0; i < got.length; i++) out[i] = number(got[i]);
  return out;
};

/** Bytes put one after another. */
class Bytes {
  private buf = new Uint8Array(1 << 12);
  length = 0;
  add(b: Uint8Array): void {
    if (this.length + b.length > this.buf.length) {
      const more = new Uint8Array(Math.max(this.buf.length * 2, this.length + b.length));
      more.set(this.buf.subarray(0, this.length));
      this.buf = more;
    }
    this.buf.set(b, this.length);
    this.length += b.length;
  }
  view(from = 0): Uint8Array { return this.buf.subarray(from, this.length); }
}

const KEYS: readonly (readonly [string, PlanList])[] = [['"nodes":', 'nodes'], ['"edges":', 'edges'], ['"keys":', 'keys']];
const TYPED_BEFORE = /\{"__typed":"(\w+)","v":$/;

/** Reads a plan's JSON: `push` its bytes as they come, `end` for the plan. Both throw on what is not JSON. */
export function planReader(keep: Partial<Record<PlanList, Keep>> = {}, maxHead = Infinity): { push(b: Uint8Array): void; end(): unknown } {
  const text = new TextDecoder('utf-8', { ignoreBOM: true });
  const ascii = new TextEncoder();
  /** The plan without its long lists, each with a mark in its place that no plan's own text can guess. */
  const head = new Bytes();
  const mark = `__at${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const lists: unknown[] = [];
  let quoted = false;
  let escaped = false;
  let list: { keep: Keep; typed: TypedName | undefined; run: Bytes; entries: number; depth: number; total: number; parts: unknown[] } | null = null;

  /** One run of entries, parsed. */
  const flush = (last: boolean): void => {
    const l = list!;
    const src = text.decode(l.run.view());
    const none = last && l.total === 0 && l.entries === 0 && src.trim() === '';
    if (!none) {
      const got = JSON.parse(`[${src}]`, l.typed ? undefined : revive) as unknown[];
      // A comma with nothing beside it: `[1,]` cut at the comma would read as two good runs.
      if (got.length !== l.entries + 1) throw new SyntaxError('not a plan');
      l.total += got.length;
      if (l.keep === 'drop') { /* only checked */ }
      else if (l.typed) l.parts.push(typedOf(l.typed, got));
      else if (l.keep === 'packed') l.parts.push(ascii.encode(`[${src}]`));
      else l.parts.push(got);
    }
    l.run = new Bytes();
    l.entries = 0;
  };

  const joined = (): unknown => {
    const l = list!;
    if (l.typed) {
      const out: Typed = new TYPED[l.typed](l.keep === 'drop' ? 0 : l.total);
      let at = 0;
      for (const p of l.parts as Typed[]) { out.set(p, at); at += p.length; }
      return out;
    }
    if (l.keep === 'packed' && l.total > PACKED_MIN) return new PackedList(packedList(l.parts as Uint8Array[]), l.total);
    const out: unknown[] = [];
    for (const p of l.parts) for (const v of (l.keep === 'packed' ? JSON.parse(text.decode(p as Uint8Array), revive) : p) as unknown[]) out.push(v);
    return out;
  };

  /** The list that a `[` here opens, by the words just before it, or null. */
  const opened = (): typeof list => {
    const before = text.decode(head.view(Math.max(0, head.length - 48)));
    const typed = TYPED_BEFORE.exec(before)?.[1];
    const named = typed ? (isTyped(typed) ? 'typed' : undefined) : KEYS.find(([k]) => before.endsWith(k))?.[1];
    if (!named) return null;
    return { keep: keep[named] ?? 'read', typed: typed as TypedName | undefined, run: new Bytes(), entries: 0, depth: 0, total: 0, parts: [] };
  };

  const push = (b: Uint8Array): void => {
    /** Where what is not yet copied starts. */
    let from = 0;
    const copy = (to: number): void => {
      const into = list ? list.run : head;
      into.add(b.subarray(from, to));
      if (into.length > maxHead) throw new Error('too big');
      from = to;
    };
    for (let i = 0; i < b.length; i++) {
      const c = b[i]!;
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === BACKSLASH) escaped = true;
        else if (c === QUOTE) quoted = false;
        continue;
      }
      if (c === QUOTE) { quoted = true; continue; }
      if (!list) {
        if (c !== OPEN) continue;
        copy(i);
        const l = opened();
        if (!l) continue;
        list = l;
        from = i + 1;
        continue;
      }
      if (c === COMMA) {
        if (list.depth > 0) continue;
        if (list.entries + 1 < RUN && list.run.length + (i - from) < RUN_BYTES) { list.entries++; continue; }
        copy(i);
        flush(false);
        from = i + 1;
      } else if (c === OPEN || c === OPEN_OBJ) list.depth++;
      else if (c === CLOSE_OBJ || c === CLOSE) {
        if (list.depth > 0) { list.depth--; continue; }
        if (c !== CLOSE) throw new SyntaxError('not a plan');
        copy(i);
        flush(true);
        lists.push(joined());
        list = null;
        head.add(ascii.encode(`{"${mark}":${lists.length - 1}}`));
        from = i + 1;
      }
    }
    copy(b.length);
  };

  function revive(_k: string, x: unknown): unknown {
    if (typeof x === 'string') return special(x);
    if (x === null || typeof x !== 'object') return x;
    const o = x as Record<string, unknown>;
    const at = o[mark];
    if (typeof at === 'number') return lists[at];
    if ('__typed' in o && 'v' in o) {
      if (ArrayBuffer.isView(o.v)) return o.v;
      // Written some other way than the page writes it (spaces between): read here, after all.
      if (Array.isArray(o.v) && typeof o.__typed === 'string' && isTyped(o.__typed)) return typedOf(o.__typed, o.v);
    }
    return x;
  }

  return {
    push,
    end: () => {
      if (list || quoted) throw new SyntaxError('not a plan');
      return JSON.parse(text.decode(head.view()), revive) as unknown;
    },
  };
}

/** A value as `toServerWhole` writes it: Infinity as its tag, NaN as null. */
const plain = (x: unknown): unknown => (typeof x === 'number' && !Number.isFinite(x) ? (Number.isNaN(x) ? null : x > 0 ? INF : `-${INF}`) : x);
const inner = (list: readonly unknown[]): string => JSON.stringify(list, (_k, x: unknown) => plain(x)).slice(1, -1);

/**
 * A plan's JSON, a piece at a time: what `planReader` (and every reader before it) reads. A `PackedList` in it is
 * written as its entries, a chunk in memory at once.
 */
export function* planPieces(plan: unknown): Generator<string> {
  const mark = `__at${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const long: (Typed | PackedList | readonly unknown[])[] = [];
  const head = JSON.stringify(plan, (_k, x: unknown) => {
    const held = x instanceof Float64Array || x instanceof Int32Array || x instanceof Uint8Array || x instanceof PackedList || (Array.isArray(x) && x.length > RUN);
    if (!held) return plain(x);
    long.push(x as Typed | PackedList | readonly unknown[]);
    return `${mark}${long.length - 1}`;
  });
  const holes = new RegExp(`"${mark}(\\d+)"`, 'g');
  let from = 0;
  for (let m = holes.exec(head); m; m = holes.exec(head)) {
    yield head.slice(from, m.index);
    from = m.index + m[0].length;
    const x = long[Number(m[1])]!;
    const typed = x instanceof PackedList || Array.isArray(x) ? null : x as Typed;
    yield typed ? `{"__typed":"${typed.constructor.name}","v":[` : '[';
    let first = true;
    for (const part of x instanceof PackedList ? unpackParts(x.bytes) : runsOf(x)) {
      if (part.length === 0) continue;
      yield `${first ? '' : ','}${inner(part)}`;
      first = false;
    }
    yield typed ? ']}' : ']';
  }
  yield head.slice(from);
}

function* runsOf(x: Typed | readonly unknown[]): Generator<readonly unknown[]> {
  for (let i = 0; i < x.length; i += RUN) yield Array.isArray(x) ? x.slice(i, i + RUN) : Array.from(x.slice(i, i + RUN) as Typed);
}
