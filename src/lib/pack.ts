// A solve's answer (or a plan sent to be checked) as one packed block of bytes, for the solve server and back.
//
// Why not JSON: the white Quarterstaff's step 2 (507,613 states, 2026-11-24) is 415 MB of JSON before its
// route table, and the table adds ~100 MB more as JSON numbers. A JavaScript string tops out near 512 MB, so
// the whole answer could not even be written as one string, let alone sent. Packed, nothing is one big string:
//   - every typed array (the route table's values, moves, odds) goes as its own raw bytes: exact, Infinity and
//     NaN included, and a quarter of its size as JSON text;
//   - every long list (the drawn plan's nodes and edges, the table's state keys) goes in chunks of `CHUNK`
//     entries, each its own small piece of JSON;
//   - the rest is one small piece of JSON, the head, which says where each of those went.
// The whole block is then gzipped where it is stored and sent (it repeats a lot: the Quarterstaff's packs to
// about 25 MB), and a browser unzips it itself (Content-Encoding: gzip).
//
// Layout: "PSR1", a u32 count of pieces, a u32 byte length per piece, then each piece from an 8-byte
// boundary. Piece 0 is the head. Little-endian, as every browser and server this runs on is.

const MAGIC = 0x31525350; // "PSR1", read as a little-endian u32
/** Entries per chunk of a long list: small enough that no piece of JSON comes near a string's limit. */
const CHUNK = 20_000;
const INF = '__Infinity__';
const TYPED = { Float64Array, Int32Array, Uint8Array, Uint32Array, Float32Array, Int8Array, Int16Array, Uint16Array } as const;
type TypedName = keyof typeof TYPED;
type Typed = InstanceType<(typeof TYPED)[TypedName]>;

const typedName = (v: unknown): TypedName | undefined => {
  if (!ArrayBuffer.isView(v) || v instanceof DataView) return undefined;
  for (const name of Object.keys(TYPED) as TypedName[]) if (v instanceof TYPED[name]) return name;
  return undefined;
};

/** `value` packed: typed arrays as bytes, long lists in chunks, Infinity and NaN kept. */
export function pack(value: unknown): Uint8Array {
  const pieces: Uint8Array[] = [new Uint8Array(0)];
  const text = new TextEncoder();
  const json = (v: unknown): string => JSON.stringify(v, function replacer(this: unknown, _k: string, x: unknown): unknown {
    if (typeof x === 'number' && !Number.isFinite(x)) return Number.isNaN(x) ? { __nan: 1 } : x > 0 ? INF : `-${INF}`;
    const t = typedName(x);
    if (t) {
      const a = x as Typed;
      pieces.push(new Uint8Array(a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength)));
      return { __bin: pieces.length - 1, t };
    }
    if (Array.isArray(x) && x.length > CHUNK) {
      const at: number[] = [];
      for (let i = 0; i < x.length; i += CHUNK) {
        const slot = pieces.length;
        pieces.push(new Uint8Array(0)); // its place, so the pieces its own entries make come after it
        pieces[slot] = text.encode(json(x.slice(i, i + CHUNK)));
        at.push(slot);
      }
      return { __chunks: at };
    }
    return x;
  });
  pieces[0] = text.encode(json(value));
  return blockOf(pieces);
}

/** The block of `pieces`, piece 0 the head. */
function blockOf(pieces: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const pad = (n: number): number => (n + 7) & ~7;
  let size = pad(8 + 4 * pieces.length);
  for (const p of pieces) size += pad(p.byteLength);
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, pieces.length, true);
  let at = pad(8 + 4 * pieces.length);
  pieces.forEach((p, i) => {
    dv.setUint32(8 + 4 * i, p.byteLength, true);
    out.set(p, at);
    at += pad(p.byteLength);
  });
  return out;
}

/** A long list packed from its runs, each the JSON of an array of entries (planStream.ts): what `pack` makes of the list. */
export function packedList(runs: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  return blockOf([new TextEncoder().encode(JSON.stringify({ __chunks: runs.map((_, i) => i + 1) })), ...runs]);
}

/** Is this a packed block? */
export const isPacked = (b: Uint8Array): boolean => b.byteLength >= 8 && new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true) === MAGIC;

/**
 * The head alone, its pieces left unread: `{ __bin }` and `{ __chunks }` where they went. What the server reads
 * of a plan sent to it (the craft it is for) without unpacking the plan itself. Throws on anything else.
 */
export function packHead(b: Uint8Array): unknown {
  if (!isPacked(b)) throw new Error('not a packed block');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = dv.getUint32(4, true);
  if (n < 1 || 8 + 4 * n > b.byteLength) throw new Error('bad packed block');
  const at = (8 + 4 * n + 7) & ~7;
  const len = dv.getUint32(8, true);
  if (at + len > b.byteLength) throw new Error('bad packed block');
  return JSON.parse(new TextDecoder().decode(b.subarray(at, at + len)), (_k, x: unknown) => (x === INF ? Infinity : x === `-${INF}` ? -Infinity : x));
}

/** A packed block read back. Throws on anything that is not one (a caller reading untrusted bytes catches). */
export function unpack(b: Uint8Array): unknown { return readerOf(b)(0); }

/** A packed list read back a chunk at a time, so a long one is never all unpacked at once. */
export function* unpackParts(b: Uint8Array): Generator<readonly unknown[]> {
  const head = packHead(b) as { __chunks?: unknown } | null;
  const read = readerOf(b);
  const chunks = head !== null && typeof head === 'object' && Array.isArray(head.__chunks) ? head.__chunks : [0];
  for (const c of chunks) {
    const part = typeof c === 'number' ? read(c) : null;
    if (!Array.isArray(part)) throw new Error('bad packed block');
    yield part;
  }
}

/** Reads one piece of a block by its number, what it points at included. */
function readerOf(b: Uint8Array): (piece: number) => unknown {
  if (!isPacked(b)) throw new Error('not a packed block');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = dv.getUint32(4, true);
  if (n < 1 || 8 + 4 * n > b.byteLength) throw new Error('bad packed block');
  const pad = (x: number): number => (x + 7) & ~7;
  const spans: [number, number][] = [];
  let at = pad(8 + 4 * n);
  for (let i = 0; i < n; i++) {
    const len = dv.getUint32(8 + 4 * i, true);
    if (at + len > b.byteLength) throw new Error('bad packed block');
    spans.push([at, len]);
    at += pad(len);
  }
  const text = new TextDecoder();
  const read = (i: number): unknown => {
    const span = spans[i];
    if (!span) throw new Error('bad packed block');
    return JSON.parse(text.decode(b.subarray(span[0], span[0] + span[1])), reviver);
  };
  function reviver(_k: string, x: unknown): unknown {
    if (x === INF) return Infinity;
    if (x === `-${INF}`) return -Infinity;
    if (x === null || typeof x !== 'object' || Array.isArray(x)) return x;
    const o = x as Record<string, unknown>;
    if (o.__nan === 1) return NaN;
    if (typeof o.__bin === 'number' && typeof o.t === 'string' && o.t in TYPED) {
      const span = spans[o.__bin];
      if (!span || o.__bin === 0) throw new Error('bad packed block');
      const T = TYPED[o.t as TypedName];
      if (span[1] % T.BYTES_PER_ELEMENT !== 0) throw new Error('bad packed block');
      // A copy, on its own buffer: aligned for any element size, and the block can be let go.
      return new T(b.slice(span[0], span[0] + span[1]).buffer);
    }
    if (Array.isArray(o.__chunks)) {
      const out: unknown[] = [];
      for (const c of o.__chunks) {
        if (typeof c !== 'number' || c === 0) throw new Error('bad packed block');
        const part = read(c);
        if (!Array.isArray(part)) throw new Error('bad packed block');
        for (const v of part) out.push(v);
      }
      return out;
    }
    return x;
  }
  return read;
}
