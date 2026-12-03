/* ============================================================================
   LIM · CRITTOGRAFIA EVENTO (js/lim/lim-crypto.js)
   ----------------------------------------------------------------------------
   La chiave evento (128 bit, generata da scripts/make_event_links.mjs) NON
   finisce mai nei topic né nei log: viaggia solo nel fragment dell'URL
   (#k=…) e vive in localStorage. Da essa, via HKDF-SHA256 (RFC 5869,
   implementato a mano con HMAC-SHA256 di WebCrypto — così funziona ovunque,
   anche dove crypto.subtle.deriveKey('HKDF') non esiste ancora):

     · topicId  = HKDF(key, info "lim-topic-v1") → 8 byte → 16 cifre esadecimali
       → i topic dei relay diventano `limmsg/<topicId>/in|ack|hb`: chi non ha
       la chiave non sa nemmeno CHE topic guardare (i relay pubblici sono
       leggibili da chiunque, wildcard incluse).
     · aesKey   = HKDF(key, info "lim-aes-v1") → 32 byte → AES-GCM 256.

   Ogni messaggio/ACK/heartbeat è un envelope JSON:
     { v: 1, id: <uuid>, ts: <ms epoch>, c: <base64url(nonce||AES-GCM-ct)> }
   con dentro (cifra) { cl, n, m, ts } — timestamp DENTRO il cifrato, così non
   è manomipolabile. La LIM scarta ciò che non decifra, è più vecchio di
   ~2 minuti (MAX_AGE_MS, in lim.config.js) o è un replay (id già visto).

   La chiave non compare MAI in: topic, envelope in chiaro, console, log.
   Modulo puro ESM: browser + Node (test in scripts/test_lim.mjs).
   ========================================================================== */

const enc = new TextEncoder();
const dec = new TextDecoder();

/* ---------------------------------------------------------------- base64url */
export function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlToBytes(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ------------------------------------------------------------------- chiave */
/** Chiave evento casuale 128 bit → base64url (22 caratteri). */
export function randomEventKey() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return b64urlFromBytes(b);
}

/** base64url (22 car) → Uint8Array(16); lancia .code 'bad-key-format' se errata. */
export function eventKeyToBytes(keyB64) {
  let bytes;
  try { bytes = b64urlToBytes(keyB64); }
  catch (_) { throw Object.assign(new Error('chiave evento non base64url'), { code: 'bad-key-format' }); }
  if (bytes.length !== 16) throw Object.assign(new Error('formato chiave evento non valido (attesi 16 byte, avuti ' + bytes.length + ')'), { code: 'bad-key-format' });
  return bytes;
}

/* ------------------------------------------------------------- HKDF-SHA256 */
async function hmacRaw(keyBytes, dataBytes) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, dataBytes));
}
/** HKDF extract-and-expand (RFC 5869), un solo blocco T(1) basta per L≤32. */
async function hkdf(ikm, saltStr, infoStr, outLen) {
  const salt = enc.encode(saltStr);
  const prk = await hmacRaw(salt, ikm);                       // extract
  const info = enc.encode(infoStr + '\x01');                  // expand, T(1)
  const okmFull = await hmacRaw(prk, info);
  if (outLen > okmFull.length) throw new Error('hkdf: outLen non supportato (>32)');
  return okmFull.slice(0, outLen);
}

/* ------------------------------------------------------------- derivazione */
const SALT = 'lim-event-v1';

/**
 * Deriva i materiali evento dalla chiave base64url.
 * @returns {Promise<{topicId: string, aesKey: CryptoKey, keyBytes: Uint8Array}>}
 */
export async function deriveEvent(keyB64) {
  const keyBytes = eventKeyToBytes(keyB64);
  const topicBytes = await hkdf(keyBytes, SALT, 'lim-topic-v1', 8);
  const aesBytes = await hkdf(keyBytes, SALT, 'lim-aes-v1', 32);
  const topicId = [...topicBytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const aesKey = await crypto.subtle.importKey('raw', aesBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { topicId, aesKey, keyBytes };
}

/* ----------------------------------------------------------- seal / open */
/**
 * Sigilla un payload JSON in envelope {v,id,ts,c}.
 * @param {CryptoKey} aesKey
 * @param {object} payload  es. { cl, n, m, ts } oppure { ok: true, id }
 */
export async function seal(aesKey, payload) {
  const data = enc.encode(JSON.stringify(payload));
  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, data));
  const joined = new Uint8Array(nonce.length + ct.length);
  joined.set(nonce, 0);
  joined.set(ct, nonce.length);
  return {
    v: 1,
    id: (crypto.randomUUID ? crypto.randomUUID() : b64urlFromBytes(crypto.getRandomValues(new Uint8Array(16)))),
    ts: Date.now(),
    c: b64urlFromBytes(joined),
  };
}

/**
 * Apre un envelope. Lancia Error con .code:
 * 'bad-format' (struttura), 'bad-key' (GCM non verifica: chiave errata o
 * dato manomesso), 'bad-json' (payload interno corrotto).
 */
export async function open(aesKey, envelope) {
  let env = envelope;
  if (typeof env === 'string') {
    try { env = JSON.parse(env); } catch (_) { throw Object.assign(new Error('envelope non JSON'), { code: 'bad-format' }); }
  }
  if (!env || typeof env !== 'object' || env.v !== 1 || typeof env.id !== 'string' || typeof env.ts !== 'number' || typeof env.c !== 'string') {
    throw Object.assign(new Error('struttura envelope non valida'), { code: 'bad-format' });
  }
  let raw;
  try { raw = b64urlToBytes(env.c); } catch (_) { throw Object.assign(new Error('c non base64url'), { code: 'bad-format' }); }
  if (raw.length <= 13) throw Object.assign(new Error('c too short'), { code: 'bad-format' });
  const nonce = raw.slice(0, 12);
  const ct = raw.slice(12);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ct);
  } catch (_) {
    throw Object.assign(new Error('decrittifica fallita (chiave errata o manomissione)'), { code: 'bad-key' });
  }
  let payload;
  try { payload = JSON.parse(dec.decode(plain)); } catch (_) { throw Object.assign(new Error('payload interno non JSON'), { code: 'bad-json' }); }
  if (!payload || typeof payload !== 'object') throw Object.assign(new Error('payload interno non oggetto'), { code: 'bad-json' });
  return { envelope: env, payload };
}