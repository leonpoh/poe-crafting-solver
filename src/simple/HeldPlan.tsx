// While the craft is still being worked out, its steps are held back (the maintainer's call, 2026-12-11): the first
// plan the search finds can cost far more than the one it ends on (the Caster wand example drew 8.5 div at 6 s and
// 3.3 div at 17 s), and a player who saw steps followed them. The best price so far stays on screen, beside the
// progress bar; the steps show when the search ends, or when the player presses Stop to use the plan as it stands.
//
// A big craft's bar can stand on one number for minutes (a 6-mod Vaal Greaves sat at 85%, 94% and 56% for 70 to 80
// seconds each, 2026-12-16), and a still page reads as a crashed one. So the card moves the whole time the computer
// works (the maintainer's pick, design C, 2026-12-16): a spinning ring, a clock, the step it is on, and a plain "don't
// refresh or close this tab". "Reduce motion" turns the spin into a slow pulse (held.css).
import { useEffect, useState } from 'react';
import type { Msg } from '../lib/i18n.ts';
import { useI18n } from './I18n.tsx';
import { barPercent, elapsedText } from './parallel.ts';
import { SoundToggle } from './SoundToggle.tsx';
import { clock } from './doneSound.ts';

/** The "calculating" ring: an outer arc, an inner one turning the other way, and the hourglass turning over. */
export function Calculating({ size = 96 }: { size?: number }) {
  return (
    <span className="s-calc" style={{ width: size, height: size }} aria-hidden="true">
      <svg className="s-calc-ring" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r="44" className="s-calc-track" />
        <circle cx="48" cy="48" r="44" className="s-calc-arc" strokeDasharray="70 207" />
      </svg>
      <svg className="s-calc-ring2" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r="34" className="s-calc-arc2" strokeDasharray="30 184" />
      </svg>
      <svg className="s-calc-glass" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9" />
      </svg>
    </span>
  );
}

/** How long the search has run, as text, ticking each second. The page's own clock: the solver sends nothing for it. */
export function useElapsed(since: number): string {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const id = setInterval(() => setNow(clock.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return elapsedText(now - since);
}

/** The search's progress bar, with how long it has run and what it is doing in words: by the Find button and the price.
 *  The clock comes first: the words are cut to two lines by the Find button. */
export function SearchBar({ fraction, words, since }: { fraction: number; words: readonly Msg[]; since: number }) {
  const T = useI18n();
  const pct = barPercent(fraction);
  const time = useElapsed(since);
  return (
    <div className="s-progress s-held-bar">
      <div className="s-bar s-bar-live" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={T.t('held.calc')}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <span className="s-muted">{[T.t('run.elapsed', { time }), ...words.map((m) => T.say(m))].join(' · ')}</span>
    </div>
  );
}

/** Where the steps go, while the search that decides them still runs. */
export function HeldSteps({ fraction, count, now, since, usual, onStop, sound }: {
  fraction: number;
  /** How many steps are done, of how many (`run.steps`); none for a craft of one step. */
  count: Msg | null;
  /** The step being worked on, in words: its plan, the step, and what it is weighing. */
  now: readonly Msg[];
  /** When the search started (`clock.now()`, doneSound.ts). */
  since: number;
  /** How long a craft this size usually takes (`run.time.*`), when the page can say. */
  usual: string | null;
  onStop: () => void;
  /** The chime's on/off button (left out in the overlay, which has none). */
  sound: boolean;
}) {
  const T = useI18n();
  const { t } = T;
  const pct = barPercent(fraction);
  const time = useElapsed(since);
  return (
    <section className="s-card s-held" aria-labelledby="s-held-title">
      <Calculating />
      <h3 id="s-held-title">{t('held.calc')}<span className="s-calc-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></h3>
      {now.length > 0 && <p className="s-held-now">{t('held.now', { what: now.map((m) => T.say(m)).join(' · ') })}</p>}
      <div className="s-progress s-held-bar" aria-live="off">
        <div className="s-bar s-bar-live" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('held.calc')}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <span className="s-muted">
          {count && `${T.say(count)} · `}{t('run.elapsed', { time })}{usual && ` · ${t('run.usual', { time: t(usual) })}`}
        </span>
      </div>
      <div className="s-held-keep" role="note">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" />
        </svg>
        <div>
          <b>{t('held.keepTitle')}</b>
          <span>{t('held.keepBody')}</span>
        </div>
      </div>
      {sound && <p className="s-fine s-held-sound">{t('held.sound')} <SoundToggle /></p>}
      <p className="s-fine">{t('held.hurry')} <button type="button" className="s-link" onClick={onStop}>{t('held.stop')}</button></p>
      <p className="s-fine"><b>{t('held.title')}</b> {t('held.body')}</p>
    </section>
  );
}
