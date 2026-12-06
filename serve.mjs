// Static server with gzip — production-parity serving for the immersive page.
// Usage: node serve.mjs [port]   (default 8431)
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { gzipSync, brotliCompressSync, constants as Z } from 'node:zlib';

const ROOT = new URL('.', import.meta.url).pathname;
const PORT = Number(process.argv[2]) || 8431;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};
const cache = new Map(); // path -> { raw, gz, type, mtime }

createServer((req, res) => {
  const path = normalize(decodeURIComponent((req.url || '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  let file = join(ROOT, path === '/' ? 'index.html' : path.slice(1));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const isIndex = file.endsWith('index.html');
  const cssFile = join(ROOT, 'style.css');
  const mtime = statSync(file).mtimeMs + (isIndex && existsSync(cssFile) ? statSync(cssFile).mtimeMs : 0);
  let entry = cache.get(file);
  if (!entry || entry.mtime !== mtime) {
    let raw = readFileSync(file);
    if (isIndex && existsSync(cssFile)) {
      // GATE 100: inline the full stylesheet at serve time — zero render-blocking
      // requests; dev files stay separate on disk
      const css = readFileSync(cssFile, 'utf8')
        .replace(/\/\*[^]*?\*\//g, '')      // comments
        .replace(/\n\s+/g, '\n')            // leading indentation
        .replace(/\n+/g, '\n');             // blank lines
      raw = Buffer.from(raw.toString('utf8').replace('<link rel="stylesheet" href="style.css" />', `<style>${css}</style>`));
    }
    const br = brotliCompressSync(raw, { params: { [Z.BROTLI_PARAM_QUALITY]: 11 } });
    entry = { raw, gz: gzipSync(raw, { level: 9 }), br, type: MIME[extname(file)] || 'application/octet-stream', mtime };
    cache.set(file, entry);
  }
  const ae = req.headers['accept-encoding'] || '';
  const enc = /\bbr\b/.test(ae) ? 'br' : (/\bgzip\b/.test(ae) ? 'gzip' : null);
  const body = enc === 'br' ? entry.br : enc === 'gzip' ? entry.gz : entry.raw;
  res.writeHead(200, {
    'Content-Type': entry.type,
    'Cache-Control': 'no-cache',
    ...(enc ? { 'Content-Encoding': enc } : {}),
    'Content-Length': body.length,
  });
  res.end(body);
}).listen(PORT, () => console.log(`serving ${ROOT} on :${PORT} (gzip)`));
