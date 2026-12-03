/* ============================================================================
   LIM · LIVELLO TRANSPORT (js/lim/lim-transport.js)
   ----------------------------------------------------------------------------
   Interfaccia UNICA publish/subscribe, più implementazioni intercambiabili,
   ognuna testabile da sola (vedi scripts/test_lim.mjs):

     createTransport(spec, handlers) → {
       id, kind, label,
       status(): 'connecting' | 'online' | 'offline',
       publish(key, text): Promise<void>,     // key: 'in' | 'ack' | 'hb' | 'probe'
       canSpend(kind)? : boolean,             // solo ntfy: budget client-side
       close(): void,
     }

   · spec = { id, kind: 'mqtt'|'ntfy', url, label, connectTimeoutMs? }
   · handlers = { onRaw(key, text, transportId), onStatus(transportId, status),
                  subscribe: string[] }
   · I topic nascono dal topicId derivato dalla chiave evento (HKDF):
       mqtt:  limmsg/<topicId>/in | /ack | /hb | /probe   (WSS 8084/8884/8081,
              QoS 0: la garanzia vera è l'ACK application-level della LIM)
       ntfy:  lim-<topicId>-in | -ack | -hb | -probe      (HTTPS 443)

   POLITICA ntfy.sh (limiti REALI misurati dagli header + sorgenti server):
   i limiti sono PER IP (visitor) e la scuola condivide UN IP:
     · 60 richieste a bucket, refill 1 ogni 5 s  (visitor-request-limit-*)
     · 250 messaggi/giorno/IP                   (visitor-message-daily-limit,
                                                policy di ntfy.sh; default 0)
     · 30 sottoscrizioni (SSE) concorrenti/IP   (visitor-subscription-limit)
   Da qui:
     · L'HUB è publish-only su ntfy (ctx.subscribe = []): zero SSE, zero
       polling → non brucia richieste né slot di sottoscrizione.
     · La LIM usa SSE con riconnessione a backoff esponenziale; il polling è
       l'ULTIMA spiaggia e con intervallo calcolato sul budget di richieste
       (n topic × 5 s di refill + margine), mai a 3 s come un client ignaro.
     · Il heartbeat su ntfy è THROTTLLED lato receiver (≥60 s e solo se tutti
       gli MQTT sono giù) e rispetta canSpend('heartbeat') (riserva di budget).
     · Un 429 marca il trasporto "saturo" per Retry-After: i publish successivi
       falliscono subito con code 'rate-limited' / 'budget-exhausted' invece
       di bruciare altre richieste.

   mqtt.js è VENDORIZZATO (vendor/mqtt/mqtt.esm.js, MIT): nessuna CDN.
   Nessun IP locale o LAN in questo modulo: solo URL del config.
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

const ALL_KEYS = ['in', 'ack', 'hb', 'probe'];

/* ------------------------------------------------------------------ MQTT --- */
function createMqttTransport(spec, ctx) {
  const { topicId, cfg, onRaw, onStatus } = ctx;
  const names = topicNames(cfg, topicId)[spec.kind];
  const KEYS = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
  const want = ctx.subscribe || ALL_KEYS;
  const subTopics = want.map((k) => names[k]).filter(Boolean);
  let status = 'connecting';
  let client = null;
  let closed = false;
  const setStatus = (s) => { if (status !== s) { status = s; onStatus && onStatus(spec.id, s); } };

  try {
    client = mqttLib.connect(spec.url, {
      clientId: 'lim-' + topicId.slice(0, 8) + '-' + Math.random().toString(16).slice(2, 10),
      clean: true,
      keepalive: 25,
      connectTimeout: spec.connectTimeoutMs || 10000,
      reconnectPeriod: 3000,          // riconnessione automatica nativa mqtt.js
      protocolVersion: 4,
      queueQoS0: true,
    });
    client.on('connect', () => {
      if (closed) return;
      client.subscribe(subTopics, { qos: 0 }, () => setStatus('online'));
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
        /* mqtt.js in DISCONNECTED accoda i publish (queueQoS0) e NON chiama
           mai il callback finché non risale: un heartbeat/ACK "appeso" su un
           trasporto morto bloccherebbe tutto il failover. Rifiuto immediato
           se non siamo connessi: il chiamante ripiega sull'altro trasporto. */
        if (!client.connected) return reject(new Error('mqtt non connesso (trasporto inutilizzabile)'));
        const topic = names[key];
        if (!topic) return reject(new Error('topic sconosciuto: ' + key));
        try {
          /* timeout difensivo: un socket "mezzo morto" (connesso ma muto) non
             deve pendere all'infinito — dopo 5 s il publish fallisce e il
             chiamante ripiega sull'altro trasporto */
          let settled = false;
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('mqtt: publish timeout (5 s)'));
          }, 5000);
          client.publish(topic, text, { qos: 0 }, (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (err) reject(err); else resolve();
          });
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

/* ------------------------------------------------------------------ ntfy --- */
function utcDayStamp() { return new Date().toISOString().slice(0, 10); }

function createNtfyTransport(spec, ctx) {
  const { topicId, cfg, onRaw, onStatus } = ctx;
  const names = topicNames(cfg, topicId)[spec.kind];
  const base = String(spec.url || '').replace(/\/+$/, '');
  const ntfyCfg = (cfg && cfg.ntfy) || {};
  /* publish-only = nessuna sottoscrizione (l'hub su ntfy): zero SSE/polling */
  const subscribe = ctx.subscribe || ALL_KEYS;
  const publishOnly = subscribe.length === 0;
  const topics = publishOnly ? [] : subscribe.map((k) => [k, names[k]]).filter(([, t]) => t);

  /* budget CLIENT-SIDE (best effort per pagina: il tetto vero è del server,
     per IP condiviso — qui evitiamo solo di insistere dopo un 429) */
  const DAILY_CAP = ntfyCfg.dailyMsgCap || 250;
  const HB_RESERVE = ntfyCfg.hbReserve || 40;        // messaggi riservati all'heartbeat
  const REFILL_MS = 5000;                            // ntfy: 1 richiesta / 5 s sostenute
  let dayStamp = utcDayStamp();
  let dayCount = 0;
  let exhaustedUntil = 0;

  function rollDay() {
    const s = utcDayStamp();
    if (s !== dayStamp) { dayStamp = s; dayCount = 0; exhaustedUntil = 0; }
  }
  function canSpend(kind) {
    rollDay();
    if (Date.now() < exhaustedUntil) return false;
    return kind === 'heartbeat' ? dayCount < DAILY_CAP - HB_RESERVE : dayCount < DAILY_CAP;
  }

  let status = 'connecting';
  let closed = false;
  const setStatus = (s) => { if (status !== s) { status = s; onStatus && onStatus(spec.id, s); } };

  let sseList = [];
  let sseRetryTimer = null;
  let sseBackoff = 1000;
  let sseBrokenSince = 0;
  let pollTimer = null;
  let pollInterval = Math.max(2000, ntfyCfg.pollIntervalMs || (topics.length * REFILL_MS + 2000));
  let lastPollTs = Math.floor(Date.now() / 1000);
  const seenIds = new Set();

  const emitIfNew = (key, msgObj) => {
    if (!msgObj || msgObj.event !== 'message') return;
    const id = String(msgObj.id || '');
    if (id && seenIds.has(id)) return;      // dedup SSE/polling
    if (id) { seenIds.add(id); if (seenIds.size > 400) seenIds.delete(seenIds.values().next().value); }
    if (typeof msgObj.message === 'string') {
      /* l.onRaw del client è async (apre la busta con WebCrypto): un reject non
         gestito qui uccide in silenzio tutto il trasporto → catch esplicito */
      try { Promise.resolve(onRaw && onRaw(key, msgObj.message, spec.id)).catch(() => {}); }
      catch (_) {}
    }
    if (typeof msgObj.time === 'number' && msgObj.time > lastPollTs) lastPollTs = msgObj.time;
  };

  /* ---- polling: ULTIMA spiaggia, intervallo calcolato sul budget ---- */
  function startPolling() {
    if (pollTimer || closed || publishOnly) return;
    setStatus('online'); // il polling funziona: "online" anche senza SSE
    const poll = async () => {
      if (closed) return;
      for (const [key, topic] of topics) {
        try {
          const r = await fetch(`${base}/${topic}/json?since=${lastPollTs}`, { cache: 'no-store' });
          if (r.status === 429) { pollInterval = Math.min(pollInterval * 2, 60000); continue; }
          if (!r.ok) continue;
          pollInterval = Math.max(2000, ntfyCfg.pollIntervalMs || (topics.length * REFILL_MS + 2000));
          const text = await r.text();
          for (const line of text.split('\n')) {
            if (!line.trim()) continue;
            try { emitIfNew(key, JSON.parse(line)); } catch (_) {}
          }
        } catch (_) { /* rete momentaneamente giù: riprova al prossimo giro */ }
      }
    };
    poll();
    pollTimer = setInterval(poll, pollInterval);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  /* ---- SSE con backoff esponenziale (1 s → 30 s) ---- */
  function openSse() {
    if (closed || publishOnly) return;
    sseList.forEach((es) => { try { es.close(); } catch (_) {} });
    sseList = [];
    for (const [key, topic] of topics) {
      let es = null;
      try { es = new EventSource(`${base}/${topic}/sse`); }
      catch (_) { setStatus('offline'); scheduleSseRetry(); schedulePollFallback(); continue; }
      sseList.push(es);
      es.onopen = () => { sseBrokenSince = 0; sseBackoff = 1000; setStatus('online'); stopPolling(); };
      es.onmessage = (ev) => { try { emitIfNew(key, JSON.parse(ev.data)); } catch (_) {} };
      es.addEventListener('keepalive', () => { sseBrokenSince = 0; });
      es.onerror = () => {
        if (closed) return;
        try { es.close(); } catch (_) {}
        sseList = sseList.filter((x) => x !== es);
        setStatus('offline');
        scheduleSseRetry();
        schedulePollFallback();
      };
    }
  }
  function scheduleSseRetry() {
    if (closed || sseRetryTimer) return;
    sseRetryTimer = setTimeout(() => { sseRetryTimer = null; openSse(); }, sseBackoff);
    sseBackoff = Math.min(sseBackoff * 2, 30000);
  }
  function schedulePollFallback() {
    const giveUp = ntfyCfg.sseGiveUpMs || 8000;
    if (!sseBrokenSince) sseBrokenSince = Date.now();
    if (Date.now() - sseBrokenSince >= giveUp) startPolling();
  }
  if (!publishOnly) openSse();

  return {
    id: spec.id, kind: spec.kind, label: spec.label,
    status: () => (closed ? 'offline' : status),
    canSpend,
    /* consumo budget client-side (per pagina): il tetto VERO è del server,
       per IP condiviso — serve al pannello admin LIM (barre + riserva) */
    usage: () => ({ dayCount, cap: DAILY_CAP, reserve: HB_RESERVE, exhaustedUntil }),
    async publish(key, text) {
      if (closed) throw new Error('transport chiuso');
      const topic = names[key];
      if (!topic) throw new Error('topic sconosciuto: ' + key);
      rollDay();
      if (Date.now() < exhaustedUntil) {
        throw Object.assign(new Error('ntfy: saturo (429 recente)'), { code: 'rate-limited' });
      }
      if (dayCount >= DAILY_CAP) {
        throw Object.assign(new Error('ntfy: budget giornaliero esaurito'), { code: 'budget-exhausted' });
      }
      const r = await fetch(`${base}/${topic}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: text,
        cache: 'no-store',
      });
      if (r.status === 429) {
        const retrySec = Math.min(parseInt(r.headers.get('Retry-After') || '30', 10) || 30, 600);
        exhaustedUntil = Date.now() + retrySec * 1000;
        throw Object.assign(new Error('ntfy: rate-limit (riprova tra ' + retrySec + ' s)'), { code: 'rate-limited', retryAfter: String(retrySec) });
      }
      if (!r.ok) throw new Error('ntfy: HTTP ' + r.status);
      dayCount++;
      if (publishOnly && status !== 'online') setStatus('online');
      /* la pubblicazione è il nostro "invio": l'ACK vero arriva dalla LIM
         (solo sui trasporti MQTT: su ntfy l'hub è publish-only) */
    },
    close() {
      closed = true;
      for (const es of sseList) { try { es.close(); } catch (_) {} }
      sseList = [];
      if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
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

/**
 * Crea N transport (uno per spec) e restituisce la mappa id→transport.
 * La LIM la usa per ASCOLTARE su tutti i trasporti insieme (dedup per UUID).
 * L'hub NON la usa più: apre i trasporti UNO ALLA VOLTA (failover pigro) per
 * non moltiplicare le connessioni verso i relay pubblici — vedi lim-client.js.
 */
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