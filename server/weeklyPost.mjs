// When the weekly Discord post of the library's top profit crafts goes out (the maintainer's call, 2026-12-18). The
// post itself is worked out and sent by tools/discord/weeklyProfit.mjs (src/simple/weeklyProfit.ts says what goes in it);
// this module only says when, and remembers the last week it went out so a restart (the site is rebuilt twice a day)
// never posts the same week twice.
//
// Off unless DISCORD_PROFIT_WEBHOOK is set: the webhook of the channel the post goes to, a secret (anyone holding it
// can post there), so it lives only in the server's deploy/.env, never in the repo.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const DAY = 24 * 3600 * 1000;
/** Monday, as `Date.getUTCDay` counts. */
export const POST_DAY = 1;
/** The hour, UTC, from which that day's post may go out: 12:00 UTC is evening in Asia, afternoon in Europe, morning in America. */
export const POST_HOUR = 12;

/** The week a time falls in, named by its Monday ("2026-12-14"), UTC. */
export function weekOf(now) {
  const d = new Date(now);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - back * DAY).toISOString().slice(0, 10);
}

/** Whether this week's post is due: it is the post day at or past the post hour, or later in the week, and this week has
 *  not been posted. A server that was down on Monday posts when it comes back that week, never for a week gone by. */
export function isDue(now, lastWeek) {
  const d = new Date(now);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const past = sinceMonday > POST_DAY - 1 || d.getUTCHours() >= POST_HOUR;
  return past && weekOf(now) !== lastWeek;
}

/**
 * The scheduler. `run()` works the post out and sends it, resolving to 'posted', 'nothing' (no craft qualified: nothing
 * is sent, and the week counts as done) or anything else for a failure (tried again at the next tick). The last week
 * done is kept in `file`. `tick()` is called every `everyMs` by `start()`.
 */
export function weeklyPoster({ file, run, now = () => Date.now(), log = () => {} }) {
  const read = () => {
    try { return JSON.parse(readFileSync(file, 'utf8'))?.week ?? null; } catch { return null; }
  };
  let busy = false;
  async function tick() {
    if (busy) return null;
    const t = now();
    if (!isDue(t, read())) return null;
    busy = true;
    try {
      const result = await run();
      if (result === 'posted' || result === 'nothing') {
        const tmp = `${file}.tmp`;
        writeFileSync(tmp, JSON.stringify({ week: weekOf(t), result, at: new Date(t).toISOString() }));
        renameSync(tmp, file);
      }
      log(`weekly Discord post: ${result}`);
      return result;
    } catch (e) {
      log(`weekly Discord post failed: ${e instanceof Error ? e.message : String(e)}`);
      return 'failed';
    } finally { busy = false; }
  }
  return {
    tick,
    start(everyMs = 15 * 60_000) {
      const h = setInterval(() => { void tick(); }, everyMs);
      h.unref?.();
      return h;
    },
  };
}
