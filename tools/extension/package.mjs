// Packs the price check extension (extension/) for the two stores: `npm run package-extension`.
//
// Writes extension-dist/price-check-chrome-<version>.zip and extension-dist/price-check-firefox-<version>.zip. One
// source folder, two manifests, because each store's checker refuses or warns about the other browser's keys:
// - Chrome: the background is a service worker only (Chrome warns about `background.scripts` in a Manifest V3
//   extension), and no `browser_specific_settings`.
// - Firefox: the background is `scripts` only, and addons.mozilla.org refuses to sign a new extension whose manifest
//   doesn't declare what data it collects (`data_collection_permissions`, required since 2025-11-03). The extension
//   sends nothing about the player, but it hands the trade listings' prices to our page, which can send a price made
//   from them to our server when the player presses Save: website content. So it declares `websiteContent`.
// Both store copies drop `http://localhost/*` from the pages the extension runs on: that is for development only
// (extension/README.md loads the folder unpacked), and a store copy has no reason to run on a player's own machine's pages.
//
// The zip is written here rather than with a `zip` command, which Windows lacks. Files are stored with forward
// slashes and a fixed date, so the same source makes the same zip.
import { crc32, deflateRawSync } from 'node:zlib';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV_ONLY_MATCH = 'http://localhost/*';
/** Files in extension/ that are not part of the extension (and the store listing, extension/store/). */
const SKIP = new Set(['README.md', 'manifest.json']);

function filesIn(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesIn(p));
    else out.push(p);
  }
  return out;
}

/** The manifest a store gets: `which` is 'chrome' or 'firefox'. */
export function manifestFor(source, which) {
  const m = structuredClone(source);
  m.content_scripts = m.content_scripts.map((cs) => ({ ...cs, matches: cs.matches.filter((x) => x !== DEV_ONLY_MATCH) }));
  if (which === 'chrome') {
    m.background = { service_worker: source.background.service_worker };
    delete m.browser_specific_settings;
  } else {
    m.background = { scripts: source.background.scripts };
    m.browser_specific_settings = {
      gecko: { ...source.browser_specific_settings.gecko, data_collection_permissions: { required: ['websiteContent'] } },
    };
  }
  return m;
}

/** A zip of `entries` ([name, bytes]), deflated, with a fixed time (1 Jan 2026) so the bytes depend only on the files. */
export function zipOf(entries) {
  const DOS_TIME = 0;
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

function main() {
  const ROOT = fileURLToPath(new URL('../..', import.meta.url));
  const SRC = join(ROOT, 'extension');
  const OUT = join(ROOT, 'extension-dist');
  const source = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'));
  const files = filesIn(SRC)
    .map((p) => relative(SRC, p).split('\\').join('/'))
    .filter((name) => !SKIP.has(name) && !name.startsWith('store/'));
  mkdirSync(OUT, { recursive: true });
  for (const which of ['chrome', 'firefox']) {
    const manifest = Buffer.from(`${JSON.stringify(manifestFor(source, which), null, 2)}\n`);
    const entries = [['manifest.json', manifest], ...files.map((name) => [name, readFileSync(join(SRC, name))])];
    const out = join(OUT, `price-check-${which}-${source.version}.zip`);
    writeFileSync(out, zipOf(entries));
    console.log(`${relative(ROOT, out)}: ${entries.map(([n]) => n).join(', ')}`);
  }
}

if (import.meta.url.startsWith('file:') && process.argv[1] === fileURLToPath(import.meta.url)) main();
