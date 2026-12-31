// What the overlay app accepts, kept apart from Electron so `npm test` checks it without a window.
//
// The app never clicks and never reads the game's memory. It reads the clipboard, which the game fills when the
// player presses Ctrl+C or Ctrl+Alt+C over an item (or the check key, which presses Ctrl+Alt+C: copy.cjs), and shows
// the website's own step cards.

'use strict';

/** The website the overlay shows. A local build can point it elsewhere for testing (OVERLAY_SITE). */
const SITE = process.env.OVERLAY_SITE || 'https://poecraftingsolver.com';

/** The link scheme the website's "Open this plan in the overlay" button uses. */
const SCHEME = 'poe-crafting-overlay';

/**
 * Text the game copies for an item starts with its class ("Item Class: Wands"). A game client in another language
 * prints the same shape in its own words ("Gegenstandsklasse: Zauberstäbe", then "Seltenheit: Selten"): two
 * `Label: value` lines first and a dashed separator after. The page reads such a copy in its language
 * (src/lib/itemTextLang.ts) and ignores anything that is not an item.
 */
const LOCAL_ITEM = /^\s*[^\n:]{1,40}:[ \t]*\S[^\n]*\r?\n\s*[^\n:]{1,40}:[ \t]*\S[^\n]*\r?\n[\s\S]*^-{4,}\s*$/m;
function isItemText(text) {
  return typeof text === 'string' && text.length < 20000 && (/^\s*Item Class:/.test(text) || LOCAL_ITEM.test(text));
}

/** Is this address on the website? Only it may load in the overlay window. */
function onSite(url, site = SITE) {
  try {
    const u = new URL(url);
    const s = new URL(site);
    return u.protocol === s.protocol && u.host === s.host;
  } catch {
    return false;
  }
}

/**
 * A plan's share link, as the overlay opens it (with `overlay=1`), or null when the text is not one. A share link
 * names the craft (`c`), and a saved plan (`p`) when there is one.
 */
function planUrl(text, site = SITE) {
  if (typeof text !== 'string' || text.length > 20000) return null;
  const raw = text.trim();
  if (!onSite(raw, site)) return null;
  const u = new URL(raw);
  if (!u.searchParams.get('c')) return null;
  u.searchParams.set('overlay', '1');
  u.hash = '';
  return u.toString();
}

/** The plan link inside `poe-crafting-overlay://open?plan=<link>`, or null. */
function planFromDeepLink(link, site = SITE) {
  if (typeof link !== 'string' || !link.startsWith(`${SCHEME}://`)) return null;
  try {
    const u = new URL(link);
    return planUrl(u.searchParams.get('plan') || '', site);
  } catch {
    return null;
  }
}

module.exports = { SITE, SCHEME, isItemText, onSite, planUrl, planFromDeepLink };
