// Sucht nach einer neuen Version und startet die App dann neu, aber nie mitten in der Arbeit.
import { VERSION } from './version.js';

const EVERY = 15 * 60_000;
const NOTICE = 3000; // so lange steht der Hinweis vor dem Neustart
const RETRY = 10 * 60_000;

/**
 * isIdle: true, wenn nichts Ungespeichertes offen ist und nichts läuft.
 * notify: zeigt einen kurzen Text. beforeRestart: merkt sich die Ansicht.
 */
export function watchUpdates({ isIdle, notify, beforeRestart }, current = VERSION) {
  let next = null;
  let told = false;
  let restarting = false;

  // Liefert der Server kurz nach dem Hochladen noch alte Dateien, soll die App nicht dauernd neu starten.
  const last = JSON.parse(sessionStorage.getItem('update') ?? 'null');
  if (last && last.version === current && !last.done) {
    sessionStorage.setItem('update', JSON.stringify({ ...last, done: true }));
    notify('Bonbuch ist jetzt auf dem neuesten Stand.');
  }
  const triedJustNow = () => last?.version === next && last.version !== current && Date.now() - last.at < RETRY;

  function tryRestart() {
    if (!next || restarting || triedJustNow()) return;
    if (!isIdle()) {
      if (!told) notify('Neue Version da. Bonbuch startet neu, sobald du hier fertig bist.');
      told = true;
      return;
    }
    restarting = true;
    notify('Neue Version da. Bonbuch startet neu.');
    setTimeout(() => {
      restarting = false;
      if (!isIdle()) return;
      beforeRestart();
      sessionStorage.setItem('update', JSON.stringify({ version: next, at: Date.now() }));
      location.reload();
    }, NOTICE);
  }

  async function check() {
    if (document.hidden) return;
    try {
      const res = await fetch('version.txt', { cache: 'no-store' });
      const found = res.ok ? (await res.text()).trim() : '';
      next = /^[\w.-]{5,40}$/.test(found) && found !== current ? found : null;
    } catch { /* offline: beim nächsten Mal */ }
    tryRestart();
  }

  document.addEventListener('visibilitychange', check);
  setInterval(check, EVERY);
  setInterval(tryRestart, 1000);
  return check();
}
