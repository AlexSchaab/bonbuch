// Minimales ZIP ohne Kompression (JPEGs sind schon komprimiert). readZip liest nur solche Dateien.
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const UTF8 = 0x0800;
const DATE = (1 << 5) | 1; // 1.1.1980, der eigentliche Zeitstempel steht in belege.json

/** @param {{name: string, bytes: Uint8Array}[]} files */
export function createZip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const n = new TextEncoder().encode(name);
    const common = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, UTF8], [4, 0], [6, 0], [8, DATE]].forEach(([p, v]) => common.setUint16(p, v, true));
    common.setUint32(10, crc32(bytes), true);
    common.setUint32(14, bytes.length, true);
    common.setUint32(18, bytes.length, true);
    common.setUint16(22, n.length, true);
    const shared = new Uint8Array(common.buffer);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), shared, n, bytes);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, offset, true);
    directory.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), shared, new Uint8Array(tail.buffer), n);
    offset += 30 + n.length + bytes.length;
  }
  const size = directory.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end.buffer], { type: 'application/zip' });
}

/** @returns {Map<string, Uint8Array>} */
export function readZip(buffer) {
  const view = new DataView(buffer);
  const files = new Map();
  let p = 0;
  while (p + 30 <= buffer.byteLength && view.getUint32(p, true) === 0x04034b50) {
    if (view.getUint16(p + 8, true) !== 0) throw new Error('Diese ZIP-Datei stammt nicht aus dieser App.');
    const size = view.getUint32(p + 18, true);
    const nameLength = view.getUint16(p + 26, true);
    const start = p + 30 + nameLength + view.getUint16(p + 28, true);
    const bytes = new Uint8Array(buffer, start, size);
    if (crc32(bytes) !== view.getUint32(p + 14, true)) throw new Error('Die Sicherung ist beschädigt.');
    files.set(new TextDecoder().decode(new Uint8Array(buffer, p + 30, nameLength)), bytes);
    p = start + size;
  }
  return files;
}
