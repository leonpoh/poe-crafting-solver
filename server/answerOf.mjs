// Tests only: the answer a finished look-up points at (`status.answer`), fetched and unpacked as the page does
// (src/simple/serverCache.ts `fetchAnswer`). fetch unzips it itself (Content-Encoding: gzip).
import { unpack } from '../src/lib/pack.ts';

export async function answerOf(origin, status) {
  if (status?.status !== 'done' || typeof status.answer !== 'string') return null;
  const res = await fetch(`${origin}${status.answer}`);
  if (!res.ok) return null;
  return unpack(new Uint8Array(await res.arrayBuffer()));
}
