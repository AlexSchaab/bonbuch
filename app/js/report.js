import { VERSION } from './version.js';

// „Erkennung melden“: Foto, erkannter Text, erkannte und richtige Werte als zwei Dateien
// fürs Teilen-Menü. Die App selbst sendet nichts; wohin es geht, wählt die Person.

export function buildReport({ receipt, corrected, photo, photoIsOriginal, note = '' }) {
  const name = `bonbuch-${receipt.id.slice(0, 8)}`;
  const details = {
    app: VERSION,
    geraet: navigator.userAgent,
    anzeige: `${globalThis.innerWidth} × ${globalThis.innerHeight} von ${globalThis.screen?.height}`,
    foto: photo ? (photoIsOriginal ? 'volle Aufnahme' : 'verkleinertes Archivbild') : 'keins',
    aufnahme: receipt.scan ?? null,
    richtig: corrected,
    bemerkung: note,
  };
  const text = `Bonbuch: Erkennung melden\n\n${JSON.stringify(details, null, 1)}\n\n--- Erkannter Text ---\n${receipt.text || '(leer)'}\n`;
  const files = [new File([text], `${name}.txt`, { type: 'text/plain' })];
  if (photo) files.unshift(new File([photo], `${name}.jpg`, { type: 'image/jpeg' }));
  return files;
}

/** Muss direkt aus dem Tippen heraus aufgerufen werden, sonst verweigert der Browser das Teilen. */
export async function shareReport(files, download) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: 'Bonbuch: Erkennung melden' });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
      console.error(e);
    }
  }
  for (const f of files) download(f, f.name);
  return 'downloaded';
}
