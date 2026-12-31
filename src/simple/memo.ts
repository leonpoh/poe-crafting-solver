/**
 * Crafts solved in this tab, kept for an hour (the server keeps the answers it checked 12 hours: server/solveServer.mjs).
 * Most players ask for the same items, and a player often asks the same craft twice (back, then again),
 * so a repeat is instant. Keyed by the request without what only paces the solve (`effort`, `playOut`),
 * spelt by `spell`. Only answers `keep` accepts are stored: an unfinished one would stop the server's
 * finished answer from ever replacing it.
 */
export const MEMO_MS = 60 * 60_000;

export function solveMemo<Req extends object, Res>(
  spell: (craft: unknown) => string, keep: (r: Res) => boolean, now: () => number = Date.now, ttl = MEMO_MS,
  /**
   * How much an answer holds (`weigh`), and the most all of them may hold together (`most`): past it the answers
   * used longest ago are let go, the newest always kept. Until 2026-12-19 every answer stayed its hour, so a session
   * of big crafts piled up hundreds of MB per step in the tab. A craft let go here is still on this browser's disk
   * (solveDisk.ts), which `recall` reads next.
   */
  weigh: (r: Res) => number = () => 0, most = Infinity,
) {
  // In the order last used: a Map iterates in insertion order, and a hit is moved to the end.
  const store = new Map<string, { at: number; result: Res; weight: number }>();
  let total = 0;
  const drop = (k: string): void => {
    const e = store.get(k);
    if (!e) return;
    total -= e.weight;
    store.delete(k);
  };
  const key = (req: Req): string => {
    const { effort: _effort, playOut: _playOut, ...craft } = req as Req & { effort?: unknown; playOut?: unknown };
    return spell(craft);
  };
  return {
    get(req: Req): Res | null {
      const k = key(req);
      const hit = store.get(k);
      if (!hit) return null;
      if (now() - hit.at > ttl) { drop(k); return null; }
      store.delete(k);
      store.set(k, hit);
      return hit.result;
    },
    set(req: Req, result: Res): void {
      if (!keep(result)) return;
      const k = key(req);
      drop(k);
      const t = now();
      for (const [old, e] of store) if (t - e.at > ttl) drop(old);
      const weight = weigh(result);
      store.set(k, { at: t, result, weight });
      total += weight;
      for (const old of store.keys()) {
        if (total <= most || old === k) break;
        drop(old);
      }
    },
  };
}
