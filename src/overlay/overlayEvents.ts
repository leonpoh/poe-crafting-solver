// How the in-game overlay talks to the page it shows.
//
// The overlay app (overlay-app/) is a window that loads this site with `?overlay=1` and a plan's share link. Its
// preload script watches the clipboard and, when the game puts an item's text there (the player pressed Ctrl+C or
// Ctrl+Alt+C over it), hands the text to the page as a COPY event. The page reads it (matchItem.ts) and sends GOTO,
// which moves the step cards (LevelLadder.tsx) to the card that item is on. Nothing here presses a key or touches
// the game: the player makes every move, the overlay only reads what the game copied.

/** The game copied an item: `detail` is its text. Sent by the overlay app's preload script. */
export const OVERLAY_COPY = 'overlay:copy';

/** Show this card: the step cards of `stage` move to the state `key` of its plan `plan`. */
export const PLAN_GOTO = 'plan:goto';

export interface PlanGoto {
  readonly stage: number;
  /** Which of the stage's plans: 0, or the case a step 2 drawn once per way step 1 ends (carry.ts). */
  readonly plan: number;
  readonly key: string;
  readonly goal: boolean;
  /** The item the player copied, as the game printed it: its rolls (ownKept.ts `ownInText`). */
  readonly text?: string;
  /** Only a look at the card, from the map or the recipe view: no other item came in, so a card walked is gone back to as it was. */
  readonly look?: true;
  /** Fracture first, its mod rolled: the lock-in card for this item (lockIn.ts), rather than the part's Done card. */
  readonly lock?: LockPlace;
}

/** An item in fracture first's lock-in: its other mods on each side, and whether the wanted one is fractured yet. */
export interface LockPlace { readonly jp: number; readonly js: number; readonly locked: boolean }

/** Is the page running inside the overlay app? Read once: the overlay loads the page with `?overlay=1`. */
export function inOverlay(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('overlay') === '1';
}

export function gotoCard(detail: PlanGoto): void {
  window.dispatchEvent(new CustomEvent<PlanGoto>(PLAN_GOTO, { detail }));
}

/** The newest copy that came while no strip listened (the plan still loading), not yet read. */
let early: string | undefined;
/** Strips listening now (`onCopy`). */
let listening = 0;
let watching = false;

/**
 * Keep the newest item copied while no strip listens: the strip (OverlayBridge.tsx) shows only once the plan has
 * loaded, and the overlay app passes a copy on only when the clipboard CHANGED (overlay-app/clip.cjs), so a
 * copy made while the plan loaded was lost, and copying the same item again sent nothing. Called once, as the page
 * starts inside the overlay.
 */
export function watchCopies(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener(OVERLAY_COPY, (e) => {
    const text = (e as CustomEvent<unknown>).detail;
    if (listening === 0 && typeof text === 'string') early = text;
  });
}

/** Hear every item the game copies, starting with the one copied before anything listened (read once). */
export function onCopy(hear: (text: string) => void): () => void {
  const on = (e: Event) => {
    const text = (e as CustomEvent<unknown>).detail;
    if (typeof text === 'string') hear(text);
  };
  listening++;
  window.addEventListener(OVERLAY_COPY, on);
  const was = early;
  early = undefined;
  if (was !== undefined) hear(was);
  return () => {
    listening--;
    window.removeEventListener(OVERLAY_COPY, on);
  };
}
