/** Runs what it is handed, at most `limit()` at a time; the rest wait their turn, first come first served. */
export function atMost(limit: () => number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const line: (() => void)[] = [];
  return async (job) => {
    // Whoever ends hands its place to the first in line, so `running` stays as it is.
    if (running >= limit()) await new Promise<void>((go) => { line.push(go); });
    else running++;
    try { return await job(); } finally {
      const next = line.shift();
      if (next) next(); else running--;
    }
  };
}
