// The owner's returning-visitors page (the maintainer's call, 2026-12-18; served at /stats): do players come back?
// It reads the server's report (server/returningVisitors.mjs) with the owner's key, which is typed once and kept in
// this browser; the server then leaves this browser out of the counts. English only: nobody else sees it.
import { useEffect, useState, type FormEvent } from 'react';
import { visitId } from '../simple/visitId.ts';
import { FailedView, type ErrorsReport, type FailedReport } from './FailedView.tsx';
import { StepsView, type StepsReport } from './StepsView.tsx';

const KEY = 'poecs.statsKey.v1';
/** Whether this browser holds the owner key (main.tsx shows "Page not found" otherwise). */
export const hasSavedKey = (): boolean => readKey() !== '';
const readKey = (): string => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
const writeKey = (k: string): void => { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* kept for this visit only */ } };

interface Pooled { readonly share: number; readonly browsers: number; readonly from: string; readonly to: string }
export interface Report {
  readonly today: string;
  readonly headline: { readonly month: Pooled | null; readonly week: Pooled | null; readonly visitorsLast7Days: number; readonly returningLast7Days: number };
  readonly cohorts: readonly { readonly start: string; readonly browsers: number; readonly nextDay: number | null; readonly week: number | null; readonly month: number | null }[];
  /** How far each visit got (StepsView.tsx). */
  readonly steps?: StepsReport;
  /** The errors visitors hit, and the words the page could not read (FailedView.tsx). */
  readonly errors?: ErrorsReport;
  readonly failed?: FailedReport;
  readonly failedSince?: string;
  readonly days: readonly { readonly day: string; readonly visitors: number; readonly returning: number }[];
}

type State =
  | { readonly kind: 'ask'; readonly note?: string }
  | { readonly kind: 'loading' }
  | { readonly kind: 'shown'; readonly report: Report }
  | { readonly kind: 'failed' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** `2026-12-14` → `Mon 14 Dec` (UTC). */
export function dayName(iso: string, weekday = true): string {
  if (!DAY.test(iso)) return iso;
  const d = new Date(`${iso}T00:00:00Z`);
  const s = d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(weekday ? { weekday: 'short' } : {}) });
  return s.replace(',', '');
}
export const pct = (x: number): string => `${Math.round(x * 100)}%`;
const n = (x: number): string => x.toLocaleString('en-US');

export async function fetchReport(key: string, fetcher: typeof fetch = fetch): Promise<Report | 'wrong' | 'failed'> {
  try {
    const r = await fetcher('/api/stats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, id: visitId() }) });
    // The server answers 404 to a wrong key and when it has none set (the page is hidden), so both read as wrong.
    if (r.status === 404 || r.status === 403) return 'wrong';
    if (!r.ok) return 'failed';
    return await r.json() as Report;
  } catch { return 'failed'; }
}

export function VisitorsApp({ fetcher }: { fetcher?: typeof fetch } = {}) {
  const [state, setState] = useState<State>(() => (readKey() ? { kind: 'loading' } : { kind: 'ask' }));
  const load = async (key: string): Promise<void> => {
    setState({ kind: 'loading' });
    const got = await fetchReport(key, fetcher);
    if (got === 'wrong') { writeKey(''); setState({ kind: 'ask', note: 'That key is not the one set on the server (STATS_KEY in deploy/.env).' }); return; }
    if (got === 'failed') { setState({ kind: 'failed' }); return; }
    writeKey(key);
    setState({ kind: 'shown', report: got });
  };
  useEffect(() => {
    const k = readKey();
    // The kept key, read once on open: `load` sets state only after the server answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first setState is the 'loading' the state already holds
    if (k) void load(k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open
  return (
    <div className="s-page vz-page">
      <header className="s-head vz-head">
        <div>
          <h1>Where do visitors leave?</h1>
          <p className="s-muted">Only you can see this page. The last 7 days, compared with the 7 before.</p>
        </div>
        {state.kind === 'shown' && <p className="vz-pill">Counted to {dayName(state.report.today)} (UTC) · your browser is not counted</p>}
      </header>
      {state.kind === 'ask' && <KeyForm note={state.note} onKey={(k) => void load(k)} />}
      {state.kind === 'loading' && <p className="s-muted" role="status">Loading…</p>}
      {state.kind === 'failed' && <p className="s-error" role="alert">The server didn&rsquo;t answer. Try again in a minute.</p>}
      {state.kind === 'shown' && <ReportView report={state.report} />}
    </div>
  );
}

function KeyForm({ note, onKey }: { note?: string | undefined; onKey: (key: string) => void }) {
  const [key, setKey] = useState('');
  const submit = (e: FormEvent): void => { e.preventDefault(); if (key.trim()) onKey(key.trim()); };
  return (
    <form className="s-card vz-key" onSubmit={submit}>
      <label>
        Owner key (STATS_KEY on the server). Kept in this browser after the first time.
        <input type="text" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      {note && <p className="s-error" role="alert">{note}</p>}
      <button type="submit" className="s-primary">Show the numbers</button>
    </form>
  );
}

const dash = <span className="vz-dash" aria-label="too early to tell">–</span>;

export function ReportView({ report }: { report: Report }) {
  const { month, week, visitorsLast7Days: seen, returningLast7Days: back } = report.headline;
  const max = Math.max(1, ...report.days.map((d) => d.visitors));
  const rate = (x: number | null, strong = false) => (x === null ? dash : strong ? <b className="vz-strong">{pct(x)}</b> : pct(x));
  return (
    <>
      {report.steps && <StepsView r={report.steps}><FailedView errors={report.errors} words={report.failed} since={report.failedSince} /></StepsView>}

      <header className="s-head vz-second">
        <h1>Do visitors come back?</h1>
        <p className="s-muted">Counts are browsers, not people: a player who clears their browser or switches device counts as new, so these numbers read a little low.</p>
      </header>
      <section className="vz-tiles" aria-label="Headline numbers">
        <div className="vz-tile vz-tile-main">
          <span>Came back within 30 days</span>
          <strong>{month ? pct(month.share) : '–'}</strong>
          <span>{month
            ? `of ${n(month.browsers)} browsers that first came in the weeks of ${dayName(month.from, false)} to ${dayName(month.to, false)}. A good sign for a tool like this is 20% or more.`
            : 'Not enough time yet: a week counts once 30 days have passed after its last day.'}</span>
        </div>
        <div className="vz-tile">
          <span>Came back within 7 days</span>
          <strong>{week ? pct(week.share) : '–'}</strong>
          <span>{week ? `of ${n(week.browsers)} browsers that first came in the weeks of ${dayName(week.from, false)} to ${dayName(week.to, false)}.` : 'Not enough time yet.'}</span>
        </div>
        <div className="vz-tile">
          <span>Visitors in the last 7 days</span>
          <strong>{n(seen)}</strong>
          <span><b className="vz-back">{n(back)} returning</b>{seen ? ` (${pct(back / seen)})` : ''} · {n(seen - back)} new</span>
        </div>
      </section>

      <section className="s-card vz-card">
        <h2>Each week&rsquo;s new visitors: how many came back</h2>
        <p className="s-muted">A row is every browser that first opened the site that week. &ldquo;Back within 7 days&rdquo; means it opened the site
          again on any day from the next day to a week later. A dash means the week is too recent to tell yet.</p>
        <div className="vz-scroll">
          <table className="vz-table">
            <thead>
              <tr><th scope="col">First came, week of</th><th scope="col">New browsers</th><th scope="col">Back the next day</th><th scope="col">Back within 7 days</th><th scope="col">Back within 30 days</th></tr>
            </thead>
            <tbody>
              {report.cohorts.map((c) => (
                <tr key={c.start}>
                  <th scope="row">{dayName(c.start)}</th>
                  <td>{n(c.browsers)}</td>
                  <td>{rate(c.nextDay)}</td>
                  <td>{rate(c.week)}</td>
                  <td>{rate(c.month, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="s-card vz-card">
        <h2>Visitors each day, last 14 days</h2>
        <p className="vz-legend"><span className="vz-sw vz-sw-back" /> Came before <span className="vz-sw vz-sw-new" /> First visit</p>
        <ul className="vz-days">
          {report.days.map((d) => (
            <li key={d.day}>
              <span className="s-muted">{dayName(d.day, false)}</span>
              <span className="vz-bar" aria-hidden="true">
                <span className="vz-bar-back" style={{ width: `${(d.returning / max) * 100}%` }} />
                <span className="vz-bar-new" style={{ width: `${((d.visitors - d.returning) / max) * 100}%` }} />
              </span>
              <span>{n(d.visitors)} · <span className="vz-back">{n(d.returning)} back</span></span>
            </li>
          ))}
        </ul>
      </section>

      <p className="s-fine">What is kept: a random number for each browser and the days it opened the site (deleted once not seen for
        90 days), and for each visit the steps and times above (deleted after 45 days). Never the item, the modifiers or an address.</p>
    </>
  );
}
