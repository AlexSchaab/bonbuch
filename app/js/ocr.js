// Texterkennung mit tesseract.js. Alle Dateien kommen aus app/vendor, Bilder verlassen das Gerät nie.
const base = new URL('../vendor/', import.meta.url);
let worker;
let onProgress = () => {};

async function start() {
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('tesseract.min.js', base).href;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('Texterkennung ist nicht installiert.')); };
    document.head.append(s);
  });
  return globalThis.Tesseract.createWorker('deu', 1, {
    workerPath: new URL('worker.min.js', base).href,
    corePath: new URL('core', base).href,
    langPath: base.href.replace(/\/$/, ''),
    workerBlobURL: false,
    logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
}

async function read(canvas, progress) {
  worker ??= start();
  try {
    const w = await worker;
    onProgress = progress;
    const { text, confidence } = (await w.recognize(canvas)).data;
    return { text, confidence };
  } catch (e) {
    worker = undefined;
    throw e instanceof Error ? e : new Error(String(e));
  }
}

const SURE = 60; // darunter steht das Foto meist quer oder auf dem Kopf

/** @param {(turn: number) => HTMLCanvasElement} render liefert das Bild, um turn Grad gedreht */
export async function recognize(render, progress) {
  let best = { ...await read(render(0), (p) => progress(p, 0)), turn: 0 };
  for (const turn of [90, 270, 180]) {
    if (best.confidence >= SURE) break;
    progress(0, turn);
    const next = await read(render(turn), (p) => progress(p, turn));
    if (next.confidence > best.confidence) best = { ...next, turn };
  }
  return best;
}
