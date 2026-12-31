// A request's body as text, refused past `max` BYTES.
//
// The body arrives in chunks cut at any byte, not at a character. Each chunk is kept as bytes and the whole
// body decoded once: decoding chunk by chunk (`body += chunk`) turned every character split between two chunks
// into "\ufffd" marks, so a shared plan of several chunks could be kept with its text garbled for good.
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';

const MAX_BODY = 256 * 1024;

export const bodyOf = (req, max = MAX_BODY) => bytesOf(req, max).then((b) => b.toString('utf8'));

/** A request's body as bytes, refused past `max` bytes. */
export const bytesOf = (req, max = MAX_BODY) => new Promise((ok, fail) => {
  const chunks = [];
  let size = 0;
  let refused = false;
  req.on('data', (c) => {
    if (refused) return;
    const b = typeof c === 'string' ? Buffer.from(c, 'utf8') : c;
    size += b.length;
    if (size > max) { refused = true; req.destroy(); fail(new Error('too big')); return; }
    chunks.push(b);
  });
  req.on('end', () => { if (!refused) ok(Buffer.concat(chunks, size)); });
  req.on('error', (e) => { if (!refused) fail(e); });
});

/**
 * A body the browser gzipped (`content-encoding: gzip`), as its plain bytes while they arrive: throws "too big" past `max`
 * bytes as sent, "not gzip" on anything else. A shared plan is tens to hundreds of megabytes of JSON on a big craft and
 * about a fifteenth of that gzipped, so the browser sends it zipped and it is never held whole here: three at once held
 * 2.8 GB when it was (2026-12-30). A body sent plain (a tab opened before the browser zipped it) is read as it is.
 */
export async function* plainBody(req, max) {
  const enc = String(req.headers?.['content-encoding'] ?? '').trim().toLowerCase();
  if (enc !== '' && enc !== 'identity' && enc !== 'gzip') throw new Error('not gzip');
  const sent = async function* () {
    let size = 0;
    // Left open when given up on, so the answer saying why still reaches the sender.
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      const b = typeof c === 'string' ? Buffer.from(c, 'utf8') : c;
      size += b.length;
      if (size > max) throw new Error('too big');
      yield b;
    }
  };
  if (enc !== 'gzip') { yield* sent(); return; }
  const gunzip = createGunzip();
  let refused = null;
  const src = Readable.from(sent());
  src.on('error', (e) => { refused = e; gunzip.destroy(e); });
  src.pipe(gunzip);
  try { yield* gunzip; } catch (e) {
    throw refused ?? new Error('not gzip', { cause: e });
  } finally { src.destroy(); gunzip.destroy(); }
}
