// The source code link the AGPL-3.0 asks for. It was taken off on 2026-12-29, when the repository was private and it led
// nowhere. These fail if it goes again, in any language, on the planner's page or the simulator's.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { render, screen, cleanup } from '@testing-library/react';
import { ENGINE_NAME, ENGINE_URL, SOURCE_URL } from '../lib/sourceLinks.ts';
import { SourceCredit } from './SourceCredit.tsx';

afterEach(cleanup);
const catalogs = readdirSync('data/i18n').filter((f) => f.endsWith('.json'));

describe('the source code link', () => {
  it.each(catalogs)('%s: links the engine to its project and this site to its source', (file) => {
    const words = JSON.parse(readFileSync(`data/i18n/${file}`, 'utf8')) as Record<string, string>;
    const { container } = render(<SourceCredit built={words['footer.built']!} source={words['footer.source']!} />);
    expect(screen.getByRole('link', { name: ENGINE_NAME })).toHaveAttribute('href', ENGINE_URL);
    expect(screen.getByRole('link', { name: words['footer.source']! })).toHaveAttribute('href', SOURCE_URL);
    expect(container).toHaveTextContent(`${words['footer.built']!} · ${words['footer.source']!}`);
  });

  it("the planner's footer draws it", () => {
    const app = readFileSync('src/simple/SimpleApp.tsx', 'utf8');
    const footer = app.slice(app.indexOf('<footer'), app.indexOf('</footer>'));
    expect(footer).toContain('<SourceCredit ');
  });

  it("the simulator's footer has both links", () => {
    const html = readFileSync('simulator/index.html', 'utf8');
    const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
    expect(footer).toContain(`href="${ENGINE_URL}"`);
    expect(footer).toContain(`href="${SOURCE_URL}"`);
  });
});
