// The hash of the Rust kernel's sources (packages/optimizer-rs: Cargo.toml, .cargo/config.toml and src/*.rs), line endings
// normalised, so a checkout on Windows hashes the same. build-kernel.mjs writes it; rustKernel.test.ts checks it.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** @param {string} crate the crate's folder */
export function kernelSourceHash(crate) {
  const files = ['Cargo.toml', '.cargo/config.toml', ...readdirSync(join(crate, 'src')).filter((f) => f.endsWith('.rs')).sort().map((f) => `src/${f}`)];
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\n`).update(readFileSync(join(crate, f), 'utf8').replace(/\r\n/g, '\n'));
  return h.digest('hex');
}
