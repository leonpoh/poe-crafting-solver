// Where players get the in-game overlay (overlay-app/): the installer the server hands out at /downloads/, named by
// /downloads/overlay.json (deploy/publish-overlay.sh writes both). Until one is published the Tools page says the
// overlay is on its way instead of offering a button. Also: whether this browser has downloaded it, so the step cards
// offer "Open this plan in the overlay" only to a player who can use it.
import { touchOnly } from './Why.tsx';

export interface OverlayRelease { readonly version: string; readonly file: string; readonly bytes?: number }

/** The latest installer, or null when none is published (or the server can't say). Never throws. */
export async function latestOverlay(fetcher: typeof fetch = fetch): Promise<OverlayRelease | null> {
  try {
    const r = await fetcher('/downloads/overlay.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const j = (await r.json()) as Partial<OverlayRelease>;
    // Only a file the server itself serves, under /downloads/: the JSON is ours, but a bad one must not send players elsewhere.
    if (typeof j.version !== 'string' || typeof j.file !== 'string' || !/^\/downloads\/[\w.-]+\.exe$/.test(j.file)) return null;
    return { version: j.version, file: j.file, ...(typeof j.bytes === 'number' ? { bytes: j.bytes } : {}) };
  } catch {
    return null;
  }
}

const GOT = 'poe2htc.overlay.downloaded.v1';

/** The player downloaded the overlay in this browser (or opened a plan in it): offer to open plans there. */
export function markOverlayGot(): void {
  try { localStorage.setItem(GOT, '1'); } catch { /* private mode: the button just stays hidden */ }
}

export function hasOverlay(): boolean {
  try { return localStorage.getItem(GOT) === '1'; } catch { return false; }
}

/** A phone or tablet can't run the overlay: its prompts send the Tools page to the player's PC instead. */
export function onPhone(): boolean {
  return touchOnly();
}

/** The link the website's button opens: the overlay app registers this scheme (overlay-app/rules.cjs). */
export function overlayDeepLink(planLink: string): string {
  return `poe-crafting-overlay://open?plan=${encodeURIComponent(planLink)}`;
}

/** The Tools page's own address, to send to a PC. */
export function toolsUrl(): string {
  return `${window.location.origin}/#tools`;
}

/** Share the Tools page (a phone's share sheet), else copy it. True when it went somewhere. */
export async function sendToolsLink(): Promise<boolean> {
  const url = toolsUrl();
  try {
    if (typeof navigator.share === 'function') { await navigator.share({ url, title: 'PoE Crafting Overlay' }); return true; }
  } catch { /* closed the sheet: fall through to copying */ }
  try { await navigator.clipboard.writeText(url); return true; } catch { return false; }
}
