/* ============================================================================
   LIM · CLIENT HUB (js/lim/lim-client.js)
   ----------------------------------------------------------------------------
   Lato PC del laboratorio: pubblica con CONSEGNA CON ACK E FAILOVER, ma con
   UNA SOLA CONNESSIONE ALLA VOLTA: i 30 PC della scuola condividono lo stesso
   IP pubblico e i relay pubblici hanno tetti per IP (ntfy: 60 req/5s + 250
   msg/giorno + 30 SSE; i broker MQTT reggono di più ma non sono infiniti).
   Di conseguenza:
     · si apre il primo trasporto del config (EMQX); si passa al successivo
       SOLO se va offline o non ACKa entro ackMs (failover pigro);
     · su ntfy l'hub è PUBLISH-ONLY (ctx.subscribe = []): niente SSE, niente
       polling → l'esito onesto è "inviato al relay (conferma non disponibile)"
       invece dell'ACK, e lo UI lo dice;
     · clock offset: ogni heartbeat della LIM porta il suo ts; l'offset
       hb.ts − Date.now() firma i messaggi con l'orologio stimato della LIM
       (i PC scolastici hanno l'ora sballata) e un ACK {why:'clock'} con
       limTs permette di correggersi e ritentare UNA volta.

   publishMessage({name, msg, clientId}):
     1. sigilla {cl,n,m,ts=LIM-clock} con AES-GCM + AAD (vedi lim-crypto)
     2. pubblica 'in' sul trasporto attivo; attende ACK (ackMs)
     3. senza ACK → chiude il trasporto e apre il successivo (failover)
     4. esiti: {ok:true, confirmed:true, via}   → "Apparso sulla LIM!"
               {ok:true, confirmed:false, via}  → ntfy: inviato, non verificato
               {ok:false, why/reason}           → rifiuto terminale o guasto
     5. reason 'clock': offset corretto + retry una volta sola

   limState(): 'online' (heartbeat fresco) · 'offline' (blocca l'invio) ·
   'unknown' (trasporto ntfy attivo: heartbeat non osservabile → invio senza
   conferma permesso). limOnline() resta l'alias di 'online'.

   La chiave evento non entra mai nei topic né nei log.
   ========================================================================== */

import { deriveEvent, seal, open } from './lim-crypto.js';
import { createTransport } from './lim-transport.js';
/* config unica: lim.config.js è uno script classico → window.getConfig */
const getConfig = () => window.getConfig();

export const LS_EVENT_KEY = 'lim.eventKey';
export const LS_CLIENT_ID = 'lim.clientId';
export const LS_LAST_SENT = 'lim.lastSent';

/** Chiave evento: prima dal fragment URL (#k=…), poi da localStorage. */
export function readEventKey() {
  try {
    const m = String(location.hash || '').match(/[#&]k=([A-Za-z0-9_-]{22})/);
    if (m) {
      localStorage.setItem(LS_EVENT_KEY, m[1]);
      return m[1];
    }
  } catch (_) {}
  try { return localStorage.getItem(LS_EVENT_KEY); } catch (_) { return null; }
}

/** Sola lettura dall'URL (niente localStorage): usata dai client di test. */
export function readEventKeyFromUrl() {
  try {
    const m = String(location.hash || '').match(/[#&]k=([A-Za-z0-9_-]{22})/);
    return m ? m[1] : null;
  } catch (_) { return null; }
}

/** clientId stabile per questo browser/profilo (la LIM ci applica il rate-limit). */
export function getClientId() {
  try {
    let id = localStorage.getItem(LS_CLIENT_ID);
    if (!id) {
      id = 'c' + (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));
      localStorage.setItem(LS_CLIENT_ID, id);
    }
    return id;
  } catch (_) {
    return 'c-anon';
  }
}

/**
 * @param {object} o { keyB64?, cfg?, onHb?, onStatus? }
 * @returns {Promise<object>} client { publishMessage, limState, limOnline,
 *          isPaused, lastHeartbeatAt, clockOffset, statuses, activeId, close }
 */
export async function createLimClient(o = {}) {
  const cfg = o.cfg || getConfig();
  const L = cfg.limits || {};
  /* chiave: parametro esplicito > URL > localStorage (il receiver LIM fa lo stesso) */
  const keyB64 = o.keyB64 || readEventKeyFromUrl() || (() => { try { return localStorage.getItem(LS_EVENT_KEY); } catch (_) { return null; } })();
  const state = {
    keyPresent: !!keyB64,
    topicId: null,
    aesKey: null,
    lastHeartbeatAt: 0,
    clockOffset: 0,
    paused: false,
    lastHbPayload: null,
    closed: false,
  };
  const emptyTransports = { statuses: () => ({}), closeAll: () => {} };
  if (!keyB64) {
    return {
      ...state,
      transports: emptyTransports,
      publishMessage: async () => ({ ok: false, reason: 'no-key' }),
      limState: () => 'offline',
      limOnline: () => false,
      isPaused: () => false,
      activeId: () => null,
      close: () => {},
    };
  }

  const derived = await deriveEvent(keyB64);
  state.topicId = derived.topicId;
  state.aesKey = derived.aesKey;

  /* ---- ACK in attesa: id → { resolve, timer } ---- */
  const ackWaiters = new Map();
  const waitAck = (id, ms) => new Promise((resolve) => {
    const timer = setTimeout(() => { ackWaiters.delete(id); resolve(null); }, ms);
    ackWaiters.set(id, { resolve, timer });
  });

  /* finestra di freschezza dell'header: anti-replay tardivo (± maxAge+skew) */
  const winMs = (L.maxAgeMs || 300000) + (L.clockSkewMs || 300000);

  const onRaw = async (key, text) => {
    if (state.closed) return;
    let envelope, payload;
    try { ({ envelope, payload } = await open(state.aesKey, text)); }
    catch (_) { return; }                                  // non decifrabile: scarta
    /* freschezza del ts DENTRO l'header (non solo ora di arrivo): un ACK/heart
       replayato dopo la finestra non deve muovere nemmeno lo stato */
    if (Math.abs(Date.now() - envelope.ts) > winMs) return;
    if (key === 'ack') {
      if (!payload || typeof payload.id !== 'string') return;
      const w = ackWaiters.get(payload.id);
      if (w) { clearTimeout(w.timer); ackWaiters.delete(payload.id); w.resolve(payload); }
    } else if (key === 'hb') {
      state.lastHeartbeatAt = Date.now();
      state.paused = !!payload.paused;
      state.lastHbPayload = payload;
      /* offset di clock: l'orologio della LIM stimato dall'esterno */
      if (typeof payload.ts === 'number') state.clockOffset = payload.ts - Date.now();
      o.onHb && o.onHb({ at: state.lastHeartbeatAt, paused: state.paused, ts: envelope.ts, clockOffset: state.clockOffset });
    }
  };

  /* ---- UN trasporto alla volta (failover pigro) ---- */
  const specs = cfg.transports || [];
  let openIdx = 0;
  let active = null;                                      // { spec, t }

  function closeActive() {
    if (active) { try { active.t.close(); } catch (_) {} active = null; }
  }
  async function getActive() {
    if (active && active.t.status() !== 'offline') return active;
    closeActive();
    if (openIdx >= specs.length) return null;
    const spec = specs[openIdx++];
    /* ntfy: publish-only (zero SSE/polling per IP condiviso); MQTT: ascolta
       ack+hb (una sola connessione MQTT, più subscribe multiplexati) */
    const subscribe = spec.kind === 'ntfy' ? [] : ['ack', 'hb'];
    const t = createTransport(spec, {
      topicId: state.topicId, cfg, onRaw,
      onStatus: o.onStatus,
      subscribe,
    });
    active = { spec, t };
    /* non pubblicare su un MQTT ancora "connecting": attendiamo l'esito del
       primo tentativo (online → usalo; offline → failover immediato) */
    if (spec.kind === 'mqtt') {
      const waitMs = L.connectWaitMs || 4000;
      const t0 = Date.now();
      while (t.status() === 'connecting' && Date.now() - t0 < waitMs) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    return active;
  }

  const publishMessage = async ({ name, msg, clientId }) => {
    if (state.closed) return { ok: false, reason: 'closed' };
    if (!state.aesKey) return { ok: false, reason: 'no-key' };
    const ackMs = L.ackMs || 3000;
    let clockRetried = false;

    for (;;) {
      const act = await getActive();
      if (!act) return { ok: false, reason: 'no-transport' };
      const envelope = await seal(state.aesKey, {
        cl: String(clientId || getClientId()),
        n: String(name),
        m: String(msg),
        ts: Date.now() + state.clockOffset,               // ora stimata della LIM
      });
      const text = JSON.stringify(envelope);
      let sent = false;
      try {
        await act.t.publish('in', text);
        sent = true;
      } catch (e) {
        const code = e && e.code;
        if (code === 'rate-limited' || code === 'budget-exhausted') {
          return { ok: false, reason: code === 'budget-exhausted' ? 'relay-budget' : 'relay-saturated', via: act.spec.id };
        }
        sent = false;                                     // guasto → failover
      }
      if (!sent) { closeActive(); continue; }
      /* ntfy publish-only: nessun ascolto → nessuna conferma possibile.
         L'esito onesto: inviato al relay, non verificato. */
      if (act.spec.kind === 'ntfy') return { ok: true, confirmed: false, via: act.spec.id };

      const ack = await waitAck(envelope.id, ackMs);
      if (!ack) { closeActive(); continue; }              // nessun ACK → failover
      if (ack.ok === true) return { ok: true, confirmed: true, via: act.spec.id };
      if (ack.why === 'clock' && typeof ack.limTs === 'number' && !clockRetried) {
        state.clockOffset = ack.limTs - Date.now();       // orologio LIM reale
        clockRetried = true;
        continue;                                         // retry UNA volta
      }
      return { ok: false, reason: String(ack.why || 'rejected'), via: act.spec.id };
    }
  };

  const limState = () => {
    if (state.closed) return 'offline';
    const staleMs = L.heartbeatStaleMs || 25000;
    if (state.lastHeartbeatAt > 0) {
      return (Date.now() - state.lastHeartbeatAt) < staleMs ? 'online' : 'offline';
    }
    /* mai visto un heartbeat: se il trasporto attivo è ntfy lo stato della LIM
       NON è osservabile (SSE può non partire: budget o relay irraggiungibile)
       → 'unknown': l'invio resta possibile ma onestamente non confermato */
    if (active && active.spec.kind === 'ntfy') return 'unknown';
    return 'offline';
  };

  const close = () => {
    state.closed = true;
    for (const w of ackWaiters.values()) clearTimeout(w.timer);
    ackWaiters.clear();
    closeActive();
  };

  return {
    keyPresent: state.keyPresent,
    topicId: state.topicId,
    publishMessage,
    limState,
    limOnline: () => limState() === 'online',
    isPaused: () => state.paused,
    hbSeen: () => state.lastHeartbeatAt > 0,
    get lastHeartbeatAt() { return state.lastHeartbeatAt; },
    get clockOffset() { return state.clockOffset; },
    get lastHbPayload() { return state.lastHbPayload; },
    statuses: () => (active ? { [active.spec.id]: active.t.status() } : {}),
    activeId: () => (active ? active.spec.id : null),
    /* apre SUBITO il primo trasporto (il pannello lo chiama all'apertura):
       senza connessione non c'è heartbeat da vedere. Ritorna null SOLO se
       davvero non c'è trasporto; se il primo fallisce (firewall!) il client
       avanza da solo fino al primo raggiungibile, con un limite di tentativi. */
    connect: async () => {
      for (let i = 0; i < specs.length; i++) {
        const a = await getActive();
        if (a) {
          if (a.t.status() === 'online') return a.spec.id;
          if (a.spec.kind === 'ntfy') return a.spec.id;   // publish-only: ok
        }
        closeActive();
      }
      return null;
    },
    close,
  };
}