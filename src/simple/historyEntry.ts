// What this page's own history entry remembers (history.state), so the browser's Back and Forward come back to what the
// player left. The library keeps the card a craft was opened from and where it sat on screen: opening a craft loads the
// page again, and a list this long came back at the top. A craft opened from a link keeps that link: the page takes it
// out of the address bar, so Forward (or a refresh) brought back the form and no plan.
// Kept beside whatever the entry already holds ({ library: true }…); blocked history reads as nothing kept.

export interface OpenedLink {
  /** The craft code, and with it the link's other parts (share.ts, sharePlan.ts). */
  readonly c: string;
  readonly plan?: string;
  readonly today?: true;
  readonly from?: string;
}
export interface LibraryPlace {
  /** The entry's key (libraryBrowse.ts), and how far its card's name sat from the top of the screen. */
  readonly key: string;
  readonly top: number;
}

const read = (): Record<string, unknown> => {
  try {
    const s: unknown = window.history.state;
    return s !== null && typeof s === 'object' ? { ...(s as Record<string, unknown>) } : {};
  } catch { return {}; }
};
function write(field: 'opened' | 'place', value: OpenedLink | LibraryPlace | undefined): void {
  const s = read();
  if (value === undefined) { if (!(field in s)) return; delete s[field]; } else s[field] = value;
  try { window.history.replaceState(Object.keys(s).length > 0 ? s : null, ''); } catch { /* Back then lands where the browser puts it */ }
}

export const keepOpened = (o: OpenedLink): void => write('opened', o);
/** The craft on screen is no longer the link's: Forward and a refresh bring back what the player made of it. */
export const forgetOpened = (): void => write('opened', undefined);
export function openedHere(): OpenedLink | null {
  const o = read().opened as Partial<Record<keyof OpenedLink, unknown>> | null | undefined;
  if (!o || typeof o.c !== 'string') return null;
  return { c: o.c, ...(typeof o.plan === 'string' ? { plan: o.plan } : {}), ...(o.today === true ? { today: true as const } : {}), ...(typeof o.from === 'string' ? { from: o.from } : {}) };
}

export const keepPlace = (p: LibraryPlace): void => write('place', p);
export const forgetPlace = (): void => write('place', undefined);
export function placeHere(): LibraryPlace | null {
  const p = read().place as Partial<Record<keyof LibraryPlace, unknown>> | null | undefined;
  return p && typeof p.key === 'string' && typeof p.top === 'number' && Number.isFinite(p.top) ? { key: p.key, top: p.top } : null;
}
