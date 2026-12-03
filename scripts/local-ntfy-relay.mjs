/* Relay ntfy LOCALE di test: API minima compatibile con ntfy.sh
   (POST /topic, GET /topic/sse, GET /topic/json?since=) per i test di
   caricamento e failover senza trafficare con il pubblico. */

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const port = parseInt(process.argv[2] || '8788', 10);
const TTL_MS = 12 * 3600 * 1000;                 // come ntfy.sh
const store = new Map();                          // topic → [{id,time,message,expires}]
const subs = new Map();                           // topic → Set<res>

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  // CORS largo: identico a ntfy.sh
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parts = path.split('/').filter(Boolean);   // ['topic', ...]  (filterBoolean remove l'iniziale vuota)

  // GET /topic/json?since=<unix>
  if (req.method === 'GET' && parts[0] && parts[1] === 'json') {
    const topic = parts[0];
    const since = parseInt(url.searchParams.get('since') || '0', 10);
    const now = Math.floor(Date.now() / 1000);
    const msgs = (store.get(topic) || []).filter((m) => m.time > since && m.expires > Date.now());
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    res.end(msgs.map((m) => JSON.stringify(m)).join('\n') + (msgs.length ? '\n' : ''));
    return;
  }

  // GET /topic/sse
  if (req.method === 'GET' && parts[0] && parts[1] === 'sse') {
    const topic = parts[0];
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('event: open\n\n');
    let set = subs.get(topic);
    if (!set) { set = new Set(); subs.set(topic, set); }
    set.add(res);
    req.on('close', () => set.delete(res));
    const ka = setInterval(() => { try { res.write(': keepalive\n\n'); } catch (_) {} }, 25000);
    req.on('close', () => clearInterval(ka));
    return;
  }

  // POST /topic  (corpo = messaggio)
  if (req.method === 'POST' && parts[0] && !parts[1]) {
    const topic = parts[0];
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
    req.on('end', () => {
      const msg = { id: randomUUID(), topic, object: 'message', time: Math.floor(Date.now() / 1000), expires: Date.now() + TTL_MS, event: 'message', message: body };
      let arr = store.get(topic) || [];
      arr.push(msg);
      store.set(topic, arr);
      const set = subs.get(topic);
      if (set) for (const s of set) { try { s.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`); } catch (_) {} }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(msg));
    });
    return;
  }

  // fallback: qualsiasi altra richiesta su un topic → 200 vuoto (come ntfy.sh per le probe).
  // NB: ntfy.sh risponde 200 ANCHE alle publish duplicate/rate-limitate in burst;
  // i test non devono vedere 404 su POST legittimi.
  if (parts[0]) { res.writeHead(200, { 'Content-Length': '0' }); res.end(); return; }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found', code: 404 }));
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`[ntfy-local] porta ${port} già in uso (chiudi il processo vecchio)`); process.exit(2); }
  throw e;
});
server.listen(port, '0.0.0.0', () => {
  console.log(`[ntfy-local] relay ntfy locale in ascolto su http://localhost:${port}`);
});