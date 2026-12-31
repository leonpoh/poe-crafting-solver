// Is this a phone or a tablet? They end a page at a fraction of the memory a computer lets it have, however much the
// device reports (`deviceMemory` says 8 on a big Android phone, nothing on an iPhone), so the page runs less at once there.

export interface DeviceHints { readonly userAgent?: string; readonly maxTouchPoints?: number }

/** An iPad calls itself a Mac: what gives it away is that a Mac has no touch screen. (A worker can't read `maxTouchPoints`.) */
export function onPhone(nav: DeviceHints): boolean {
  const ua = nav.userAgent ?? '';
  return /Mobi|Android|iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
}
