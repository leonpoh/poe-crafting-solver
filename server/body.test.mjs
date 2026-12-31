import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { bodyOf, plainBody } from './body.mjs';

// A REQUEST'S BODY arrives in chunks cut at any byte, not at a character: a shared plan or a plan sent to
// be checked is megabytes, many chunks, and any character outside ASCII ("—", "’", a pasted item's text)
// can be split between two of them.

/** A request whose body arrives as these byte chunks. */
const request = (chunks) => Readable.from(chunks.map((c) => Buffer.from(c)), { objectMode: false });

describe('a request body', () => {
  it('keeps a character split between two chunks whole', async () => {
    const text = JSON.stringify({ text: 'Astrid’s Creativity — 50%' });
    const bytes = Buffer.from(text, 'utf8');
    // Cut inside the three bytes of "’".
    const at = bytes.indexOf(Buffer.from('’', 'utf8')) + 1;
    expect(await bodyOf(request([bytes.subarray(0, at), bytes.subarray(at)]))).toBe(text);
  });

  it('keeps every character whole wherever the chunks are cut', async () => {
    const text = 'é—’€中'.repeat(50);
    const bytes = Buffer.from(text, 'utf8');
    for (let size = 1; size <= 7; size++) {
      const chunks = [];
      for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
      expect(await bodyOf(request(chunks))).toBe(text);
    }
  });

  it('refuses a body past its limit, counted in bytes', async () => {
    await expect(bodyOf(request([Buffer.alloc(10, 97)]), 9)).rejects.toThrow('too big');
    expect(await bodyOf(request([Buffer.alloc(10, 97)]), 10)).toBe('a'.repeat(10));
    // Ten characters, thirty bytes.
    await expect(bodyOf(request([Buffer.from('€'.repeat(10))]), 29)).rejects.toThrow('too big');
  });
});

describe('a gzipped request body', () => {
  /** A request with these headers whose body is these bytes, cut into chunks of 1,000. */
  const sent = (bytes, headers) => {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 1000) chunks.push(bytes.subarray(i, i + 1000));
    return Object.assign(request(chunks), { headers });
  };
  const text = JSON.stringify({ text: 'Astrid’s Creativity — 50%'.repeat(5000) });
  const read = async (req, max) => { const got = []; for await (const c of plainBody(req, max)) got.push(c); return Buffer.concat(got).toString('utf8'); };

  it('is read unzipped, and a plain one as it was sent', async () => {
    expect(await read(sent(gzipSync(text), { 'content-encoding': 'gzip' }), 1e6)).toBe(text);
    expect(await read(sent(Buffer.from(text), {}), 1e6)).toBe(text);
  });

  it('takes a plan far bigger than the limit on what is sent, once zipped', async () => {
    // Over the sent limit plain, well under it zipped: a big plan's case.
    await expect(read(sent(Buffer.from(text), {}), 50_000)).rejects.toThrow('too big');
    expect(await read(sent(gzipSync(text), { 'content-encoding': 'gzip' }), 50_000)).toBe(text);
  });

  it('refuses one sent past its limit, one that is not gzip, and one cut off', async () => {
    const gz = gzipSync(text);
    await expect(read(sent(gz, { 'content-encoding': 'gzip' }), gz.length - 1)).rejects.toThrow('too big');
    await expect(read(sent(Buffer.from(text), { 'content-encoding': 'gzip' }), 1e6)).rejects.toThrow('not gzip');
    await expect(read(sent(gz.subarray(0, gz.length >> 1), { 'content-encoding': 'gzip' }), 1e6)).rejects.toThrow('not gzip');
    await expect(read(sent(gz, { 'content-encoding': 'br' }), 1e6)).rejects.toThrow('not gzip');
  });
});
