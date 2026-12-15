// Быстрая проверка сборки: раздаём dist/ и проверяем ключевые URL.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const ROOT = new URL('./dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const data = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('nf');
  }
});

await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
let failed = 0;
for (const path of ['/', '/manifest.json', '/sw.js', '/icons/icon-192.png', '/icons/apple-touch-icon.png']) {
  const resp = await fetch(base + path);
  const text = path.endsWith('.png') ? '' : await resp.text();
  const ok = resp.status === 200 && (path !== '/' || text.includes('id="root"'));
  console.log(`${ok ? 'OK ' : 'FAIL'} ${resp.status} ${path}${path === '/' ? ' (root div: ' + text.includes('id="root"') + ')' : ''}`);
  if (!ok) failed++;
}
server.close();
console.log(failed ? `SMOKE FAILED (${failed})` : 'SMOKE OK');
process.exit(failed ? 1 : 0);
