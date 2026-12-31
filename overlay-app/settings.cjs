// The settings window: record a key by pressing it, then save (the main process checks and re-arms the keys).
'use strict';

const DEFAULTS = { checkKey: 'Alt+S', toggleKey: 'CommandOrControl+Shift+O', gameTitle: 'Path of Exile 2' };
const keys = { checkKey: '', toggleKey: '' };
const label = (a) => String(a).replace('CommandOrControl', 'Ctrl');
const say = (text, kind) => { const p = document.getElementById('say'); p.textContent = text; p.className = kind || ''; };

function fill(s) {
  for (const id of ['checkKey', 'toggleKey']) { keys[id] = s[id]; document.getElementById(id).value = label(s[id]); }
  document.getElementById('gameTitle').value = s.gameTitle;
}

for (const id of ['checkKey', 'toggleKey']) {
  const box = document.getElementById(id);
  box.addEventListener('keydown', async (e) => {
    if (['Control', 'Alt', 'Shift', 'Meta', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    const accel = await window.overlaySettings.shortcutOf({ code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey });
    if (!accel) { say('Use Ctrl or Alt with a letter or a number, or an F key.', 'bad'); return; }
    keys[id] = accel; box.value = label(accel); say('');
  });
}

document.getElementById('save').addEventListener('click', async () => {
  const r = await window.overlaySettings.save({ ...keys, gameTitle: document.getElementById('gameTitle').value });
  if (r && r.ok) { fill(r.settings); say('Saved.', 'ok'); } else say((r && r.why) || 'Could not save.', 'bad');
});
document.getElementById('reset').addEventListener('click', () => { fill(DEFAULTS); say('Press Save to keep the defaults.'); });

window.overlaySettings.read().then(fill);
