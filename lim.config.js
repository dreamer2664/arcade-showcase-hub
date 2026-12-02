/* ============================================================================
   LIM CONFIG — sistema "MESSAGGI SULLA LIM" (unico file di controllo del modulo)
   ----------------------------------------------------------------------------
   Stessa filosofia di projects.config.js: UN file, tutto parametrizzato,
   nessun codice da toccare per cambiare relay, limiti o video.

   · transports: ordine di failover. L'hub pubblica sul primo trasporto sano
     e attende l'ACK della LIM (~3 s); senza ACK riprova sul successivo.
     La LIM invece ASCOLTA su tutti i trasporti insieme (dedup per UUID).
   · Verifica live dei relay pubblici (2 dic 2026, da sandbox):
       ✓ wss://broker.emqx.io:8084/mqtt        connect 319 ms  eco 497 ms
       ✓ wss://broker.hivemq.com:8884/mqtt     connect 713 ms  eco 1148 ms
       ✓ wss://test.mosquitto.org:8081/mqtt    connect 566 ms  eco 997 ms
       ✗ wss://test.mosquitto.org:8080         (non è WSS: escluso)
       ✓ https://ntfy.sh                       POST 200, SSE ok, cache ok
         limiti REALI misurati dagli header (2 dic 2026):
           ratelimit-policy: "requests";q=60;w=300   → 60 richieste / 5 min / IP
           ratelimit-policy: "messages";q=250;w=86400 → 250 MESSAGGI / GIORNO / IP
         → a scuola tutti i PC condividono UN IP: ntfy regge ~250 msg/giorno.
           Per questo è SOLO fallback finale (600 msg/4h supererebbero il tetto).
   · I relay pubblici non hanno garanzie di servizio: se uno cade, la
     diagnostica (diagnostics.html) lo mostra in rosso e il failover passa
     al successivo. Lista estendibile qui sotto (stesso schema).
   ========================================================================== */

const LIM_CONFIG = {
  version: 1,

  /* ---- video della LIM ---- */
  videoSrc: 'assets/lim/video.mp4',   // se manca → placeholder pixel-art animato
  videoLoop: true,
  videoMuted: true,                   // autoplay con audio richiede mute
  videoAutoplay: true,
  /* capitoli del placeholder (il video reale ha ~2-3 min + ~1 min + ~30 s) */
  chapters: [
    { id: 'progetti', title: 'PROGETTI', durMs: 8000 },
    { id: 'come', title: "COME L'ABBIAMO FATTO", durMs: 6000 },
    { id: 'team', title: 'TEAM', durMs: 5000 },
  ],

  /* ---- limiti e tempi (tutti in ms tr dove specificato) ---- */
  limits: {
    nameMax: 12,               // max caratteri nome/nickname
    msgMax: 30,                // max caratteri messaggio
    cooldownMs: 30000,         // HUB: 1 invio ogni 30 s per PC (conto alla rovescia)
    perClientMs: 20000,        // LIM: max 1 messaggio ogni 20 s per clientId
    globalPerMin: 60,          // LIM: tetto globale al minuto (evento ~2.5 msg/min)
    maxAgeMs: 120000,          // LIM: scarta messaggi più vecchi di ~2 minuti
    clockSkewMs: 60000,        // LIM: tollera ts futuro fino a 60 s (orologi sfasati)
    ackMs: 3000,               // HUB: attesa ACK della LIM prima del failover
    heartbeatMs: 10000,        // LIM: heartbeat ogni 10 s
    heartbeatStaleMs: 25000,   // HUB: senza heartbeat da 25 s → "non raggiungibile"
    queueMs: 700,              // LIM: intervallo inserimento in caso di raffica
    storeMax: 100,             // LIM: ultimi N messaggi in localStorage
    seenMax: 500,              // LIM: id già visti per il dedup (anti-replay)
    tickerMinWidthPx: 320,     // LIM: larghezza minima della striscia
    videoPercent: 75,          // LIM: ~75% video / 25% striscia
  },

  /* ---- trasporti (ordine = failover) ----
     kind 'mqtt': MQTT su WebSocket sicuro (broker pubblici senza registrazione)
     kind 'ntfy': ntfy.sh HTTPS 443 — POST pubblica, /sse riceve, since= cache */
  transports: [
    { id: 'mqtt-emqx', kind: 'mqtt', url: 'wss://broker.emqx.io:8084/mqtt', label: 'EMQX' },
    { id: 'mqtt-hivemq', kind: 'mqtt', url: 'wss://broker.hivemq.com:8884/mqtt', label: 'HiveMQ' },
    { id: 'mqtt-mosquitto', kind: 'mqtt', url: 'wss://test.mosquitto.org:8081/mqtt', label: 'Mosquitto' },
    { id: 'ntfy', kind: 'ntfy', url: 'https://ntfy.sh', label: 'ntfy (fallback)' },
  ],
  ntfy: {
    pollFallbackMs: 3000,      // se l'SSE cade: polling /json?since= ogni 3 s
    sseGiveUpMs: 8000,         // dopo 8 s di SSE rotto → passa al polling
  },

  /* ---- topic: prefisso comune; il segmento centrale è il topicId derivato
     dalla chiave evento (HKDF) → chi non ha la chiave non sa cosa guardare ---- */
  topics: { prefix: 'limmsg' },

  /* ---- filtro moderazione: liste estendibili (vedi js/lim/lim-filter.js) ---- */
  filter: {
    extraBad: [],              // es. ['parolona'] → bloccata anche se non in lista
    extraGood: [],             // es. ['nomechevasalva'] → mai bloccato
  },
};

/* Config effettiva = LIM_CONFIG + eventuali override di test (window.LIM_CONFIG_OVERRIDE
   impostato via addInitScript nei test: relay locali, code accelerata, ecc.).
   Fusion superficiale per chiave di primo livello; per limits/trasports merge parziale. */
function getConfig() {
  const base = LIM_CONFIG;
  const ov = (typeof window !== 'undefined' && window.LIM_CONFIG_OVERRIDE) || null;
  if (!ov) return base;
  return {
    ...base,
    ...ov,
    limits: { ...base.limits, ...(ov.limits || {}) },
    ntfy: { ...base.ntfy, ...(ov.ntfy || {}) },
    topics: { ...base.topics, ...(ov.topics || {}) },
    transports: ov.transports || base.transports,
    filter: { ...base.filter, ...(ov.filter || {}) },
  };
}

/* Script CLASSICO (niente export): espone tutto su window.
   · lim.html lo carica con <script src="lim.config.js"> → window.getConfig()
   · i moduli ESM (js/lim/*.js) NON lo importano: leggono window.LIM_CONFIG
     / window.getConfig() — unico file di config, nessuna duplicazione. */
window.LIM_CONFIG = LIM_CONFIG;
window.getConfig = getConfig;
