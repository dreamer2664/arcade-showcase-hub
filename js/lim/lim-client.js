/* ============================================================================
   LIM · CLIENT HUB (js/lim/lim-client.js)
   ----------------------------------------------------------------------------
   Lato PC del laboratorio: pubblica con CONSEGNA CON ACK E FAILOVER.

   publishMessage({name, msg, clientId}):
     1. sigilla {cl,n,m,ts} con AES-GCM (chiave derivata dalla chiave evento)
     2. pubblica l'envelope sul primo trasporto sano ('in')
     3. attende l'ACK della LIM (~3 s) sull'topic 'ack' (in ascolto su TUTTI
        i trasporti: la LIM acknowledge sul trasporto da cui ha ricevuto)
     4. senza ACK → riprova sul trasporto successivo (failover)
     5. ACK {ok:true}            → "Apparso sulla LIM!"
        ACK {ok:false, why:...}  → rifiuto TERMINALE (filtered/ratelimit/paused/
                                   duplicate): non ha senso ritentare altrove
        nessun ACK su tutti      → { ok:false, reason:'no-ack' }

   Heartbeat: la LIM ne pubblica uno ogni 10 s (con eventuale flag "paused").
   limOnline() = vero se l'ultimo heartbeat è arrivato da < heartbeatStaleMs.
   L'hub BLOCCA l'invio quando la LIM non è raggiungibile (requisito).

   La chiave evento non entra mai nei topic né nei log: qui vive solo come
   materiali derivati (topicId + AES-GCM key).
   ========================================================================== */

import { deriveEvent, seal, open } from './lim-crypto.js';
import { createTransports } from './lim-transport.js';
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
 * @returns {Promise<object>} client { publishMessage, limOnline, isPaused,
 *          lastHeartbeatAt, transports, close, topicId, keyPresent }
 */
export async function createLimClient(o = {}) {
  const cfg = o.cfg || getConfig();
  /* chiave: parametro esplicito > URL > localStorage (il receiver LIM fa lo stesso) */
  const keyB64 = o.keyB64 || readEventKeyFromUrl() || (() => { try { return localStorage.getItem(LS_EVENT_KEY); } catch (_) { return null; } })();
  const state = {
    keyPresent: !!keyB64,
    topicId: null,
    aesKey: null,
    lastHeartbeatAt: 0,
    paused: false,
    lastHbPayload: null,
    closed: false,
  };
  if (!keyB64) {
    return {
      ...state,
      transports: { list: [], byId: {}, statuses: () => ({}), closeAll: () => {} },
      publishMessage: async () => ({ ok: false, reason: 'no-key' }),
      limOnline: () => false,
      isPaused: () => false,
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

  const onRaw = async (key, text) => {
    if (state.closed) return;
    try {
      const { envelope, payload } = await open(state.aesKey, text);
      if (key === 'ack') {
        const w = payload && payload.id && ackWaiters.get(payload.id);
        if (w) { clearTimeout(w.timer); ackWaiters.delete(payload.id); w.resolve(payload); }
      } else if (key === 'hb') {
        /* staleness calcolata sull'orario LOCALE di ricezione (clock LIM ignoto) */
        state.lastHeartbeatAt = Date.now();
        state.paused = !!payload.paused;
        state.lastHbPayload = payload;
        o.onHb && o.onHb({ at: state.lastHeartbeatAt, paused: state.paused, ts: envelope.ts });
      }
    } catch (_) { /* envelope non decifrabile/non nostro: scarta in silenzio */ }
  };

  const transports = createTransports(cfg, state.topicId, {
    onRaw,
    onStatus: o.onStatus,
    subscribe: ['ack', 'hb'],   // l'hub ASCOLTA solo ACK e heartbeat (no 'in': non gli serve)
  });

  /* ---- pulizia waiters alla chiusura ---- */
  const close = () => {
    state.closed = true;
    for (const w of ackWaiters.values()) clearTimeout(w.timer);
    ackWaiters.clear();
    transports.closeAll();
  };

  const publishMessage = async ({ name, msg, clientId }) => {
    if (state.closed) return { ok: false, reason: 'closed' };
    if (!state.aesKey) return { ok: false, reason: 'no-key' };
    const envelope = await seal(state.aesKey, {
      cl: String(clientId || getClientId()),
      n: String(name),
      m: String(msg),
      ts: Date.now(),
    });
    const text = JSON.stringify(envelope);
    const ackMs = (cfg.limits && cfg.limits.ackMs) || 3000;

    for (const t of transports.list) {
      if (t.status() === 'offline') continue;         // sano = non offline
      let sent = false;
      try { await t.publish('in', text); sent = true; } catch (_) { sent = false; }
      if (!sent) continue;                            // errore di publish → next
      const ack = await waitAck(envelope.id, ackMs);
      if (!ack) continue;                             // nessun ACK → failover
      if (ack.ok === true) return { ok: true, via: t.id };
      return { ok: false, reason: String(ack.why || 'rejected'), via: t.id };  // rifiuto terminale
    }
    return { ok: false, reason: 'no-ack' };
  };

  return {
    ...state,
    transports,
    publishMessage,
    limOnline: () => !state.closed && state.lastHeartbeatAt > 0 && (Date.now() - state.lastHeartbeatAt) < ((cfg.limits && cfg.limits.heartbeatStaleMs) || 25000),
    isPaused: () => state.paused,
    get lastHeartbeatAt() { return state.lastHeartbeatAt; },
    close,
  };
}