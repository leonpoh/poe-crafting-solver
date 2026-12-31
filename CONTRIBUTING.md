# Contributing

Thanks for helping! A few things make a pull request easy to merge:

1. **Open an issue first for anything big**, so we agree on the approach before you build it.
2. **Run the full check locally** — the same one CI runs on every pull request:
   ```bash
   npm ci
   npm run lint && npm run type-check && npm run type-check:engine && npm run type-check:optimizer      && npm test -- --run && npm run build && npm run test:e2e
   ```
   (`npx playwright install chromium` once, for the browser tests.)
3. **A fix comes with a test that fails without it.** Undo your fix and watch the test fail before you send it.
4. **Game rules come from data, not code.** A wrong probability is fixed in the data or its generator
   (`tools/refresh/`), and any rule the page states (a cap, an odds, a mechanic) is traced to where the code
   or data enforces it — see [docs/copy-audit.md](docs/copy-audit.md).
5. **Plain words on the page.** The simple page (`src/simple/`) is for players: say what to do, not how the
   solver thinks.

[CLAUDE.md](CLAUDE.md) holds the project's working rules in full, one line each, and
[docs/engineering-notes.md](docs/engineering-notes.md) the reasons behind them; read the section for the area
you're changing. Engine-wide improvements are also welcome upstream at
[POE2_HTC](https://github.com/Dboire9/POE2_HTC).

By contributing you agree your work is licensed under the project's AGPL-3.0.
