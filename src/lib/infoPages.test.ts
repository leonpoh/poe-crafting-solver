// The glossary (public/glossary/), the crafting changes page (public/crafting-changes/) and the privacy policy
// (public/privacy/) are plain HTML the
// server hands out as they are. This checks each names itself canonical, is in the sitemap, links back to the
// site, and that the home page's footer links to each.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const app = readFileSync('src/simple/SimpleApp.tsx', 'utf8');

describe.each(['glossary', 'crafting-changes', 'privacy'])('the %s page', (page) => {
  const html = readFileSync(`public/${page}/index.html`, 'utf8');
  it('names itself canonical on this site', () => {
    expect(html).toContain(`<link rel="canonical" href="https://poecraftingsolver.com/${page}/" />`);
  });
  it('is in the sitemap and linked from the home page footer', () => {
    expect(sitemap).toContain(`<loc>https://poecraftingsolver.com/${page}/</loc>`);
    expect(app).toContain(`href="/${page}/"`);
  });
  it('links home and to the guide', () => {
    expect(html).toContain('<a href="/">Home</a>');
    expect(html).toContain('<a href="/guide/">');
  });
});

describe('the glossary', () => {
  it('explains each word once', () => {
    const html = readFileSync('public/glossary/index.html', 'utf8');
    const terms = [...html.matchAll(/<dt[^>]*>([^<]+)<\/dt>/g)].map((m) => m[1]!.trim().toLowerCase());
    expect(terms.length).toBeGreaterThanOrEqual(15);
    expect(new Set(terms).size).toBe(terms.length);
  });
});

describe('the privacy policy', () => {
  const html = readFileSync('public/privacy/index.html', 'utf8');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // A creator's link (src/simple/creatorRef.ts, server/creatorVisits.mjs) sends a visit to the server, which reads
  // the address and the User-Agent for its daily code, and the browser keeps which creators' links it opened this
  // month, so this page must say so (it said nothing of it until 2026-12-09).
  it("says what a creator's link sends, what the server reads to count it, and what the browser keeps", () => {
    expect(html).toContain('id="creator-links"');
    expect(text).toMatch(/creator’s link/);
    expect(text).toMatch(/browser type/);
    expect(text).toMatch(/this month/);
  });
  it("names the creator links' use of the address and browser type where it says what the address is used for", () => {
    expect(text).toMatch(/used only to make the daily codes above \(for creator links, with your browser type\)/);
  });
});
