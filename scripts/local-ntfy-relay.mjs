/* Relay ntfy LOCALE di test: API minima compatibile con ntfy.sh
   (POST /topic, GET /topic/sse, GET /topic/json?since=) per i test di
   caricamento e failover senza trafficare con il pubblico.

   MODALITÀ LIMITI (come ntfy.sh REALE, per IP = "visitor"):
     NTFY_MOCK_LIMITS=1   attiva i tetti sottostanti
     NTFY_MOCK_DAILY=250  messaggi/giorno/IP (visitor-message-daily-limit)
     NTFY_MOCK_SUBS=30    sottoscrizioni SSE concorrenti/IP (visitor-subscription-limit)
     bucket richieste: 60 con refill 1 ogni 5 s (visitor-request-limit-*)
     NTFY_MOCK_SSE_DROP=N  ogni SSE si chiude dopo N messaggi recapitati
                          (proxy che bufferizzano/chiudono: test del fallback)
   Oltre i tetti: 429 + Retry-After, come il server vero. */

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const port = parseInt(process.argv[2] || '8788', 10);
const TTL_MS = 12 * 3600 * 1000;                 // come ntfy.sh
const LIMITS = process.env.NTFY_MOCK_LIMITS === '1';
const DAILY_CAP = parseInt(process.env.NTFY_MOCK_DAILY || '250', 10);
const SUBS_CAP = parseInt(process.env.NTFY_MOCK_SUBS || '30', 10);
const SSE_DROP = parseInt(process.env.NTFY_MOCK_SSE_DROP || '0', 10);
const BURST = 60;
/* refill reale ntfy.sh: 1 richiesta / 5 s (= 60 per finestra da 300 s, come
   da header ratelimit-policy misurato). Configurabile per i test di
   validazione del budget (NTFY_MOCK_REFILL_MS) — default: valore reale. */
const REFILL_MS = parseInt(process.env.NTFY_MOCK_REFILL_MS || '5000', 10);

const store = new Map();                          // topic → [{id,time,message,expires}]
const subs = new Map();                           // topic → Set<res>

/* ---- stato per IP (in test un solo IP: 127.0.0.1) ---- */
const buckets = new Map();                        // ip → { tokens, last }
const daily = new Map();                          // ip → { day, count }
const subCount = new Map();                       // ip → numero SSE aperti

function ipOf(req) { return (req.socket && req.socket.remoteAddress) || 'unknown'; }
function dayStamp() { return new Date().toISOString().slice(0, 10); }

function takeRequest(ip) {
  if (!LIMITS) return true;
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b) { b = { tokens: BURST, last: now }; buckets.set(ip, b); }
  b.tokens = Math.min(BURST, b.tokens + (now - b.last) / REFILL_MS);
  b.last = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}
function takeDaily(ip) {
  if (!LIMITS) return true;
  const day = dayStamp();
  let d = daily.get(ip);
  if (!d || d.day !== day) { d = { day, count: 0 }; daily.set(ip, d); }
  if (d.count >= DAILY_CAP) return false;
  d.count += 1;
  return true;
}
function tooMany(res) {
  res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '30' });
  res.end(JSON.stringify({ error: 'too many requests', code: 429 }));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  // CORS largo: identico a ntfy.sh
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parts = path.split('/').filter(Boolean);   // ['topic', ...]

  /* GET /topic/json?since=<unix> — conta come richiesta */
  if (req.method === 'GET' && parts[0] && parts[1] === 'json') {
    if (!takeRequest(ipOf(req))) return tooMany(res);
    const topic = parts[0];
    const since = parseInt(url.searchParams.get('since') || '0', 10);
    const msgs = (store.get(topic) || []).filter((m) => m.time > since && m.expires > Date.now());
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    res.end(msgs.map((m) => JSON.stringify(m)).join('\n') + (msgs.length ? '\n' : ''));
    return;
  }

  /* GET /topic/sse — richiesta + slot di sottoscrizione */
  if (req.method === 'GET' && parts[0] && parts[1] === 'sse') {
    if (!takeRequest(ipOf(req))) return tooMany(res);
    if (LIMITS) {
      const ip = ipOf(req);
      const n = subCount.get(ip) || 0;
      if (n >= SUBS_CAP) return tooMany(res);
      subCount.set(ip, n + 1);
    }
    const topic = parts[0];
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('event: open\n\n');
    let set = subs.get(topic);
    if (!set) { set = new Set(); subs.set(topic, set); }
    set.add(res);
    let delivered = 0;
    const release = () => {
      if (LIMITS) {
        const ip = ipOf(req);
        subCount.set(ip, Math.max(0, (subCount.get(ip) || 1) - 1));
      }
      set.delete(res);
    };
    req.on('close', () => { release(); clearInterval(ka); });
    const ka = setInterval(() => { try { res.write(': keepalive\n\n'); } catch (_) {} }, 25000);
    /* proxy che chiudono lo stream: dopo N messaggi l'SSE muore (il client
       deve cadere su polling con budget, non arrendersi) */
    res.__dropAfter = SSE_DROP > 0 ? SSE_DROP : null;
    res.__release = release;
    return;
  }

  /* POST /topic — richiesta + budget giornaliero */
  if (req.method === 'POST' && parts[0] && !parts[1]) {
    if (!takeRequest(ipOf(req))) return tooMany(res);
    if (!takeDaily(ipOf(req))) return tooMany(res);
    const topic = parts[0];
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
    req.on('end', () => {
      const msg = { id: randomUUID(), topic, object: 'message', time: Math.floor(Date.now() / 1000), expires: Date.now() + TTL_MS, event: 'message', message: body };
      let arr = store.get(topic) || [];
      arr.push(msg);
      store.set(topic, arr);
      const set = subs.get(topic);
      if (set) {
        for (const s of set) {
          try {
            s.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`);
            if (s.__dropAfter != null) {
              s.__dropAfter -= 1;
              if (s.__dropAfter <= 0) {
                setTimeout(() => { try { s.end(); } catch (_) {} if (s.__release) s.__release(); }, 50);
              }
            }
          } catch (_) {}
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(msg));
    });
    return;
  }

  // fallback: qualsiasi altra richiesta su un topic → 200 vuoto (come ntfy.sh per le probe).
  if (parts[0]) { res.writeHead(200, { 'Content-Length': '0' }); res.end(); return; }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found', code: 404 }));
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`[ntfy-local] porta ${port} già in uso (chiudi il processo vecchio)`); process.exit(2); }
  throw e;
});
/* ADMIN-FREE: bind SOLO loopback (0.0.0.0 → prompt firewall/UAC su Windows).
   Relay di test sulla stessa macchina; l'uso in LAN richiede il firewall
   (admin) → non supportato in modalita' admin-free. */
server.listen(port, '127.0.0.1', () => {
  console.log(`[ntfy-local] relay ntfy locale su http://localhost:${port} (limiti: ${LIMITS ? 'ON daily=' + DAILY_CAP + ' subs=' + SUBS_CAP : 'off'})`);
});