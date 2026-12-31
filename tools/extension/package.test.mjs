// The store packages (package.mjs): each store gets the manifest it accepts, and the zip holds the files it says.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { manifestFor, zipOf } from './package.mjs';

const source = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));

describe('the store manifests', () => {
  it('Chrome gets the service worker only and no Firefox settings', () => {
    const m = manifestFor(source, 'chrome');
    expect(m.background).toEqual({ service_worker: 'background.js' });
    expect(m.browser_specific_settings).toBeUndefined();
  });
  it('Firefox gets the background scripts and declares what it collects: the listing prices it hands the page (addons.mozilla.org refuses a new extension without it)', () => {
    const m = manifestFor(source, 'firefox');
    expect(m.background).toEqual({ scripts: ['trade.js', 'background.js'] });
    expect(m.browser_specific_settings.gecko.id).toBe('price-check@poecraftingsolver.com');
    expect(m.browser_specific_settings.gecko.data_collection_permissions).toEqual({ required: ['websiteContent'] });
  });
  it('neither store copy runs on localhost, and the source manifest is left as it was', () => {
    for (const which of ['chrome', 'firefox']) {
      const matches = manifestFor(source, which).content_scripts.flatMap((c) => c.matches);
      expect(matches).toEqual(['https://poecraftingsolver.com/*', 'https://www.poecraftingsolver.com/*']);
    }
    expect(source.content_scripts[0].matches).toContain('http://localhost/*');
  });
  it('the publish notes name the data declaration the Firefox package really carries (they said "none" after it became websiteContent)', () => {
    const declared = manifestFor(source, 'firefox').browser_specific_settings.gecko.data_collection_permissions.required;
    const readme = readFileSync('extension/README.md', 'utf8');
    const packer = readFileSync('tools/extension/package.mjs', 'utf8');
    for (const id of declared) expect(readme).toContain(id);
    expect(readme).not.toMatch(/data_collection_permissions: none/);
    expect(packer).not.toMatch(/declares "none"/);
  });
  it('asks for the trade site and its own storage, nothing else (no poe.ninja since 2.0.0)', () => {
    expect(source.permissions).toEqual(['storage']);
    expect(source.host_permissions).toEqual(['https://www.pathofexile.com/*']);
  });
  it("the description fits the Chrome Web Store's 132-character limit", () => {
    expect(source.description.length).toBeLessThanOrEqual(132);
  });
});

describe('zipOf', () => {
  it('writes entries a zip reader finds, byte for byte', () => {
    const files = [['manifest.json', Buffer.from('{"a":1}')], ['icons/i.png', Buffer.from([0, 1, 2, 255])]];
    const zip = zipOf(files);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(zip.readUInt16LE(zip.length - 12)).toBe(2);
    let at = 0;
    for (const [name, data] of files) {
      expect(zip.readUInt32LE(at)).toBe(0x04034b50);
      const size = zip.readUInt32LE(at + 18);
      const nameLen = zip.readUInt16LE(at + 26);
      expect(zip.subarray(at + 30, at + 30 + nameLen).toString()).toBe(name);
      const start = at + 30 + nameLen;
      expect(inflateRawSync(zip.subarray(start, start + size)).equals(data)).toBe(true);
      at = start + size;
    }
  });
  it('makes the same bytes from the same files', () => {
    const files = [['a.txt', Buffer.from('x')]];
    expect(zipOf(files).equals(zipOf(files))).toBe(true);
  });
});
