// JSON that survives Infinity, and the solved route table when it is small. Since 2026-11-25 answers travel packed
// (src/lib/pack.ts); this reads requests, plans sent as JSON by older tabs, and the plan library's old entries.
// A solve's costs can be Infinity
// (a target that cannot roll), which plain JSON turns into null. The route table (`routes`) is what lets a
// page follow the plan move by move (Craft along) and carry step 1 into step 2: it is kept when it encodes
// under ROUTES_MAX bytes, its typed arrays written as tagged plain arrays, and dropped otherwise.
export const INF = '__Infinity__';
const ROUTES_MAX = Number(process.env.SOLVE_ROUTES_MAX ?? 8 * 1024 * 1024);
const TYPED = { Float64Array, Int32Array, Uint8Array };

const plain = (key, v) => {
  if (typeof v === 'number' && !Number.isFinite(v)) return Number.isNaN(v) ? null : (v > 0 ? INF : `-${INF}`);
  for (const [name, T] of Object.entries(TYPED)) if (v instanceof T) return { __typed: name, v: Array.from(v, (x) => (Number.isFinite(x) ? x : Number.isNaN(x) ? null : x > 0 ? INF : `-${INF}`)) };
  return v;
};

export function encode(value) {
  return JSON.stringify(value, (key, v) => {
    if (key === 'routes' && v && typeof v === 'object') {
      const text = JSON.stringify(v, plain);
      return text.length <= ROUTES_MAX ? JSON.parse(text) : undefined;
    }
    return plain(key, v);
  });
}

export function decode(text) {
  return JSON.parse(text, (_key, v) => {
    if (v === INF) return Infinity;
    if (v === `-${INF}`) return -Infinity;
    if (v && typeof v === 'object' && typeof v.__typed === 'string' && Array.isArray(v.v) && TYPED[v.__typed]) {
      return TYPED[v.__typed].from(v.v, (x) => (x === null ? NaN : x === INF ? Infinity : x === `-${INF}` ? -Infinity : x));
    }
    return v;
  });
}
