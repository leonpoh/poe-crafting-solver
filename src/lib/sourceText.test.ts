import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// A raw control character in a source file (a NUL typed as a separator, say) makes git, GitHub and grep take the
// whole file for binary: `git diff` and a pull request show "Binary files differ" instead of the change, and
// `grep -I` / `git grep -I` (how a search over the repo skips images) silently skip the file. Found 2026-12-18:
// tools/refresh/apply_codes.mjs held a raw NUL as its key separator, so its Alloy fix (0adf161) went out unreviewable
// as a diff and a search of tools/refresh/ never read it; api/feedback.test.ts held one in a string literal. Write
// such a character as an escape (`\u0000`): the program is the same and the file stays text.

/** Sources and data a person reads or reviews as text. */
const TEXT = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|json|md|rs|css|html|sh|yml|yaml|toml|txt)$/;
/** C0 controls but tab, line feed and carriage return, and DEL. */
// eslint-disable-next-line no-control-regex -- the characters this test looks for
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

describe('source files', () => {
  it('hold no raw control character, so git and grep read them as text', () => {
    const ls = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
    expect(ls.status).toBe(0);
    const files = ls.stdout.split('\0').filter((f) => TEXT.test(f));
    expect(files.length).toBeGreaterThan(100);
    const bad: string[] = [];
    for (const f of files) {
      let text: string;
      try { text = readFileSync(f, 'utf8'); } catch { continue; } // listed but deleted in the working tree
      const lines = text.split('\n');
      const at = lines.findIndex((l) => CONTROL.test(l));
      if (at >= 0) bad.push(`${f}:${at + 1}`);
    }
    expect(bad).toEqual([]);
  });
});
