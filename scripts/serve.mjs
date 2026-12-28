// Kleiner statischer Server. Standard: nur dieser Rechner. --lan: auch im WLAN erreichbar.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const root = fileURLToPath(new URL('../app', import.meta.url));
const lan = process.argv.includes('--lan');
const port = Number(process.env.PORT ?? 8765);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.gz': 'application/octet-stream',
};

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = resolve(root, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    if (!file.startsWith(root + sep)) throw new Error('außerhalb von app/');
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('Nicht gefunden');
  }
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`http://localhost:${port}`);
  if (!lan) return;
  for (const i of Object.values(networkInterfaces()).flat()) {
    if (i.family === 'IPv4' && !i.internal) console.log(`http://${i.address}:${port}  (ohne HTTPS: nur Foto-Aufnahme, keine Live-Kamera, nicht offline)`);
  }
});
