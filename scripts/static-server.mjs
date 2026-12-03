/* ============================================================================
   STATIC SERVER — server HTTP minimale per lo sviluppo/test dell'Hub
   Uso:  node scripts/static-server.mjs [porta]   (default 8765)
   MIME completi per .glb/.wasm/.avif/.woff2 → identico comportamento del
   server PowerShell di avvia_hub.bat e di GitHub Pages.
   ========================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.HUB_PORT || 8765);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.cmd': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
};

export function startServer(port = PORT, root = ROOT) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let filePath = path.normalize(path.join(root, urlPath));
    if (!filePath.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
    fs.stat(filePath, (err, st) => {
      if (!err && st.isDirectory()) filePath = path.join(filePath, 'index.html');
      fs.readFile(filePath, (err2, data) => {
        if (err2) {
          // favicon assente: rispondi 204 per non generare 404 in console
          if (urlPath.endsWith('favicon.ico')) { res.writeHead(204); res.end(); return; }
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('404 Not Found: ' + urlPath);
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Content-Length': data.length,
          'Cache-Control': 'no-store',
        });
        res.end(data);
      });
    });
  });
  /* ADMIN-FREE: bind SOLO su 127.0.0.1. Un listen() senza host (o su 0.0.0.0)
     apre tutte le interfacce e su Windows fa comparire il prompt del Firewall
     che richiede la password dell'amministratore — qui non c'è. Il server è
     solo per lo stesso PC: il percorso primario è GitHub Pages nel browser. */
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/* avvio diretto: node scripts/static-server.mjs */
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startServer().then(() => console.log(`Hub servito su http://localhost:${PORT} (root: ${ROOT})`));
}