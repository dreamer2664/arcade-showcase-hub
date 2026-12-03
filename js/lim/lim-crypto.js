/* ============================================================================
   LIM · CRITTOGRAFIA EVENTO (js/lim/lim-crypto.js)
   ----------------------------------------------------------------------------
   La chiave evento (128 bit, generata da scripts/make_event_links.mjs) NON
   finisce mai nei topic né nei log: viaggia solo nel fragment dell'URL
   (#k=…) e vive in localStorage. Da essa, via HKDF-SHA256 (RFC 5869,
   implementato con HMAC-SHA256 di WebCrypto), deriviamo:

     · topicId  = HKDF(key, info "lim-topic-v1") → 8 byte → 16 cifre esadecimali
       → i topic dei relay diventano `limmsg/<topicId>/in|ack|hb`: chi non ha
         la chiave non sa nemmeno CHE topic guardare (i relay pubblici sono
         leggibili da chiunque, wildcard incluse).
     · aesKey   = HKDF(key, info "lim-aes-v1") → 32 byte → AES-GCM 256.

   Perché HKDF fatto a mano (scelta PRUDENZIALE, non "manca ovunque"):
   WebCrypto nativo NON espone HKDF in deriveKey/deriveBits nei browser
   moderni (la spec è in lavorazione: MDN/w3c WICG); HMAC-SHA256 di
   crypto.subtle invece c'è da sempre e ovunque. Un'implementazione sopra
   l'HMAC nativo è quindi portabile al 100% e AUDITABILE contro i vettori
   ufficiali RFC 5869 (vedi scripts/test_lim_unit.mjs: PRK dei TC1/TC2/TC3 +
   OKM del TC1 multi-blocco). È una scelta di prudenza, non una limitazione.

   OGNI envelope è cifrato con **AAD (additional authenticated data)**:
   {v, id, ts} dell'header entrano nel MAC di AES-GCM. Conseguenza:
   ri-pubblicare lo STESSO ciphertext cambiando id/ts/v (replay mirato contro
   il dedup, che legge l'header in chiaro) fallisce la verifica GCM → scarta.
   L'integrità dell'header è quindi criptografica, non solo di convenzione.

   Envelope in transito:
     { v: 1, id: <uuid>, ts: <ms epoch>, c: <base64url(nonce||AES-GCM-ct)> }
   con dentro (cifra) { cl, n, m, ts } — il timestamp DENTRO il cifrato, non
   manomipolabile. La LIM scarta ciò che non decifra, è fuori finestra (±5 min
   in lim.config.js) o è un replay (id già visto).

   La chiave non compare MAI in: topic, envelope in chiaro, console, log.
   Modulo puro ESM: browser + Node (test in scripts/test_lim_unit.mjs).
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
function concat(...parts) {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** HKDF-Extract (RFC 5869 §2.2): PRK = HMAC-Hash(salt, IKM). Esportato per
    i vettori di test RFC (salt vuoto = 32 zero, come da spec). */
export async function hkdfExtract(ikm, salt) {
  let saltBytes = (salt === undefined || salt === null) ? new Uint8Array(32) : salt;
  /* saltVuoto (lunghezza 0) = 32 zero anche qui: WebCrypto rifiuta chiavi
     HMAC di lunghezza zero ("Zero-length key is not supported") */
  if (saltBytes.length === 0) saltBytes = new Uint8Array(32);
  return hmacRaw(saltBytes, ikm);
}

/** HKDF completo (extract + expand multi-blocco, RFC 5869 §2.3):
    T(i) = HMAC-Hash(PRK, T(i-1) || info || i), OKM = T(1)||T(2)||… troncato a L.
    Il loop multi-blocco è quello verificato dai vettori RFC (L=42 → 2 blocchi). */
export async function hkdf(ikm, saltStr, infoStr, outLen) {
  const toBytes = (x) => (x == null ? new Uint8Array(0) : (typeof x === 'string' ? enc.encode(x) : x));
  const ikmBytes = toBytes(ikm);
  /* RFC 5869: salt non fornito (o vuoto) = 32 zero; WebCrypto rifiuta chiave
     HMAC di lunghezza zero, e la spec dice esplicitamente come riempirla */
  const saltBytes = toBytes(saltStr);
  const salt = saltBytes.length ? saltBytes : new Uint8Array(32);
  const info = toBytes(infoStr);
  const prk = await hkdfExtract(ikmBytes, salt);
  const okm = [];
  let prev = new Uint8Array(0);
  let got = 0;
  for (let i = 1; got < outLen; i++) {
    prev = await hmacRaw(prk, concat(prev, info, new Uint8Array([i])));
    okm.push(prev);
    got += prev.length;
  }
  return concat(...okm).slice(0, outLen);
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

/* --------------------------------------------------------------- AAD header */
/** Byte autenticati dell'header: {v,id,ts} in ordine fisso. Usati come AAD in
    seal E in open: manomettere anche SOLO l'id rende il ciphertext non
    verificabile (replay con id diverso → scarta). */
export function envelopeAad(env) {
  return enc.encode(JSON.stringify({ v: env.v, id: env.id, ts: env.ts }));
}

/* ------------------------------------------------------------- seal / open */
/**
 * Sigilla un payload JSON in envelope {v,id,ts,c} con AAD = header {v,id,ts}.
 * @param {CryptoKey} aesKey
 * @param {object} payload  es. { cl, n, m, ts } oppure { ok: true, id }
 */
export async function seal(aesKey, payload) {
  const header = {
    v: 1,
    id: (crypto.randomUUID ? crypto.randomUUID() : b64urlFromBytes(crypto.getRandomValues(new Uint8Array(16)))),
    ts: Date.now(),
  };
  const data = enc.encode(JSON.stringify(payload));
  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: envelopeAad(header) }, aesKey, data));
  const joined = new Uint8Array(nonce.length + ct.length);
  joined.set(nonce, 0);
  joined.set(ct, nonce.length);
  return { ...header, c: b64urlFromBytes(joined) };
}

/**
 * Apre un envelope. Lancia Error con .code:
 * 'bad-format' (struttura), 'bad-key' (GCM non verifica: chiave errata, dato
 * manomesso O header {v,id,ts} non coerente con l'AAD col quale è stato
 * cifrato), 'bad-json' (payload interno corrotto).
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
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: envelopeAad(env) }, aesKey, ct);
  } catch (_) {
    throw Object.assign(new Error('decrittifica fallita (chiave errata, manomissione o header incoerente)'), { code: 'bad-key' });
  }
  let payload;
  try { payload = JSON.parse(dec.decode(plain)); } catch (_) { throw Object.assign(new Error('payload interno non JSON'), { code: 'bad-json' }); }
  if (!payload || typeof payload !== 'object') throw Object.assign(new Error('payload interno non oggetto'), { code: 'bad-json' });
  return { envelope: env, payload };
}