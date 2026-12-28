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

async function read(canvas, progress, mode = '6') {
  worker ??= start();
  try {
    const w = await worker;
    onProgress = progress;
    await w.setParameters({ tessedit_pageseg_mode: mode });
    const { text, confidence } = (await w.recognize(canvas)).data;
    return { text, confidence };
  } catch (e) {
    worker = undefined;
    throw e instanceof Error ? e : new Error(String(e));
  }
}

/** Liest die Abschnitte eines Bons von oben nach unten und meldet den Fortschritt über alle hinweg. */
async function readAll(parts, progress, mode) {
  const texts = [];
  let confidence = 0;
  for (const [i, part] of parts.entries()) {
    const result = await read(part, (p) => progress((i + p) / parts.length), mode);
    texts.push(result.text);
    confidence += result.confidence / parts.length;
  }
  return { text: texts.join('\n'), confidence };
}

const SURE = 60; // darunter steht das Foto meist quer oder auf dem Kopf

/** @param {(turn: number) => HTMLCanvasElement[]} render liefert die Abschnitte, um turn Grad gedreht */
export async function recognize(render, progress) {
  let best = { ...await readAll(render(0), (p) => progress(p, 0)), turn: 0 };
  for (const turn of [90, 270, 180]) {
    if (best.confidence >= SURE) break;
    progress(0, turn);
    const next = await readAll(render(turn), (p) => progress(p, turn));
    if (next.confidence > best.confidence) best = { ...next, turn };
  }
  return best;
}

/** Zweite Lesung mit anderer Zeilensuche. Sie macht andere Fehler und deckt so die der ersten auf. */
export const readAgain = (parts, progress) => readAll(parts, progress, '4');
