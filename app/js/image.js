export const QUALITIES = {
  klein: { label: 'Klein', edge: 1200, quality: 0.4 },
  standard: { label: 'Standard', edge: 1600, quality: 0.5 },
  gut: { label: 'Gut', edge: 2200, quality: 0.65 },
};
const OCR_EDGE = 2600;

function draw(source, edge) {
  const scale = Math.min(1, edge / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht gespeichert werden.'))), type, quality);
});

export const loadImage = (blob) => createImageBitmap(blob, { imageOrientation: 'from-image' });

/** Kleines Farbbild fürs Archiv. JPEG, weil Safari aus dem Canvas kein WebP erzeugt. */
export async function archiveImage(bitmap, preset) {
  const { edge, quality } = QUALITIES[preset];
  return toBlob(draw(bitmap, edge).canvas, 'image/jpeg', quality);
}

/** Großes Graubild für die Texterkennung; Schatten und Papierton werden herausgerechnet. */
export function ocrImage(bitmap) {
  const { canvas, ctx } = draw(bitmap, OCR_EDGE);
  const { width, height } = canvas;
  // Stark verkleinert und wieder vergrößert ergibt das den Hintergrund ohne Schrift.
  const small = draw(canvas, 48).canvas;
  const back = document.createElement('canvas');
  back.width = width;
  back.height = height;
  const backCtx = back.getContext('2d', { willReadFrequently: true });
  backCtx.imageSmoothingQuality = 'high';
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

export async function sha256(blob) {
  if (!crypto.subtle) return null; // nur mit HTTPS oder localhost verfügbar
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
