// The site's own "Reduce motion" switch, beside the system's setting (which many Windows players never set): on, the
// page's effects stop (polish.css, `.s-calm`). Kept in this browser.
import { useEffect, useState } from 'react';
import { useI18n } from './I18n.tsx';

const KEY = 'simple-calm';
const read = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Whether the page should keep still: the site's switch or the system's setting. */
export const calm = (): boolean => document.documentElement.classList.contains('s-calm')
  || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

export function CalmSwitch() {
  const { t } = useI18n();
  const [on, setOn] = useState(read);
  useEffect(() => {
    document.documentElement.classList.toggle('s-calm', on);
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked: kept for this visit only */ }
  }, [on]);
  return (
    <button type="button" className="s-calm-toggle" aria-pressed={on} onClick={() => setOn(!on)}>
      {t(on ? 'calm.on' : 'calm.off')}
    </button>
  );
}
