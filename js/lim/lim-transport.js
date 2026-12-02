/* ============================================================================
   LIM · LIVELLO TRANSPORT (js/lim/lim-transport.js)
   ----------------------------------------------------------------------------
   Interfaccia UNICA publish/subscribe, più implementazioni intercambiabili,
   ognuna testabile da sola (vedi scripts/test_lim.mjs):

     createTransport(spec, handlers) → {
       id, kind, label,
       status(): 'connecting' | 'online' | 'offline',
       publish(key, text): Promise<void>,     // key: 'in' | 'ack' | 'hb' | 'probe'
       close(): void,
     }

   · spec = { id, kind: 'mqtt'|'ntfy', url, label }  (da lim.config.js)
   · handlers = { onRaw(key, text, transportId), onStatus(transportId, status) }
   · I topic nascono dal topicId derivato dalla chiave evento (HKDF):
       mqtt:  limmsg/<topicId>/in | /ack | /hb        (QoS 0: l'ACK application-level
                                                        della LIM è la garanzia vera)
       ntfy:  lim-<topicId>-in | -ack | -hb           (HTTPS 443, cache 12 h,
                                                        SSE + polling di riserva)
   · mqtt.js è VENDORIZZATO (vendor/mqtt/mqtt.esm.js, MIT): nessuna CDN,
     funziona offline come tutto l'hub.
   · Nessun IP locale o LAN in questo modulo: solo URL pubblici del config.
   ========================================================================== */

import mqttLib from '../../vendor/mqtt/mqtt.esm.js';

/* ---- nomi topic per un topicId ---- */
export function topicNames(cfg, topicId) {
  const p = (cfg.topics && cfg.topics.prefix) || 'limmsg';
  return {
    mqtt: { in: `${p}/${topicId}/in`, ack: `${p}/${topicId}/ack`, hb: `${p}/${topicId}/hb`, probe: `${p}/${topicId}/probe` },
    ntfy: { in: `lim-${topicId}-in`, ack: `lim-${topicId}-ack`, hb: `lim-${topicId}-hb`, probe: `lim-${topicId}-probe` },
  };
}

/* ------------------------------------------------------------------ adapter */
function createMqttTransport(spec, ctx) {
  const { topicId, cfg, onRaw, onStatus } = ctx;
  const names = topicNames(cfg, topicId)[spec.kind];
  const KEYS = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
  let status = 'connecting';
  let client = null;
  let closed = false;
  const setStatus = (s) => { if (status !== s) { status = s; onStatus && onStatus(spec.id, s); } };

  try {
    client = mqttLib.connect(spec.url, {
      clientId: 'lim-' + topicId.slice(0, 8) + '-' + Math.random().toString(16).slice(2, 10),
      clean: true,
      keepalive: 25,
      connectTimeout: 10000,
      reconnectPeriod: 3000,          // riconnessione automatica nativa mqtt.js
      protocolVersion: 4,
      queueQoS0: true,
    });
    client.on('connect', () => {
      if (closed) return;
      client.subscribe([names.in, names.ack, names.hb, names.probe], { qos: 0 }, () => setStatus('online'));
    });
    client.on('message', (topic, payload) => {
      const key = KEYS[String(topic)];
      if (key) onRaw && onRaw(key, payload.toString(), spec.id);
    });
    client.on('offline', () => setStatus('offline'));
    client.on('error', () => setStatus('offline'));
    client.on('close', () => { if (!closed) setStatus('offline'); });
  } catch (_) {
    setStatus('offline');
  }

  return {
    id: spec.id, kind: spec.kind, label: spec.label,
    status: () => (closed ? 'offline' : status),
    publish(key, text) {
      return new Promise((resolve, reject) => {
        if (closed || !client) return reject(new Error('transport chiuso'));
        const topic = names[key];
        if (!topic) return reject(new Error('topic sconosciuto: ' + key));
        try {
          client.publish(topic, text, { qos: 0 }, (err) => (err ? reject(err) : resolve()));
        } catch (e) { reject(e); }
      });
    },
    close() {
      closed = true;
      try { client && client.end(true); } catch (_) {}
      setStatus('offline');
    },
  };
}

function createNtfyTransport(spec, ctx) {
  const { topicId, cfg, onRaw, onStatus } = ctx;
  const names = topicNames(cfg, topicId)[spec.kind];
  const base = String(spec.url || '').replace(/\/+$/, '');
  let status = 'connecting';
  let closed = false;
  let es = null;
  let pollTimer = null;
  let sseBrokenSince = 0;
  let lastPollTs = Math.floor(Date.now() / 1000);
  const seenIds = new Set();
  const setStatus = (s) => { if (status !== s) { status = s; onStatus && onStatus(spec.id, s); } };

  const emitIfNew = (msgObj) => {
    if (!msgObj || msgObj.event !== 'message') return;
    const id = String(msgObj.id || '');
    if (id && seenIds.has(id)) return;      // dedup SSE/polling
    if (id) { seenIds.add(id); if (seenIds.size > 400) seenIds.delete(seenIds.values().next().value); }
    if (typeof msgObj.message === 'string') onRaw && onRaw('in', msgObj.message, spec.id);
    if (typeof msgObj.time === 'number' && msgObj.time > lastPollTs) lastPollTs = msgObj.time;
  };

  function startPolling() {
    if (pollTimer || closed) return;
    setStatus('online'); // il polling funziona: "online" anche senza SSE
    const poll = async () => {
      if (closed) return;
      try {
        const r = await fetch(`${base}/${names.in}/json?since=${lastPollTs}`, { cache: 'no-store' });
        if (!r.ok) return;
        const text = await r.text();
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          try { emitIfNew(JSON.parse(line)); } catch (_) {}
        }
      } catch (_) { /* rete momentaneamente giù: riprova al prossimo giro */ }
    };
    poll();
    pollTimer = setInterval(poll, (cfg.ntfy && cfg.ntfy.pollFallbackMs) || 3000);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  function openSse() {
    if (closed) return;
    try { es = new EventSource(`${base}/${names.in}/sse`); } catch (_) { setStatus('offline'); scheduleFallback(); return; }
    es.onopen = () => { sseBrokenSince = 0; setStatus('online'); stopPolling(); };
    es.onmessage = (ev) => { try { emitIfNew(JSON.parse(ev.data)); } catch (_) {} };
    es.addEventListener('keepalive', () => { sseBrokenSince = 0; });
    es.onerror = () => {
      if (closed) return;
      setStatus('offline');
      scheduleFallback();
    };
  }
  function scheduleFallback() {
    const giveUp = (cfg.ntfy && cfg.ntfy.sseGiveUpMs) || 8000;
    if (!sseBrokenSince) sseBrokenSince = Date.now();
    if (Date.now() - sseBrokenSince >= giveUp && !pollTimer) startPolling();
  }
  openSse();

  return {
    id: spec.id, kind: spec.kind, label: spec.label,
    status: () => (closed ? 'offline' : status),
    async publish(key, text) {
      if (closed) throw new Error('transport chiuso');
      const topic = names[key];
      if (!topic) throw new Error('topic sconosciuto: ' + key);
      const r = await fetch(`${base}/${topic}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: text,
        cache: 'no-store',
      });
      if (r.status === 429) {
        const retry = r.headers.get('Retry-After') || '?';
        throw Object.assign(new Error('ntfy: rate-limit (riprova tra ' + retry + ' s)'), { code: 'rate-limited', retryAfter: retry });
      }
      if (!r.ok) throw new Error('ntfy: HTTP ' + r.status);
      /* la pubblicazione è il nostro "invio": l'ACK vero arriva dalla LIM */
    },
    close() {
      closed = true;
      try { es && es.close(); } catch (_) {}
      stopPolling();
      setStatus('offline');
    },
  };
}

/* ---------------------------------------------------------------- factory -- */
export function createTransport(spec, ctx) {
  if (spec.kind === 'mqtt') return createMqttTransport(spec, ctx);
  if (spec.kind === 'ntfy') return createNtfyTransport(spec, ctx);
  throw new Error('transport sconosciuto: ' + spec.kind);
}

/* Crea N transport (uno per spec) e restituisce la mappa id→transport.
   Usata sia dall'hub (pub con failover + ascolto ack/hb) sia dalla LIM
   (ascolto su TUTTI i trasporti, dedup per UUID). */
export function createTransports(cfg, topicId, handlers) {
  const list = (cfg.transports || []).map((spec) => createTransport(spec, { topicId, cfg, ...handlers }));
  const byId = Object.fromEntries(list.map((t) => [t.id, t]));
  return {
    list,
    byId,
    statuses: () => Object.fromEntries(list.map((t) => [t.id, t.status()])),
    closeAll: () => list.forEach((t) => t.close()),
  };
}