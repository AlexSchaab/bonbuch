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

export async function recognize(canvas, progress) {
  worker ??= start();
  try {
    const w = await worker;
    onProgress = progress;
    return (await w.recognize(canvas)).data.text;
  } catch (e) {
    worker = undefined;
    throw e instanceof Error ? e : new Error(String(e));
  }
}
