// Kopiert die Texterkennung aus node_modules nach app/vendor, damit die App sie
// selbst ausliefert und zur Laufzeit nichts aus dem Internet lädt.
import { cp, mkdir, readdir, rm } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const from = (p) => new URL(`node_modules/${p}`, root);
const to = (p) => new URL(`app/vendor/${p}`, root);

await rm(to(''), { recursive: true, force: true });
await mkdir(to('core/'), { recursive: true });
await cp(from('tesseract.js/dist/tesseract.min.js'), to('tesseract.min.js'));
await cp(from('tesseract.js/dist/worker.min.js'), to('worker.min.js'));
// Welche Variante geladen wird, entscheidet tesseract.js je nach Gerät.
for (const f of await readdir(from('tesseract.js-core/'))) {
  if (f.endsWith('lstm.wasm.js')) await cp(from(`tesseract.js-core/${f}`), to(`core/${f}`));
}
await cp(from('@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz'), to('deu.traineddata.gz'));
console.log('Texterkennung liegt in app/vendor.');
