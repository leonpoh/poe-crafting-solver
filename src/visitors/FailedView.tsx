// What broke and what could not be read, on the owner's page (the maintainer's go on the drawing, 2026-12-24). The server's
// counts (server/siteErrors.mjs, server/failedText.mjs), drawn as they are; times in this browser's own clock.
import type { ReactNode } from 'react';

export type ErrorsReport = readonly { readonly message: string; readonly doing: string; readonly where: string; readonly first: string; readonly last: number; readonly times: number }[];
export type FailedReport = readonly { readonly kind: string; readonly top: readonly { readonly text: string; readonly times: number; readonly fits?: string }[] }[];

const DOING: Readonly<Record<string, string>> = {
  solve: 'Working out a craft', plan: 'Following a plan', form: 'Filling in the form', library: 'Browsing the library', simulator: 'Using the simulator', other: 'Something else',
};

/** An error's message in plain words. */
export function whatBroke(message: string, doing: string): string {
  if (/memory|allocation|array length|table index is out of bounds/i.test(message)) return 'Out of memory';
  if (/updated since this tab/i.test(message)) return 'The site was updated under an open tab';
  if (/dynamically imported|importing a module|failed to fetch|load failed|networkerror/i.test(message)) return 'A file would not load';
  return doing === 'solve' ? 'The search crashed' : 'The page crashed';
}

/** `Today, 14:10`, `Yesterday, 21:05`, `20 Dec, 08:00`. */
export function seenAt(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const midnight = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  const day = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${day}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
const firstDay = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

function Table({ label, head, rows }: { label: string; head: readonly string[]; rows: readonly { readonly key: string; readonly cells: readonly ReactNode[] }[] }) {
  if (rows.length === 0) return <p className="s-muted">None in the last 7 days.</p>;
  return (
    <div className="vz-scroll">
      <table className="vz-table vz-failed" aria-label={label}>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><th scope="row">{r.cells[0]}</th>{r.cells.slice(1).map((c, i) => <td key={head[i + 1]}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function FailedView({ errors, words, since }: { errors?: ErrorsReport | undefined; words?: FailedReport | undefined; since?: string | undefined }) {
  const top = (kind: string) => words?.find((k) => k.kind === kind)?.top ?? [];
  return (
    <>
      {errors && (
        <section className="s-card vz-card vz-gap">
          <h2>Errors visitors hit</h2>
          <p className="s-muted">Last 7 days. The same error is one row, with where it came most. Kept 45 days, with nothing about who hit it.</p>
          <Table label="Errors visitors hit" head={['What broke', 'What the visitor was doing', 'Where', 'First seen', 'Last seen', 'Times']}
            rows={errors.map((e) => ({ key: e.message, cells: [<><b>{whatBroke(e.message, e.doing)}</b><small>{e.message}</small></>, DOING[e.doing] ?? e.doing, e.where, firstDay(e.first), seenAt(e.last), e.times] }))} />
        </section>
      )}
      {words && (
        <section className="s-card vz-card vz-gap">
          <h2>Words the site could not read</h2>
          <p className="s-muted">{since ? `New since ${firstDay(since)}, when the last fix went live. ` : ''}Last 7 days, most frequent first.</p>
          <div className="vz-two">
            <div><h3>Searches that found nothing</h3>
              <Table label="Searches that found nothing" head={['What they typed', 'Times']} rows={top('search').map((t) => ({ key: t.text, cells: [t.text, t.times] }))} /></div>
            <div><h3>Pasted lines not read</h3>
              <Table label="Pasted lines not read" head={['Line they pasted', 'Times']} rows={top('line').map((t) => ({ key: t.text, cells: [t.text, t.times] }))} /></div>
          </div>
          <h3>Searches for a mod the picked item can&rsquo;t have</h3>
          <Table label="Searches for a mod the picked item can’t have" head={['What they typed', 'Items that can have it', 'Times']}
            rows={top('elsewhere').map((t) => ({ key: t.text, cells: [t.text, t.fits ?? '–', t.times] }))} />
        </section>
      )}
    </>
  );
}
