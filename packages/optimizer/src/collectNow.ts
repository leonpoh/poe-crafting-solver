// Memory let go is not memory handed back: a browser collects a thread's garbage when that thread asks for more, so an idle
// worker never does. Three lanes that had dropped all they held still kept ~350 MB each, minutes later, beside the
// biggest solve of a split (headless Chromium, 2026-12-27).

/** 16 GB: more than Chromium's allocator can ever give, less than its limit on an array's length, past which it
 *  refuses without collecting first. */
const NEVER_FITS = 2 ** 34;

/**
 * Collects this thread's garbage now, where the engine can be made to. A page has no call for it, but V8 collects
 * everything it can before it lets an allocation fail, so one that cannot succeed is asked for (~50 ms on 600 MB of
 * garbage). An engine that refuses it at once, or grants it untouched (Linux under node), is left as it was: this
 * changes how much memory is held, never an answer.
 */
export function collectNow(): void {
  const { gc, process: node } = globalThis as { gc?: () => void; process?: unknown };
  // Node is asked only through `--expose-gc`: there the allocation could be granted.
  if (gc) { gc(); return; }
  if (node !== undefined) return;
  try { new ArrayBuffer(NEVER_FITS); } catch { /* refused, as meant */ }
}

/** `collectNow` once the message being handled is done with, so nothing it was reading is still held. */
export function collectSoon(): void {
  setTimeout(collectNow, 0);
}
