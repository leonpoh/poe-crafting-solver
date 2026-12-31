// The same step asked by two plans (the rune socketed last's step 3, whichever side came first) is solved once: the
// second waits for the first's answer. The list of jobs grows while the page solves (the second round adds each
// order's step 2 that can start over, restartStep.ts), so a job's key is read when it is asked, never once up front:
// keys taken once left every later job keyless, every keyless job matched every other, and each order's step 2 that
// can start over took the other order's answer (2026-12-05: a suffixes-first plan's step 2 aimed for the suffix
// its step 1 had already landed). A job put in another's place is read again (`heldPartTwo`, newBasePlans.ts).

/** `twinsOf(k)`: the other jobs asking the same step as job `k`, keyed by `key`, the list read as it is now. */
export function twinFinder<J>(jobs: readonly J[], key: (job: J) => string): (k: number) => number[] {
  const keys: { readonly of: J; readonly key: string }[] = [];
  const keyOf = (k: number): string => {
    const job = jobs[k]!;
    const was = keys[k];
    if (was?.of === job) return was.key;
    return (keys[k] = { of: job, key: key(job) }).key;
  };
  return (k) => jobs.flatMap((_, k2) => (k2 !== k && keyOf(k2) === keyOf(k) ? [k2] : []));
}
