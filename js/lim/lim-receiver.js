/* ============================================================================
   LIM · RECEIVER (js/lim/lim-receiver.js) — la LIM è l'AUTORITÀ
   ----------------------------------------------------------------------------
   Ascolta su TUTTI i trasporti insieme (dedup per UUID), poi per ogni
   envelope in arrivo:

     1. decifra (AES-GCM + AAD)     → ciò che non decifra sparisce in silenzio
     2. freschezza header           → fuori finestra ±5 min: ACK {why:'clock'}
                                       con limTs (l'hub corregge l'offset e
                                       ritenta) invece del silenzio
     3. forma                       → {cl,n,m,ts} corretti e entro le lunghezze
     4. dedup                       → id già visto: NON mostra, ma RI-ACKka
     5. filtro moderazione          → lo STESSO modulo dell'hub (lim-filter.js)
     6. rate-limit                  → per-clientId, globale al minuto, e
                                       ABUSE-PAUSE: troppi rifiuti in 30 s →
                                       pausa automatica 60 s con avviso LIM
     7. testo identico ripetuto     → soppresso (ACK 'duplicate')
     8. accetta                     → store localStorage (ultimi 100), ACK
                                      {ok:true} sul trasporto da cui è arrivato

   HEARTBEAT CON BUDGET (ntfy.sh limita PER IP: 250 msg/giorno): il beat va
   sui trasporti MQTT che stanno online; su ntfy SOLO se tutti gli MQTT sono
   giù, al massimo 1 ogni ntfyHbMinMs (≥60 s) e solo se il budget del
   trasporto lo consente (canSpend('heartbeat'), con riserva per i messaggi).

   PROBE (TEST RETE dell'hub): la LIM ascolta anche 'probe' e risponde sullo
   STESSO trasporto con {ok:true, limTs} → l'hub misura la latenza end-to-end
   per singolo trasporto prima dell'evento.

   I rifiuti ricevono un ACK {ok:false, why} TERMINALE: filtered/ratelimit/
   paused/duplicate/clock. "no-ack" resta solo per i guasti di trasporto veri.

   Testo mostrato SOLO via textContent (responsabilità della pagina); qui
   restituiamo solo dati puri.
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
    pausedBy: null,               // 'operator' | 'abuse' | null
    messages: [],                 // [{id, ts, name, msg, hidden, via}] dal più vecchio al più nuovo
    seen: new Set(),
    stats: { received: 0, badFormat: 0, stale: 0, clockRejected: 0, dup: 0, badShape: 0, filtered: 0, ratelimited: 0, paused: 0, dupText: 0, abusePauses: 0, probe: 0, displayed: 0, ackSent: 0, ackSkipped: 0, hbSent: 0, loops: 0, loopsBy: {} },
    closed: false,
  };
  const lastPerClient = new Map();   // clientId → ts ultimo accettato
  const globalWindow = [];           // ts accettati negli ultimi 60 s
  const rejectStamps = [];           // ts dei rifiuti filtered/ratelimit (abuse pause)
  const inFlight = new Set();        // id in elaborazione (race mqtt+ntfy)
  let lastTextKey = null;            // ultimo testo ACCETTATO (soppressione duplicati)
  let hbTimer = null;
  let abuseTimer = null;
  let lastNtfyHbAt = 0;
  const recentAccepts = [];   // timestamp accettati (finestra mobile 60 s, per il budget)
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
    /* ntfy publish-only: l'hub NON ascolta l'ACK → mandarlo brucerebbe 1
       msg/giorno di quota per ogni messaggio (a nulla). Default: si salta →
       1 msg per loop invece di 2 (capacità raddoppiata). Il loop resta
       «completato lato LIM»; l'hub mostra l'esito onesto «inviato, conferma
       non disponibile». Config: ntfy.skipAckWhenPublishOnly=false per riattivarlo. */
    const t = transports.byId[transportId];
    if (t && t.kind === 'ntfy' && (cfg.ntfy?.skipAckWhenPublishOnly !== false)) {
      state.stats.ackSkipped++;
      return;
    }
    try {
      const env = await seal(aesKey, payload);
      await transports.byId[transportId]?.publish('ack', JSON.stringify(env));
      state.stats.ackSent++;
    } catch (_) { /* ACK perso: l'hub ritenterà; il dedup coverà */ }
  };

  /* ------------------------------------------------------------- heartbeat */
  /* BEAT CON BUDGET: prima i MQTT online; ntfy solo se NON c'è nessun MQTT
     online, throttled ≥ ntfyHbMinMs e solo con budget disponibile. */
  async function beat() {
    if (state.closed || !aesKey) return;
    const payload = { ts: Date.now(), paused: state.paused };
    const now = Date.now();
    const online = transports.list.filter((t) => t.status() === 'online');
    let targets = online.filter((t) => t.kind === 'mqtt');
    if (targets.length === 0) {
      const n = transports.list.find((t) => t.kind === 'ntfy');
      let hbMin = Math.max(60000, L.ntfyHbMinMs || 60000);
      /* BUDGET: a 1 heartbeat/min l'ntfy (250 msg/giorno per IP) si svuota in
         ~3,5 h di evento. Oltre il 50% della quota il gap si allarga a 5 min
         (vedi REPORT_LOOP_BUDGET.md: f_R del modello). */
      if (n && typeof n.usage === 'function') {
        const u = n.usage();
        if (u && u.cap && u.dayCount > u.cap / 2) hbMin = Math.max(hbMin, 300000);
      }
      if (n && now - lastNtfyHbAt >= hbMin && typeof n.canSpend === 'function' && n.canSpend('heartbeat')) {
        targets = [n];
      }
    }
    if (targets.length === 0) { o.onHb && o.onHb({ paused: state.paused, at: now }); return; }
    /* publish IN PARALLELO sui target: uno lento/morto non ritarda gli altri */
    const results = await Promise.allSettled(targets.map(async (t) => {
      const env = await seal(aesKey, payload);
      await t.publish('hb', JSON.stringify(env));
      if (t.kind === 'ntfy') lastNtfyHbAt = Date.now();
    }));
    state.stats.hbSent += results.filter((r) => r.status === 'fulfilled').length;
    o.onHb && o.onHb({ paused: state.paused, at: Date.now() });
  }

  /* ------------------------------------------------------------- rate-limit */
  function rateCheck(clientId, now) {
    const last = lastPerClient.get(clientId) || 0;
    if (now - last < L.perClientMs) return 'per-client';
    while (globalWindow.length && now - globalWindow[0] > 60000) globalWindow.shift();
    if (globalWindow.length >= (L.globalPerMin || 20)) return 'global';
    return null;
  }

  /* ----------------------------------------------------------- abuse pause */
  function noteReject(now) {
    rejectStamps.push(now);
    while (rejectStamps.length && now - rejectStamps[0] > (L.abuseWindowMs || 30000)) rejectStamps.shift();
    if (rejectStamps.length >= (L.abuseRejects || 8) && !state.paused) {
      state.paused = true;
      state.pausedBy = 'abuse';
      state.stats.abusePauses++;
      if (abuseTimer) clearTimeout(abuseTimer);
      abuseTimer = setTimeout(() => {
        abuseTimer = null;
        if (state.pausedBy === 'abuse') { state.paused = false; state.pausedBy = null; saveStorePaused(); beat(); }
      }, L.abusePauseMs || 60000);
      beat();                                       // comunica subito la pausa
    }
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
      /* fuori finestra: ORA rispondiamo esplicitamente così l'hub (che ha
         l'orologio sballato) corregge l'offset da limTs e ritenta una volta */
      state.stats.stale++;
      state.stats.clockRejected++;
      ack(transportId, { ok: false, id: envelope.id, why: 'clock', limTs: Date.now() });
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

      /* pausa (operatore o abuse): rifiuto terminale gentile */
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
        noteReject(Date.now());
        return;
      }

      /* rate-limit dell'autorità */
      const why = rateCheck(cl, now);
      if (why) {
        state.stats.ratelimited++;
        ack(transportId, { ok: false, id: envelope.id, why: 'ratelimit' });
        noteReject(Date.now());
        return;
      }

      /* soppressione testi/nomi identici ripetuti (anti "muro" da devtools) */
      const textKey = (verdict.name + '||' + verdict.msg).toLowerCase().trim();
      if (lastTextKey && textKey === lastTextKey) {
        state.stats.dupText++;
        ack(transportId, { ok: false, id: envelope.id, why: 'duplicate' });
        return;
      }

      /* — ACCETTATO — */
      lastPerClient.set(cl, now);
      globalWindow.push(now);
      lastTextKey = textKey;
      state.seen.add(envelope.id);
      /* tetto MEMORIA: il Set è in ordine di inserimento → elimina i più vecchi */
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
      /* 1 LOOP (lato LIM) = messaggio accettato e mostrato: il pannello admin
         lo mostra in tempo reale (totale + per trasporto). Definizione completa
         (con ACK ricevuto dall'hub) in REPORT_LOOP_BUDGET.md. */
      state.stats.loops++;
      state.stats.loopsBy[transportId] = (state.stats.loopsBy[transportId] || 0) + 1;
      recentAccepts.push(Date.now());
      if (recentAccepts.length > 200) recentAccepts.splice(0, recentAccepts.length - 200);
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
      onRaw: (key, text, tid) => {
        if (key === 'in') { handleRaw(text, tid); return; }
        if (key === 'probe') { handleProbe(text, tid); }
      },
      onStatus: o.onStatus,
      subscribe: ['in', 'probe'],
    });
    hbTimer = setInterval(beat, L.heartbeatMs);
    beat();
    return state;
  }

  /* PROBE (TEST RETE dell'hub): risposta sullo STESSO trasporto, con il suo
     orologio (limTs): l'hub misura la latenza per singolo trasporto */
  async function handleProbe(text, transportId) {
    if (state.closed) return;
    let envelope, payload;
    try { ({ envelope, payload } = await open(aesKey, text)); }
    catch (_) { return; }
    if (!payload || payload.probe !== 1) return;
    state.stats.probe++;
    try {
      const env = await seal(aesKey, { ok: true, id: envelope.id, limTs: Date.now(), probe: true });
      await transports.byId[transportId]?.publish('probe', JSON.stringify(env));
    } catch (_) { /* probe perso: l'hub mostra rosso e va avanti */ }
  }

  function setPaused(p, by) {
    state.paused = !!p;
    state.pausedBy = p ? (by || 'operator') : null;
    if (!p && abuseTimer) { clearTimeout(abuseTimer); abuseTimer = null; }
    saveStorePaused();
    beat();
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
    if (abuseTimer) clearTimeout(abuseTimer);
    abuseTimer = null;
    transports.closeAll();
  }

  /* hook di test (a livello di modulo, non su window): inietta un envelope
     grezzo nello STESSO percorso di validazione della ricezione reale */
  async function inject(envelopeText, transportId = 'local-inject') {
    await handleRaw(envelopeText, transportId);
  }

  state.paused = loadPaused();
  if (state.paused) state.pausedBy = 'operator';

  /* BUDGET in tempo reale per il pannello admin: loop completati (totale e
     per trasporto), uso ntfy (msg oggi vs cap + riserva), accettati/min. */
  function budgetInfo() {
    const n = (transports.list || []).find((t) => t.kind === 'ntfy') || null;
    const u = n && typeof n.usage === 'function' ? n.usage() : null;
    const cutoff = Date.now() - 60000;
    while (recentAccepts.length && recentAccepts[0] < cutoff) recentAccepts.shift();
    return {
      loops: state.stats.loops,
      loopsBy: { ...state.stats.loopsBy },
      ackSkipped: state.stats.ackSkipped,
      ackSent: state.stats.ackSent,
      ntfy: u ? { ...u } : null,
      reserveLoops: (cfg.budget && cfg.budget.emergencyReserveLoops) || 30,
      globalPerMin: L.globalPerMin || 20,
      recentAccepts: recentAccepts.length,
    };
  }

  return {
    state,
    start,
    inject,
    budgetInfo,
    setPaused,
    isPaused: () => state.paused,
    pausedBy: () => state.pausedBy,
    hideMessage: (id) => { const m = state.messages.find((x) => x.id === id); if (m) { m.hidden = true; saveStore(); } },
    deleteMessage: (id) => { state.messages = state.messages.filter((x) => x.id !== id); saveStore(); },
    clearAll: () => { state.messages = []; saveStore(); },
    statuses: () => transports.statuses(),
    close,
  };
}
