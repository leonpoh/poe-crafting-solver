// Where visitors leave before they craft, on the owner's page (the maintainer's call, 2026-12-23): how far each visit
// got, whether waiting drives players away, what went wrong before they left, what those who come back had done on their
// first day, and where visits came from. The server's numbers (server/visitSteps.mjs), drawn as they are.
import type { ReactNode } from 'react';

interface Totals { readonly reached: readonly number[]; readonly searches: number; readonly leftWaiting: number }
interface Group { readonly key: string; readonly visits: number; readonly plans: number }
export interface StepsReport extends Totals {
  readonly before: Totals;
  readonly leftAfter: readonly (number | null)[];
  readonly waits: readonly { readonly searches: number; readonly left: number }[];
  readonly problems: readonly { readonly key: string; readonly visits: number; readonly left: number }[];
  readonly back: readonly { readonly browsers: number; readonly back: number }[];
  readonly sources: readonly Group[];
  readonly devices: readonly Group[];
}

const n = (x: number): string => x.toLocaleString('en-US');
const pct = (x: number): string => `${Math.round(x * 100)}%`;
/** Too few to compare a week with: a share of a handful swings on one visit. */
const ENOUGH = 20;

/** Seconds as words: `14 s`, `1 min 10 s`, `2 h 5 min`. */
export function lasted(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(s / 3600)} h${Math.floor(s / 60) % 60 ? ` ${Math.floor(s / 60) % 60} min` : ''}`;
}

const STEPS = ['Opened the planner', 'Started filling in the form', 'Added a modifier they want', 'Pressed “Find the cheapest way”', 'Saw their plan', 'Went on to the second step'];
const WAITS = ['Under 10 seconds', '10 to 60 seconds', '1 to 5 minutes', 'Over 5 minutes'];
const BACK = ['Only looked', 'Filled in the form, no plan', 'Saw a plan', 'Followed the steps'];
const PROBLEMS: Readonly<Record<string, string>> = {
  nomod: 'Modifier search found nothing', unread: 'A pasted line could not be read', refused: 'A pasted item can’t be crafted (Corrupted, Unique…)', stop: 'Pressed Stop on the search', failed: 'The search failed',
};
const SOURCES: Readonly<Record<string, string>> = {
  google: 'Google', direct: 'Typed, bookmarked or an app', reddit: 'Reddit', youtube: 'YouTube', discord: 'Discord', own: 'Our other pages', other: 'Other sites',
};
const DEVICES: Readonly<Record<string, string>> = { computer: 'Computer', phone: 'Phone' };

const share = (part: number, of: number): number | null => (of > 0 ? part / of : null);
const Meter = ({ of }: { of: number | null }) => <span className="vz-meter" aria-hidden="true"><i style={{ width: `${(of ?? 0) * 100}%` }} /></span>;

function Tile({ title, part, of, what, was, main }: {
  title: string; part: number; of: number; what: string; was: readonly [number, number]; main?: boolean;
}) {
  const x = share(part, of);
  return (
    <div className={`vz-tile${main ? ' vz-tile-main' : ''}`}>
      <span>{title}</span>
      <strong>{x === null ? '–' : pct(x)}</strong>
      <span>{n(part)} of {n(of)} {what}{was[1] >= ENOUGH ? ` · was ${pct(was[0] / was[1])}` : ''}</span>
    </div>
  );
}

/** A table whose shares are also drawn as bars: `[name, count, share]`. */
function Shares({ label, head, rows }: { label: string; head: readonly [string, string, string]; rows: readonly (readonly [string, number, number | null])[] }) {
  return (
    <div className="vz-scroll">
      <table className="vz-table vz-steps-table" aria-label={label}>
        <thead><tr><th scope="col">{head[0]}</th><th scope="col">{head[1]}</th><td className="vz-cell" /><th scope="col">{head[2]}</th></tr></thead>
        <tbody>
          {rows.map(([name, count, x]) => (
            <tr key={name}><th scope="row">{name}</th><td>{n(count)}</td><td className="vz-cell"><Meter of={x} /></td><td>{x === null ? '–' : pct(x)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StepsView({ r, children }: { r: StepsReport; children?: ReactNode }) {
  const at = (i: number): number => r.reached[i] ?? 0;
  const was = (i: number): number => r.before.reached[i] ?? 0;
  const lost = STEPS.map((_, i) => (i < STEPS.length - 1 ? at(i) - at(i + 1) : 0));
  const worst = Math.max(...lost);
  return (
    <>
      <section className="vz-tiles" aria-label="Where visitors leave: headline numbers">
        <Tile main title="Left before seeing a plan" part={at(0) - at(4)} of={at(0)} what="visits" was={[was(0) - was(4), was(0)]} />
        <Tile title="Left while waiting" part={r.leftWaiting} of={r.searches} what="searches" was={[r.before.leftWaiting, r.before.searches]} />
        <Tile title="Followed the steps" part={at(5)} of={at(4)} what="who saw a plan" was={[was(5), was(4)]} />
      </section>

      <section className="s-card vz-card">
        <h2>How far each visit got</h2>
        <p className="s-muted">Visits that began on the planner. Someone who opens a craft from a link sees a plan at once, so they are left out
          here. A page closed within 3 seconds is not counted. {worst > 0 && 'The darker row is where most people leave.'}</p>
        <ol className="vz-steps">
          {STEPS.map((name, i) => {
            const after = r.leftAfter[i];
            return (
              <li key={name} className={worst > 0 && lost.indexOf(worst) === i ? 'vz-worst' : undefined}>
                <span>{name}</span>
                <Meter of={share(at(i), at(0))} />
                <b>{n(at(i))}</b>
                {i === STEPS.length - 1 ? <span className="s-muted">These followed the craft</span> : (
                  <span className="vz-lost"><b>{n(lost[i]!)} left here</b>{at(i) > 0 && ` (${pct(lost[i]! / at(i))})`}
                    {after !== null && after !== undefined && <small>typically after {lasted(after)}</small>}</span>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="vz-two">
        <section className="s-card vz-card">
          <h2>Does waiting drive people away?</h2>
          <Shares label="Waiting" head={['Search took, or had run', 'Searches', 'Left waiting']}
            rows={r.waits.map((w, i) => [WAITS[i] ?? '', w.searches, share(w.left, w.searches)])} />
        </section>
        <section className="s-card vz-card">
          <h2>What went wrong before they left</h2>
          <Shares label="What went wrong" head={['What went wrong', 'Visits', 'Left without a plan']}
            rows={r.problems.map((p) => [PROBLEMS[p.key] ?? p.key, p.visits, share(p.left, p.visits)])} />
        </section>
      </div>
      {children}

      <section className="s-card vz-card">
        <h2>What brings people back?</h2>
        <p className="s-muted">New browsers of the last five weeks, grouped by the furthest they got on their first day. One counts once 7 days have
          passed, so this fills in a week after these numbers began.</p>
        <Shares label="What brings people back" head={['On their first day they…', 'Browsers', 'Back within 7 days']}
          rows={r.back.map((b, i) => [BACK[i] ?? '', b.browsers, share(b.back, b.browsers)])} />
      </section>

      <div className="vz-two">
        <section className="s-card vz-card">
          <h2>Where they came from</h2>
          {r.sources.length === 0 ? <p className="s-muted">No visits yet.</p> : (
            <Shares label="Where they came from" head={['Came from', 'Visits', 'Saw a plan']}
              rows={r.sources.map((g) => [SOURCES[g.key] ?? g.key, g.visits, share(g.plans, g.visits)])} />
          )}
        </section>
        <section className="s-card vz-card">
          <h2>Computer or phone</h2>
          <Shares label="Computer or phone" head={['Device', 'Visits', 'Saw a plan']}
            rows={r.devices.map((g) => [DEVICES[g.key] ?? g.key, g.visits, share(g.plans, g.visits)])} />
        </section>
      </div>
    </>
  );
}
