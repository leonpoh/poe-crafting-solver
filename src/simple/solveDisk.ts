// Crafts this browser solved, kept on its own disk (IndexedDB) so a reload or a new tab answers a repeat at
// once. The in-tab memory (memo.ts) is lost with the tab, and the server keeps only what it can check: until
// 2026-11-24 never a step that starts from the item an earlier step made (`seedable`). On a big craft that step
// is the long one — a 7-mod Quarterstaff's step 2 was solved again, an hour each time, however often the player
// asked it (a player's report, 2026-11-22). The server now checks and keeps those too, when their plan proves
// out inside its limits; this shelf still answers what it could not take.
//
// An answer is only good on the prices, game data and solver it was worked out on, so every key carries a
// version of all three (`SOLVE_VERSION`): a price refresh or a new solver turns every key over, and the old
// answers are cleared the next time the shelf opens. Best effort: a browser that blocks storage, runs out of
// room or cannot store an answer simply solves again.
import modsUrl from '../../data/patches/0.5.0/mods.json?url';
import basesUrl from '../../data/patches/0.5.0/base_items.json?url';
import pricesUrl from '../../data/patches/0.5.0/prices.json?url';

/** What the answers are solved on: the content-hashed data URLs (the price refresh renames prices.json) and
 *  the solver's own sources and the data files they import (`VITE_SOLVER_VERSION`, src/lib/solverVersion.ts, hashed
 *  at build time). */
export const SOLVE_VERSION = [import.meta.env.VITE_SOLVER_VERSION ?? 'dev', modsUrl, basesUrl, pricesUrl].join('|');

/** The few calls the store needs from a key-value shelf: IndexedDB in the browser, a Map in the tests. */
export interface Shelf {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  keys(): Promise<string[]>;
  delete(key: string): Promise<void>;
}

/** One object store in its own database. Null where the browser has no IndexedDB, or blocks it. */
export function idbShelf(name = 'poe2-solves', store = 'answers'): Shelf | null {
  let idb: IDBFactory;
  try { idb = globalThis.indexedDB; if (!idb) return null; } catch { return null; }
  let opened: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> => (opened ??= new Promise((ok, no) => {
    const r = idb.open(name, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error ?? new Error('indexedDB'));
    r.onblocked = () => no(new Error('indexedDB blocked'));
  }));
  const run = <T>(mode: IDBTransactionMode, go: (s: IDBObjectStore) => IDBRequest): Promise<T> => db().then((d) => new Promise<T>((ok, no) => {
    const tx = d.transaction(store, mode);
    const r = go(tx.objectStore(store));
    // A write is only kept once its transaction commits; a read is done when its request is.
    if (mode === 'readwrite') { tx.oncomplete = () => ok(r.result as T); tx.onerror = tx.onabort = () => no(tx.error ?? new Error('indexedDB')); }
    else { r.onsuccess = () => ok(r.result as T); r.onerror = () => no(r.error ?? new Error('indexedDB')); }
  }));
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    put: (k, v) => run<unknown>('readwrite', (s) => s.put(v, k)).then(() => undefined),
    keys: () => run<IDBValidKey[]>('readonly', (s) => s.getAllKeys()).then((ks) => ks.map(String)),
    delete: (k) => run<unknown>('readwrite', (s) => s.delete(k)).then(() => undefined),
  };
}

/**
 * Answers kept on `shelf` under `version`. `spell` writes a craft as text (its key, without what only paces
 * the solve: `effort`, `playOut`); `keep` says which answers are worth keeping. Never throws.
 */
export function solveDisk<Req extends object, Res>(
  shelf: Shelf | null, spell: (craft: unknown) => string, keep: (r: Res) => boolean, version = SOLVE_VERSION,
) {
  const prefix = `${version}#`;
  const key = (req: Req): string => {
    const { effort: _effort, playOut: _playOut, ...craft } = req as Req & { effort?: unknown; playOut?: unknown };
    return prefix + spell(craft);
  };
  // Answers from another version are no answer at all: cleared once, the first time the shelf is used.
  let swept: Promise<void> | null = null;
  const sweep = (): Promise<void> => (swept ??= (async () => {
    if (!shelf) return;
    try { for (const k of await shelf.keys()) if (!k.startsWith(prefix)) await shelf.delete(k); } catch { /* best effort */ }
  })());
  return {
    async get(req: Req): Promise<Res | null> {
      if (!shelf) return null;
      await sweep();
      try { return ((await shelf.get(key(req))) as Res | undefined) ?? null; } catch { return null; }
    },
    async set(req: Req, result: Res): Promise<void> {
      if (!shelf || !keep(result)) return;
      await sweep();
      try { await shelf.put(key(req), result); } catch { /* out of room, or not storable: solved again next time */ }
    },
  };
}
