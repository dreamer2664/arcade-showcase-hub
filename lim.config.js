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
     diagnostica (pannello admin di lim.html, tripla click sul contatore)
     lo mostra in rosso e il failover passa al successivo. Lista estendibile
     qui sotto (stesso schema). Porte WSS reali: EMQX 8084, HiveMQ 8884,
     Mosquitto 8081 (non 8883: quella è MQTT su TLS TCP, non WebSocket).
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
    globalPerMin: 20,          // LIM: tetto globale al minuto (il clientId è scelto lato client:
                              //   il tetto reale è questo, anti-"muro" da devtools)
    maxAgeMs: 300000,          // LIM: finestra ±5 min (i PC scolastici hanno l'ora sballata)
    clockSkewMs: 300000,       // LIM: ts futuro tollerato fino a 5 min; fuori → ACK {why:'clock'}
    connectWaitMs: 4000,       // HUB: attesa max del primo connect MQTT prima del failover
    ntfyHbMinMs: 60000,        // LIM: heartbeat su ntfy AL MAX 1 ogni 60 s (e solo se MQTT giù)
    abuseRejects: 8,           // LIM: ≥8 rifiuti filtered/ratelimit…
    abuseWindowMs: 30000,      //   …in 30 s…
    abusePauseMs: 60000,       //   …→ pausa automatica 60 s con avviso sulla LIM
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
    /* limiti REALI di ntfy.sh PER IP (la scuola condivide un IP):
       60 req a bucket + refill 1/5s · 250 msg/giorno · 30 SSE per IP.
       pollIntervalMs 0 = calcolato dal budget (n topic × 5 s + margine). */
    pollIntervalMs: 0,
    sseGiveUpMs: 8000,         // dopo 8 s di SSE rotto → polling (ultima spiaggia)
    dailyMsgCap: 250,          // client-side best effort: il tetto vero è del server
    /* L'hub su ntfy è publish-only (non ascolta l'ACK): mandarlo comunque
       BRUCIA quota (1 msg/giorno per ACK, a nulla). Default: la LIM salta
       l'ACK su ntfy → 1 msg per loop invece di 2 (doppia capacità).
       Metti false solo se un domani l'hub ascolterà 'ack' su ntfy. */
    skipAckWhenPublishOnly: true,
    hbReserve: 40,             // messaggi riservati all'heartbeat quando ntfy è l'unico percorso
  },

  /* ---- topic: prefisso comune; il segmento centrale è il topicId derivato
     dalla chiave evento (HKDF) → chi non ha la chiave non sa cosa guardare ---- */
  topics: { prefix: 'limmsg' },

  /* ---- pannello admin LIM (nascosto: tripla click o Ctrl+Shift+A) ----
     pinHash = sha256 hex di 'lim-admin-v1' + PIN (4-6 cifre). Cambiarlo:
     node scripts/set_admin_pin.mjs <PIN>  (poi pushare: il sito è statico).
     La LIM è una lavagna TOUCH: senza PIN chiunque può pausare/svuotare. */
  admin: {
    pinHash: '30c9fda20e429e528f7dfab6455f94e614dff461d1f3fc0cfcb3c9a75a635d1f',
    idleMs: 60000,             // chiusura automatica dopo 60 s di inattività
    maxAttempts: 5,            // blocco dopo 5 tentativi errati…
    lockMs: 600000,            //   …per 10 minuti (sessionStorage)
  },

  /* ---- filtro moderazione: liste estendibili (vedi js/lim/lim-filter.js) ---- */
  /* ---- BUDGET LOOP (vedi scripts/loop_budget.mjs + REPORT_LOOP_BUDGET.md) ----
     1 LOOP = un messaggio che completa il ciclo PC→LIM: l'hub pubblica, la LIM
     lo accetta (decifra/valida/filtra/rate-limit), lo mostra e rimanda l'ACK;
     l'hub lo riceve. Rifiutati/duplicati/senza-ACK = overhead, non loop.
     Tutti i limiti sono espressi in LOOP da loop_budget.mjs. */
  budget: {
    eventHours: 4,             // durata evento T (parametro del modello)
    pcs: 30,                   // PC del laboratorio
    visitorsPerPcPerHour: 8,   // assumption: 8 visitatori/PC/ora (open day)
    loopsPerVisitorBase: 1,    // scenario base: 1 loop per visitatore
    loopsPerVisitorStress: 3,  // scenario stress: 3 loop per visitatore
    safetyFactor: 0.5,         // IP scuola condiviso + relay publics senza garanzie:
                               // NON pianificare oltre il 50% della quota
    emergencyReserveLoops: 30, // riserva ntfy: usabile solo quando l'MQTT è giù
  },

  filter: {
    extraBad: [],              // es. ['parolona'] → bloccata anche se non in lista
    extraGood: [],             // es. ['nomechevasalva'] → mai bloccato
  },
};

/* Config effettiva = LIM_CONFIG + eventuali override di test (window.LIM_CONFIG_OVERRIDE
   impostato via addInitScript nei test: relay locali, code accelerata, ecc.).
   Fusion superficiale per chiave di primo livello; per limits/trasports merge parziale. */
/* gli hook di test (LIM_CONFIG_OVERRIDE, window.__LIM, __LIM_RECEIVER) vivono
   SOLO con ?debug=1 nell'URL: in produzione non esiste nessun gancio globale */
function debugEnabled() {
  if (typeof location === 'undefined') return false;
  return /[?#&]debug=1(?:&|$|[?#])/.test(String(location.search || '') + String(location.hash || ''));
}

function getConfig() {
  const base = LIM_CONFIG;
  const ov = (typeof window !== 'undefined' && debugEnabled() && window.LIM_CONFIG_OVERRIDE) || null;
  if (!ov) return base;
  return {
    ...base,
    ...ov,
    limits: { ...base.limits, ...(ov.limits || {}) },
    ntfy: { ...base.ntfy, ...(ov.ntfy || {}) },
    budget: { ...base.budget, ...(ov.budget || {}) },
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
window.limDebugEnabled = debugEnabled;
