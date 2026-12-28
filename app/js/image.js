// width: Mindestbreite des Papiers in Pixeln, damit auch lange, schmale Bons lesbar bleiben.
export const QUALITIES = {
  klein: { label: 'Klein', edge: 1200, width: 550, quality: 0.4 },
  standard: { label: 'Standard', edge: 1600, width: 700, quality: 0.5 },
  gut: { label: 'Gut', edge: 2200, width: 950, quality: 0.65 },
};
const MAX_PIXELS = 12e6; // Safari auf dem iPhone erlaubt höchstens 16,7 Mio. Pixel je Canvas.

const context = (canvas) => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  return ctx;
};
const newCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });

function draw(source, scale, box = { x: 0, y: 0, width: source.width, height: source.height }) {
  const canvas = newCanvas(box.width * scale, box.height * scale);
  const ctx = context(canvas);
  ctx.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

function rotate(canvas, turn) {
  if (!turn) return canvas;
  const turned = turn === 180 ? newCanvas(canvas.width, canvas.height) : newCanvas(canvas.height, canvas.width);
  const ctx = context(turned);
  ctx.translate(turned.width / 2, turned.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return turned;
}

const toJpeg = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht gespeichert werden.'))), 'image/jpeg', quality);
});

export const loadImage = (blob) => createImageBitmap(blob, { imageOrientation: 'from-image' });

/** Volles Foto für eine Fehlermeldung. Neu kodiert, also ohne Standort und andere Metadaten. */
export const fullImage = (bitmap) => toJpeg(draw(bitmap, Math.min(1, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)))).canvas, 0.88);

/**
 * Sucht das Papier und liefert dessen Rahmen, dazu je Zeile den linken und rechten Rand (spans),
 * damit ocrImage Tisch oder Tischdecke daneben ausblenden kann.
 * Maß ist der schwächste Farbkanal: Papier ist in allen Farben hell, sonniges Holz nicht in Blau.
 * Mehrere große helle Flächen werden zusammengefasst, damit ein Knick oder Schatten nichts abschneidet.
 * Ohne klaren Unterschied bleibt das ganze Bild.
 */
export function findPaper(bitmap) {
  const all = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
  const { canvas, ctx } = draw(bitmap, Math.min(1, 300 / Math.max(bitmap.width, bitmap.height)));
  const { width: w, height: h } = canvas;
  const px = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  const histogram = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    histogram[gray[i]]++;
  }
  // Otsu: Schwelle, die helle und dunkle Pixel am besten trennt.
  const total = histogram.reduce((s, n, v) => s + n * v, 0);
  let best = { score: 0, limit: 0, contrast: 0 };
  for (let t = 0, n = 0, sum = 0; t < 255; t++) {
    n += histogram[t];
    sum += t * histogram[t];
    if (!n || n === gray.length) continue;
    const contrast = (total - sum) / (gray.length - n) - sum / n;
    const score = n * (gray.length - n) * contrast ** 2;
    if (score > best.score) best = { score, limit: t, contrast };
  }
  if (best.contrast < 45) return all;

  const seen = new Uint8Array(w * h);
  const areas = [];
  for (let start = 0; start < gray.length; start++) {
    if (seen[start] || gray[start] <= best.limit) continue;
    const stack = [start];
    const area = { n: 0, l: w, t: h, r: 0, b: 0, spans: new Map() };
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      area.n++;
      area.l = Math.min(area.l, x); area.r = Math.max(area.r, x);
      area.t = Math.min(area.t, y); area.b = Math.max(area.b, y);
      const span = area.spans.get(y);
      if (span) { span[0] = Math.min(span[0], x); span[1] = Math.max(span[1], x); } else area.spans.set(y, [x, x]);
      for (const [ok, j] of [[x > 0, i - 1], [x < w - 1, i + 1], [y > 0, i - w], [y < h - 1, i + w]]) {
        if (ok && !seen[j] && gray[j] > best.limit) { seen[j] = 1; stack.push(j); }
      }
    }
    areas.push(area);
  }
  const largest = Math.max(...areas.map((a) => a.n));
  const paper = areas.filter((a) => a.n >= largest * 0.15);
  const [left, top] = [Math.min(...paper.map((a) => a.l)), Math.min(...paper.map((a) => a.t))];
  const [right, bottom] = [Math.max(...paper.map((a) => a.r)), Math.max(...paper.map((a) => a.b))];
  if ((right - left) * (bottom - top) < gray.length * 0.04) return all;
  const k = bitmap.width / w;
  const margin = 3;
  const x = Math.max(0, left - margin) * k;
  const y = Math.max(0, top - margin) * k;
  const spans = [];
  for (let row = top; row <= bottom; row++) {
    const found = paper.map((a) => a.spans.get(row)).filter(Boolean);
    if (found.length) spans.push([row * k, Math.min(...found.map((s) => s[0])) * k, (Math.max(...found.map((s) => s[1])) + 1) * k]);
  }
  return {
    x, y, width: Math.min(bitmap.width, (right + 1 + margin) * k) - x, height: Math.min(bitmap.height, (bottom + 1 + margin) * k) - y, spans, step: k,
  };
}

/** Kleines Farbbild fürs Archiv. JPEG, weil Safari aus dem Canvas kein WebP erzeugt. */
export async function archiveImage(bitmap, preset, box, turn = 0) {
  const { edge, width, quality } = QUALITIES[preset];
  const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
  return toJpeg(rotate(draw(bitmap, Math.min(1, Math.max(edge / long, width / short)), box).canvas, turn), quality);
}

/** Graubild für die Texterkennung in voller Auflösung; Schatten und Papierton werden herausgerechnet. */
export function ocrImage(bitmap, box, turn = 0) {
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (box.width * box.height)));
  const paper = draw(bitmap, scale, box);
  if (box.spans) {
    // Alles neben dem Papier wird hell, sonst liest die Texterkennung Holzmaserung als Buchstaben.
    paper.ctx.fillStyle = '#ddd';
    const row = Math.ceil(box.step * scale) + 1;
    for (const [y, from, to] of box.spans) {
      const top = Math.floor((y - box.y) * scale);
      paper.ctx.fillRect(0, top, (from - box.x) * scale, row);
      paper.ctx.fillRect((to - box.x) * scale, top, paper.canvas.width, row);
    }
    const [first, last] = [box.spans[0][0], box.spans.at(-1)[0] + box.step];
    paper.ctx.fillRect(0, 0, paper.canvas.width, (first - box.y) * scale);
    paper.ctx.fillRect(0, (last - box.y) * scale, paper.canvas.width, paper.canvas.height);
  }
  const canvas = rotate(paper.canvas, turn);
  const ctx = context(canvas);
  const { width, height } = canvas;
  // Stark verkleinert und wieder vergrößert ergibt das den Hintergrund ohne Schrift.
  const small = draw(canvas, 48 / Math.max(width, height)).canvas;
  const back = newCanvas(width, height);
  const backCtx = context(back);
  backCtx.drawImage(small, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const px = image.data;
  const bg = backCtx.getImageData(0, 0, width, height).data;
  const gray = (d, i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  for (let i = 0; i < px.length; i += 4) {
    px[i] = px[i + 1] = px[i + 2] = Math.min(255, (gray(px, i) / Math.max(40, gray(bg, i))) * 235);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Teilt lange Bons in drei überlappende Abschnitte, die einzeln zuverlässiger gelesen werden.
 * Geschnitten wird in der hellsten Pixelzeile der Umgebung, also möglichst zwischen zwei Textzeilen.
 * Vergrößert wird nur, wenn die Schrift sehr klein ist, sonst verstärkt das bloß Unschärfe.
 */
export function sections(canvas) {
  const { width, height } = canvas;
  if (height < width * 2) return [canvas];
  const zoom = width < 600 ? 2 : 1;
  const reach = Math.round(height * 0.012);
  const ctx = context(canvas);
  const lightestRow = (y) => {
    const top = Math.max(0, Math.round(y) - reach);
    const rows = Math.min(height - top, reach * 2);
    const px = ctx.getImageData(0, top, width, rows).data;
    let best = { sum: -1, row: 0 };
    for (let row = 0; row < rows; row++) {
      let sum = 0;
      for (let x = 0; x < width; x++) sum += px[(row * width + x) * 4];
      if (sum > best.sum) best = { sum, row };
    }
    return top + best.row;
  };
  return [0, 1, 2].map((i) => {
    const top = i === 0 ? 0 : lightestRow(height * (i / 3 - 0.04));
    const bottom = i === 2 ? height : lightestRow(height * ((i + 1) / 3 + 0.04));
    return draw(canvas, zoom, { x: 0, y: top, width, height: bottom - top }).canvas;
  });
}

export async function sha256(blob) {
  if (!crypto.subtle) return null; // nur mit HTTPS oder localhost verfügbar
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
