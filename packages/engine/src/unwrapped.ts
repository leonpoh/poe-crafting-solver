// No imports: the site's item cards read this without the rest of the engine.
/**
 * One sentence the game breaks over two lines, whole again: "Critical Hits with this weapon inflicts Corrupted Blood on\nHit
 * equal to #% of Damage Dealt" is one effect, and the cards, which put a comma between a mod's lines, read "Corrupted Blood
 * on, Hit equal to" (2026-12-30). A line that stops at a small word goes on in the next one. The cards show a mod so, and the
 * item reader takes it so too (resolveMods.ts); the text itself stays the key the plans and the trade ids are found by.
 */
export const unwrapped = (text: string): string => text.replace(/\b(on|an|to|can)\n\s*/g, '$1 ');
