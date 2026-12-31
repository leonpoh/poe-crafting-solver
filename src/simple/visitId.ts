// Returning visitors (the maintainer's call, 2026-12-18): this browser's random id, sent once a day so the server can
// tell how many players come back (server/returningVisitors.mjs). The id is made up here, kept in localStorage only
// (never a cookie, so it rides on no other request), and says nothing about the player. No notice and no opt-out
// switch: the maintainer's call, 2026-12-18 (the privacy page says what is kept). Like creatorRef.ts: sent only after
// the page has been on screen VISIBLE_MS, never by a browser a script drives, and only on the real site.
import { VISIBLE_MS, type VisitEnv } from './creatorRef.ts';

/** The id itself. Under `poecs.` so the full planner's upgrade wipe keeps it (cacheWipe.ts). */
const ID_KEY = 'poecs.visitId.v1';
/** The UTC day this browser was last sent, `YYYY-MM-DD`. */
const SENT_KEY = 'poecs.visitSent.v1';

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage blocked: nothing kept */ }
}

/** A fresh random id: 16 bytes, base64url (22 characters). */
export function newId(bytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let s = '';
  for (const b of bytes(16)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** This browser's id, made on first use; null where storage is blocked (then nothing is sent). */
export function visitId(make: () => string = () => newId()): string | null {
  const have = read(ID_KEY);
  if (have !== null && /^[A-Za-z0-9_-]{16,40}$/.test(have)) return have;
  const id = make();
  write(ID_KEY, id);
  return read(ID_KEY) === id ? id : null;
}

/** Whether this page counts at all: only the real site, so local copies and previews never do. */
export const isLiveSite = (host: string): boolean => /(^|\.)poecraftingsolver\.com$/.test(host);

const browserEnv = (): VisitEnv => ({
  send: (u, b) => navigator.sendBeacon(u, b),
  automated: navigator.webdriver === true,
  visible: () => document.visibilityState === 'visible',
  onVisibility: (fn) => { document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); },
  now: () => new Date(),
});

/**
 * Say "this browser opened the site today" once a UTC day, after the page has been on screen VISIBLE_MS. Nothing is
 * sent from a scripted browser, or one whose storage is blocked. Returns a cancel.
 */
export function countReturn(env: Partial<VisitEnv> = {}): () => void {
  const e = { ...browserEnv(), ...env };
  if (e.automated) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const fire = (): void => {
    if (done) return;
    done = true;
    stop();
    const today = e.now().toISOString().slice(0, 10);
    if (read(SENT_KEY) === today) return;
    const id = visitId();
    if (id === null) return;
    write(SENT_KEY, today);
    try { e.send('/api/seen', JSON.stringify({ id })); } catch { /* no beacon: not counted */ }
  };
  const arm = (): void => {
    if (done) return;
    if (e.visible()) timer ??= setTimeout(fire, VISIBLE_MS);
    else if (timer !== null) { clearTimeout(timer); timer = null; }
  };
  const off = e.onVisibility(arm);
  function stop(): void { off(); if (timer !== null) clearTimeout(timer); timer = null; }
  arm();
  return () => { done = true; stop(); };
}
