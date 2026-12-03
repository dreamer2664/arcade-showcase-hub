/* ============================================================================
   LIM · RECEIVER (js/lim/lim-receiver.js) — la LIM è l'AUTORITÀ
   ----------------------------------------------------------------------------
   Ascolta su TUTTI i trasporti insieme (dedup per UUID), poi per ogni
   envelope in arrivo:

     1. decifra (AES-GCM)          → ciò che non decifra sparisce in silenzio
     2. freschezza                 → scarta ts > ~2 min (± skew orologi 60 s)
     3. forma                      → {cl,n,m,ts} corretti e entro le lunghezze
     4. dedup                      → id già visto: NON mostra, ma RI-ACKka
                                     (l'ACK può essersi perso: il retry dell'hub
                                     non deve trasformarsi in failover inutile)
     5. filtro moderazione         → lo STESSO modulo dell'hub (lim-filter.js):
                                     ciò che non passa lì non passa qui
     6. rate-limit                 → max 1 msg / 20 s per clientId,
                                     tetto globale al minuto, pausa operatore
     7. accetta                    → store localStorage (ultimi 100), ACK
                                     {ok:true} sul trasporto da cui è arrivato

   I rifiuti (filtered/ratelimit/paused) ricevono un ACK {ok:false, why}
   TERMINALE: l'hub non ritenta su altri trasporti (stessa LIM, stesse regole)
   e mostra all'utente un messaggio gentile. "no-ack" resta solo per i guasti
   di trasporto veri.

   Heartbeat: ogni heartbeatMs pubblica {ts, paused} cifrato su tutti i
   trasporti → l'hub mostra "LIM collegata / non raggiungibile" e blocca
   l'invio se non la vede da heartbeatStaleMs.

   Testo mostrato SOLO via textContent (mai innerHTML) — responsabilità della
   pagina (js/lim/lim-page.js); qui restituiamo solo dati puri.
   ========================================================================== */

import { deriveEvent, seal, open } from './lim-crypto.js';
import { createTransports } from './lim-transport.js';
import { analyze } from './lim-filter.js';
/* config unica: lim.config.js è uno script classico → window.getConfig */
const getConfig = () => window.getConfig();

export const LS_STORE = 'lim.store.v1';

export function createReceiver(o = {}) {
  const cfg = o.cfg || getConfig();
  const L = cfg.limits;
  const state = {
    keyPresent: false,
    topicId: null,
    paused: false,
    messages: [],          // [{id, ts, name, msg, hidden, via}] — ordinati dal più vecchio al più nuovo
    seen: new Set(),
    stats: { received: 0, badFormat: 0, stale: 0, dup: 0, badShape: 0, filtered: 0, ratelimited: 0, paused: 0, displayed: 0, ackSent: 0, hbSent: 0 },
    closed: false,
  };
  const lastPerClient = new Map();   // clientId → ts ultimo accettato
  const globalWindow = [];           // ts accettati negli ultimi 60 s
  const inFlight = new Set();        // id in elaborazione: due copie dello STESSO
                                     // messaggio (es. mqtt+ntfy insieme) non devono
                                     // passare entrambi il controllo seen (race)
  let hbTimer = null;
  let aesKey = null;
  let transports = { list: [], byId: {}, statuses: () => ({}), closeAll: () => {} };

  /* ------------------------------------------------------------ persistenza */
  function loadStore() {
    try {
      const raw = localStorage.getItem(LS_STORE);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (Array.isArray(data.messages)) state.messages = data.messages.slice(-L.storeMax);
      if (Array.isArray(data.seen)) data.seen.slice(-L.seenMax).forEach((id) => state.seen.add(id));
    } catch (_) { /* store corrotto: si riparte puliti */ }
  }
  function saveStore() {
    if (state.closed) return;
    try {
      localStorage.setItem(LS_STORE, JSON.stringify({
        messages: state.messages.slice(-L.storeMax),
        seen: [...state.seen].slice(-L.seenMax),
      }));
    } catch (_) { /* quota piena: il ticker resta comunque funzionante in RAM */ }
  }
  loadStore();

  /* ------------------------------------------------------------------- ACK */
  const ack = async (transportId, payload) => {
    if (!aesKey) return;
    try {
      const env = await seal(aesKey, payload);
      await transports.byId[transportId]?.publish('ack', JSON.stringify(env));
      state.stats.ackSent++;
    } catch (_) { /* ACK perso: l'hub ritenterà; il dedup coverà */ }
  };

  /* ------------------------------------------------------------- heartbeat */
  async function beat() {
    if (state.closed || !aesKey) return;
    const payload = { ts: Date.now(), paused: state.paused };
    /* publish IN PARALLELO su tutti i trasporti: uno lento/morto non deve
       ritardare il beat sugli altri (con firewall che bloccano una porta,
       il beat sequenziale aspettava il timeout prima di raggiungere ntfy) */
    const results = await Promise.allSettled(transports.list.map(async (t) => {
      const env = await seal(aesKey, payload);
      await t.publish('hb', JSON.stringify(env));
    }));
    state.stats.hbSent += results.filter((r) => r.status === 'fulfilled').length;
    o.onHb && o.onHb({ paused: state.paused, at: Date.now() });
  }

  /* ------------------------------------------------------------ rate-limit */
  function rateCheck(clientId, now) {
    const last = lastPerClient.get(clientId) || 0;
    if (now - last < L.perClientMs) return 'per-client';
    while (globalWindow.length && now - globalWindow[0] > 60000) globalWindow.shift();
    if (globalWindow.length >= L.globalPerMin) return 'global';
    return null;
  }

  /* --------------------------------------------------------------- ricezione */
  async function handleRaw(text, transportId) {
    if (state.closed) return;
    state.stats.received++;
    let envelope, payload;
    try { ({ envelope, payload } = await open(aesKey, text)); }
    catch (_) { state.stats.badFormat++; return; }          // non decifra: ignorato

    const now = Date.now();
    if (envelope.ts > now + L.clockSkewMs || now - envelope.ts > L.maxAgeMs) {
      state.stats.stale++;                                   // replay/vecchio: scarta
      return;
    }
    if (state.seen.has(envelope.id) || inFlight.has(envelope.id)) {
      state.stats.dup++;
      ack(transportId, { ok: true, id: envelope.id, dup: true });  // ri-ACK, niente ripetizione
      return;
    }
    inFlight.add(envelope.id);
    try {
    const cl = typeof payload.cl === 'string' ? payload.cl.slice(0, 40) : '';
    const n = typeof payload.n === 'string' ? payload.n : '';
    const m = typeof payload.m === 'string' ? payload.m : '';
    if (!cl || !n || !m || n.length > L.nameMax || m.length > L.msgMax) {
      state.stats.badShape++;
      ack(transportId, { ok: false, id: envelope.id, why: 'filtered' });
      return;
    }

    /* pausa operatore: rifiuto terminale gentile */
    if (state.paused) {
      state.stats.paused++;
      ack(transportId, { ok: false, id: envelope.id, why: 'paused' });
      return;
    }

    /* filtro: la LIM ri-applica SEMPRE lo stesso modulo dell'hub */
    const verdict = analyze({ name: n, msg: m }, {
      limits: { nameMax: L.nameMax, msgMax: L.msgMax },
      extraBad: cfg.filter?.extraBad, extraGood: cfg.filter?.extraGood,
    });
    if (!verdict.ok) {
      state.stats.filtered++;
      ack(transportId, { ok: false, id: envelope.id, why: 'filtered' });
      return;
    }

    /* rate-limit dell'autorità */
    const why = rateCheck(cl, now);
    if (why) {
      state.stats.ratelimited++;
      ack(transportId, { ok: false, id: envelope.id, why: 'ratelimit' });
      return;
    }

    /* — ACCETTATO — */
    lastPerClient.set(cl, now);
    globalWindow.push(now);
    state.seen.add(envelope.id);
    /* tetto MEMORIA (il cap del salvataggio non basta: l'evento dura 8 h):
       il Set è in ordine di inserimento → elimina i più vecchi */
    if (state.seen.size > L.seenMax) {
      for (const oldId of state.seen) {
        state.seen.delete(oldId);
        if (state.seen.size <= L.seenMax) break;
      }
    }
    const msg = { id: envelope.id, ts: envelope.ts, name: verdict.name, msg: verdict.msg, hidden: false, via: transportId };
    state.messages.push(msg);
    if (state.messages.length > L.storeMax) state.messages = state.messages.slice(-L.storeMax);
    saveStore();
    state.stats.displayed++;
    ack(transportId, { ok: true, id: envelope.id });
    o.onMessage && o.onMessage(msg);
    } finally {
      inFlight.delete(envelope.id);
    }
  }

  /* ---------------------------------------------------------------- avvio -- */
  async function start() {
    const keyB64 = o.keyB64 || null;
    if (!keyB64) return state;
    state.keyPresent = true;
    const derived = await deriveEvent(keyB64);
    state.topicId = derived.topicId;
    aesKey = derived.aesKey;
    transports = createTransports(cfg, state.topicId, {
      onRaw: (key, text, tid) => { if (key === 'in') handleRaw(text, tid); },
      onStatus: o.onStatus,
      subscribe: ['in'],        // la LIM ASCOLTA solo i messaggi in arrivo
    });
    hbTimer = setInterval(beat, L.heartbeatMs);
    beat();                                     // primo heartbeat immediato
    return state;
  }

  function setPaused(p) {
    state.paused = !!p;
    saveStorePaused();
    beat();                                     // comunica subito agli hub
  }
  function saveStorePaused() {
    try { localStorage.setItem(LS_STORE + '.paused', state.paused ? '1' : '0'); } catch (_) {}
  }
  function loadPaused() {
    try { return localStorage.getItem(LS_STORE + '.paused') === '1'; } catch (_) { return false; }
  }

  function close() {
    state.closed = true;
    if (hbTimer) clearInterval(hbTimer);
    hbTimer = null;
    transports.closeAll();
  }

  /* hook di test: inietta un envelope grezzo nello STESSO percorso di validazione */
  async function inject(envelopeText, transportId = 'local-inject') {
    await handleRaw(envelopeText, transportId);
  }

  /* ripristino pausa all'avvio (se operatore aveva messo in pausa) */
  state.paused = loadPaused();

  return {
    state,
    start,
    inject,
    setPaused,
    isPaused: () => state.paused,
    hideMessage: (id) => { const m = state.messages.find((x) => x.id === id); if (m) { m.hidden = true; saveStore(); } },
    deleteMessage: (id) => { state.messages = state.messages.filter((x) => x.id !== id); saveStore(); },
    clearAll: () => { state.messages = []; saveStore(); },
    statuses: () => transports.statuses(),
    close,
  };
}