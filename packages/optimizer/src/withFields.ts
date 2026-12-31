/**
 * `base` with `patch` over it and the keys in `drop` taken off, made without reading `base`'s own fields: a spread
 * (`{ ...base }`) or a rest destructure reads every one, and a solve's `nodes` and a packed plan's graph are worked
 * out when read (markovFromItem.ts `withLazyGraph`, src/lib/leanPlan.ts), seconds of it on a big plan.
 */
export function withFields<T extends object>(base: T, patch: Partial<T> = {}, drop: readonly (keyof T)[] = []): T {
  const kept = Object.entries(Object.getOwnPropertyDescriptors(base)).filter(([k]) => !drop.includes(k as keyof T));
  const out = Object.defineProperties({}, Object.fromEntries(kept));
  for (const [k, v] of Object.entries(patch)) Object.defineProperty(out, k, { value: v, enumerable: true, configurable: true, writable: true });
  return out as T;
}
