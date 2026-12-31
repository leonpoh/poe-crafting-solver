// The Crafting tips page (`#tips`): one card per orb, omen, essence and rule, a search box and a button per topic
// (tips.ts, data/simple/tips.json). Mockup approved 2026-12-05 (/mnt/project-files/crafting-library/).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from './I18n.tsx';
import { TIPS, TOPICS, findTips, topicCounts } from './tips.ts';

export function TipsView({ open }: { open: boolean }) {
  const T = useI18n();
  const { t } = T;
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (open) title.current?.focus(); }, [open]);
  const counts = useMemo(() => topicCounts(TIPS), []);
  const shown = useMemo(() => findTips(TIPS, query, topic), [query, topic]);
  const topicName = (id: string): string => TOPICS.find((x) => x.id === id)?.label ?? id;
  const english = T.lang !== 'en';
  // Nothing but the frame while closed: the tips are English in every language, and the planner's page holds none.
  if (!open) return <section className="s-tips" hidden aria-labelledby="tips-title" />;

  return (
    <section className="s-tips" hidden={!open} aria-labelledby="tips-title">
      <h1 id="tips-title" ref={title} tabIndex={-1}>{t('tips.title')}</h1>
      <p className="s-muted">{t('tips.lede')}</p>
      {english && <p className="s-fine">{t('tips.english')}</p>}
      <label className="s-tips-label" htmlFor="tips-q">{t('tips.search')}</label>
      <input id="tips-q" className="s-tips-q" type="search" value={query} placeholder={t('tips.hint')}
        onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <div className="s-tips-topics" role="group" aria-label={t('tips.topics')}>
        <button type="button" aria-pressed={topic === ''} className={topic === '' ? 'on' : ''} onClick={() => setTopic('')}>
          {t('tips.all')} <span className="s-tips-n">{TIPS.length}</span>
        </button>
        {TOPICS.map((x) => (
          <button key={x.id} type="button" aria-pressed={topic === x.id} className={topic === x.id ? 'on' : ''} onClick={() => setTopic(topic === x.id ? '' : x.id)}>
            {x.label} <span className="s-tips-n">{counts.get(x.id) ?? 0}</span>
          </button>
        ))}
      </div>
      <p className="s-fine" role="status">{t('tips.shown', { shown: shown.length, total: TIPS.length })}</p>
      {shown.length === 0 ? (
        <div className="s-tips-none">
          <p>{t('tips.none')}</p>
          <button type="button" className="s-secondary" onClick={() => { setQuery(''); setTopic(''); }}>{t('tips.clear')}</button>
        </div>
      ) : (
        <div className="s-tips-grid">
          {shown.map((tip) => (
            <article key={tip.id} className="s-tip" id={`tip-${tip.id}`} aria-labelledby={`tip-h-${tip.id}`}>
              <h2 id={`tip-h-${tip.id}`}>{tip.title}</h2>
              <p className="s-tip-topic">{topicName(tip.topic)}</p>
              <p>{tip.body}</p>
              {tip.note && <p className="s-tip-note">{tip.note}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
