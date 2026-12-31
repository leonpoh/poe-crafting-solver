// The overlay app's window can leave the overlay view: a player who clicks the guide, plans a new craft or opens one
// of My crafts there sees the whole website in that window. The app's preload (overlay-app/preload.cjs, every version
// from 0.1.0) hands the page `overlayApp.openPlan(link)`, which loads a plan's link in the same window with
// `?overlay=1`, so that player can go back to the overlay view with the plan on screen without the browser.

/** The app's "open this plan here", when the page runs in the overlay app's window; null in a browser. */
export function appOpener(w: unknown = typeof window === 'undefined' ? undefined : window): ((link: string) => void) | null {
  const app = (w as { overlayApp?: { openPlan?: unknown } } | undefined)?.overlayApp;
  const open = app?.openPlan;
  return typeof open === 'function' ? (link: string) => { (open as (l: string) => void)(link); } : null;
}
