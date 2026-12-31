// The speaker button by the progress bar: the chime when the craft is worked out (doneSound.ts), on or off.
import { useState } from 'react';
import { useI18n } from './I18n.tsx';
import { setSoundOn, soundOn } from './doneSound.ts';

export function SoundToggle() {
  const T = useI18n();
  const [on, setOn] = useState(soundOn);
  const label = T.t(on ? 'sound.on' : 'sound.off');
  return (
    <button type="button" className="s-sound" aria-pressed={on} aria-label={label} title={label}
      onClick={() => { setSoundOn(!on); setOn(!on); }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {on ? <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></> : <path d="m16 9 6 6M22 9l-6 6" />}
      </svg>
    </button>
  );
}
