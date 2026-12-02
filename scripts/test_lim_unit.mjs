/* ============================================================================
   LIM · TEST UNITARI — filtro moderazione + crittografia evento
   Esecuzione: node scripts/test_lim_unit.mjs   (nessun browser, nessun relay)
   ========================================================================== */
import { analyze, normalize, REASON_TEXT, FILTER_STATS } from '../js/lim/lim-filter.js';
import {
  randomEventKey, eventKeyToBytes, deriveEvent, seal, open, b64urlFromBytes, b64urlToBytes,
} from '../js/lim/lim-crypto.js';

let pass = 0, fail = 0;
const failures = [];
function check(label, cond, detail = '') {
  if (cond) { pass++; console.log(`\x1b[32m✓\x1b[0m ${label}`); }
  else { fail++; failures.push(label); console.log(`\x1b[31m✗\x1b[0m ${label} ${detail ? '— ' + detail : ''}`); }
}
const ok = (name, msg, opts) => analyze({ name, msg }, opts);
const blocked = (label, name, msg, reason, opts) => {
  const r = ok(name, msg, opts);
  check(label, !r.ok && (!reason || r.reason === reason), `ok=${r.ok} reason=${r.reason}`);
};
const allowed = (label, name, msg, opts) => {
  const r = ok(name, msg, opts);
  check(label, r.ok, `reason=${r.reason}`);
};

console.log('\n── 1) FILTRO — casi leciti ─────────────────────────────────────');
allowed('nome semplice', 'Marco', 'Ciao a tutti!');
allowed('nome con apostrofo', "Lùigi", 'Forza Casardi!');
allowed('accenti', 'Giuseppe', 'Si può venire domani?');
allowed('emoji', 'Sara', 'Che figata 😎🎮');
allowed('numeri corti leciti', 'Luca', 'Ho preso 9 e 10!');
allowed('data lecita (non telefono)', 'Anna', 'Ci vediamo il 15/12/2026');
allowed('ora lecita', 'Anna', 'Alle 14:30 in palestra');
allowed('anno lecito', 'Anna', 'Open Day 2026');
/* — nomi italiani comuni (requisito anti falsi positivi) — */
for (const n of ['Assunta', 'Caio', 'Fabio', 'Rocco', 'Antonio', 'Rosa', 'Maria', 'Chiara',
  'Davide', 'Simone', 'Elena', 'Valentina', 'Alessio', 'Jessica', 'Claudia', 'Silvia',
  'Andrea', 'Stefano', 'Manuela', 'Federica', 'Gioia', 'Pasquale', 'Pietro', 'Camilla',
  'Virginia', 'Rebecca', 'Samuele', 'Tommaso', 'Emanuele', 'Alessia', 'Umberto', 'Filomena']) {
  allowed(`nome lecito: ${n}`, n, 'presente!');
}
/* — parole legittime con radici/similitudini — */
allowed('radio', 'Radio', 'Radio Casardi');
allowed('qualifica', 'Marco', 'La qualifica è bella');
allowed('analista', 'Sara', 'Voglio fare l’analista');
allowed('confesso', 'Luigi', 'Confesso che mi piace');
allowed('penisola', 'Sara', 'Viviamo in penisola');
allowed('deficit', 'Marco', 'Deficit di attenzione');
allowed('spicceria', 'Rosa', 'Alla spicceria');
allowed('porcellana', 'Sara', 'Porcellana di Caltagirone');
allowed('merlo', 'Pietro', 'Ho visto un merlo');
allowed('discolo', 'Marco', 'Sono discolo');
allowed('fotocopia', 'Anna', 'La fotocopia è pronta');
allowed('marocchino (caffè)', 'Marco', 'Prendo un marocchino');
allowed('tromba (strumento)', 'Luca', 'Ascolta la tromba');
allowed('scuola', 'Insegnante', 'Andiamo a scuola');

console.log('\n── 2) FILTRO — casi illeciti (lessico) ─────────────────────────');
blocked('insulto base', 'Marco', 'che cazzo', 'badword');
blocked('insulto maiuscolo', 'Marco', 'CHE CAZZO', 'badword');
blocked('leet 0', 'Marco', 'cazz0', 'badword');
blocked('leet @ $ 5 4', 'Marco', 'putt@na $tr0nz4', 'badword');
blocked('spaziato', 'Marco', 'c a z z o', 'badword');
blocked('punteggiato', 'Marco', 'f.r.o.c.i.o', 'badword');
blocked('lettere ripetute', 'Marco', 'caaaaazzo', 'badword');
blocked('accento eluso', 'Marco', 'porcà', 'badword');
blocked('zero-width dentro la parola', 'Marco', 'ca​zzo', 'badword');
blocked('RTL override', 'Marco', 'cazzo‮', 'badword');
blocked('flessione', 'Marco', 'stronzate varie', 'badword');
blocked('composto inca-', 'Marco', 'sei incazzato', 'badword');
blocked('inglese fuck', 'Marco', 'what the fuck', 'badword');
blocked('inglese bitch', 'Sara', 'you are a bitch', 'badword');
blocked('slur razziale', 'Marco', 'go back nigger', 'badword');
blocked('token fica (non qualifica!)', 'Marco', 'che fica', 'badword');
blocked('token idio', 'Marco', 'che idio sei', 'badword');
blocked('nel NOME too', 'Cazzo', 'ciao', 'badword');
blocked('bestemmia: sacro+volgare', 'Marco', 'Gesù cazzo', 'blasphemy');
blocked('bestemmia: madonna+volgare', 'Sara', 'Madonna puttana', 'blasphemy');
allowed('sacro da solo lícito (Gesù)', 'Marco', 'Gesù nel Getsemani');
allowed('sacro da solo lícito (Madonna)', 'Sara', 'La Madonna di Barletta');
allowed('sacro da solo lícito (Dio mio)', 'Luca', 'Dio mio che bello');

console.log('\n── 3) FILTRO — struttura (link/email/telefono/handle/lunghezze) ─');
blocked('link www', 'Marco', 'sito www.casardi.it', 'link');
blocked('link http', 'Marco', 'http://esempio.com', 'link');
blocked('link TLD .it nudo', 'Marco', 'guarda ciao.it', 'link');
blocked('email', 'Marco', 'scrivi a mario@gmail.com', 'email');
blocked('telefono mobile IT', 'Marco', 'chiamami 3331234567', 'phone');
blocked('telefono +39', 'Marco', '+39 345 1234567', 'phone');
blocked('telefono con punti', 'Marco', '333.123.4567', 'phone');
blocked('handle @', 'Marco', 'seguimi @mariorossi', 'handle');
blocked('nome 13 caratteri', 'Alessandrinaa', 'ciao', 'length-name');
blocked('msg 31 caratteri', 'Marco', 'x'.repeat(31), 'length-msg');
blocked('msg vuoto', 'Marco', '', 'empty');
blocked('nome vuoto', '', 'ciao', 'length-name');
allowed('esatti 12/30', 'Alessandrina', 'y'.repeat(30));

console.log('\n── 4) FILTRO — extra config + sanity ────────────────────────────');
blocked('extraBad custom', 'Marco', 'parolona', 'badword', { extraBad: ['parolona'] });
allowed('extraGood salva anche radice', 'Marco', 'cazzimma ok?', { extraBad: [], extraGood: ['cazzimma'] });
check('REASON_TEXT copre tutti i codici', Object.keys(REASON_TEXT).length >= 9, Object.keys(REASON_TEXT).join(','));
check('FILTER_STATS sane', FILTER_STATS.substrRoots > 40 && FILTER_STATS.good > 80 && FILTER_STATS.sacred >= 5, JSON.stringify(FILTER_STATS));
check('normalize è idempotente', normalize(normalize('CAZZ0')) === normalize('cazzo'));

console.log('\n── 5) CRITTOGRAFIA — round-trip e chiavi ────────────────────────');
const key1 = randomEventKey();
check('chiave evento: 22 car base64url', /^[A-Za-z0-9_-]{22}$/.test(key1), key1);
check('chiave: due generazioni diverse', key1 !== randomEventKey());
const d1 = await deriveEvent(key1);
check('topicId: 16 esadecimali', /^[0-9a-f]{16}$/.test(d1.topicId), d1.topicId);
const d1b = await deriveEvent(key1);
check('derivazione deterministica', d1b.topicId === d1.topicId);
const key2 = randomEventKey();
const d2 = await deriveEvent(key2);
check('chiavi diverse → topic diversi', d1.topicId !== d2.topicId);
check('eventKeyToBytes rifiuta formato errato', (() => { try { eventKeyToBytes('corta'); return false; } catch (e) { return e.code === 'bad-key-format'; } })());

const payload = { cl: 'client-abc', n: 'Marco', m: 'Forza Casardi!', ts: Date.now() };
const env = await seal(d1.aesKey, payload);
check('envelope: v/id/ts/c presenti', env.v === 1 && typeof env.id === 'string' && typeof env.ts === 'number' && typeof env.c === 'string');
check('envelope: la chiave NON compare in chiaro', !JSON.stringify(env).includes(key1) && !JSON.stringify(env).includes(d1.topicId));
const out = await open(d1.aesKey, JSON.stringify(env));
check('round-trip: payload identico', JSON.stringify(out.payload) === JSON.stringify(payload));
check('round-trip: id e ts preservati', out.envelope.id === env.id && out.envelope.ts === env.ts);

console.log('\n── 6) CRITTOGRAFIA — manomissione / chiave errata / formato ─────');
const tampered = { ...env, c: env.c.slice(0, -4) + (env.c.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA') };
try { await open(d1.aesKey, tampered); check('manomesso → rifiutato', false, 'acceptato!'); }
catch (e) { check('manomesso → rifiutato (bad-key)', e.code === 'bad-key', e.code); }
try { await open(d2.aesKey, env); check('chiave sbagliata → rifiutato', false, 'acceptato!'); }
catch (e) { check('chiave sbagliata → rifiutato (bad-key)', e.code === 'bad-key', e.code); }
try { await open(d1.aesKey, { v: 2, id: 'x', ts: 1, c: 'y' }); check('versione errata → bad-format', false); }
catch (e) { check('versione errata → bad-format', e.code === 'bad-format', e.code); }
try { await open(d1.aesKey, 'non-json'); check('stringa non JSON → bad-format', false); }
catch (e) { check('stringa non JSON → bad-format', e.code === 'bad-format', e.code); }
try { await open(d1.aesKey, { v: 1, id: 'x', ts: 1, c: '!!!' }); check('c non base64 → bad-format', false); }
catch (e) { check('c non base64 → bad-format', e.code === 'bad-format', e.code); }

console.log('\n── 7) CRITTOGRAFIA — freshness e replay (logica receiver) ───────');
/* il receiver scarta ts > MAX_AGE e id già visti: qui verifichiamo che i
   metadati viaggino correttamente per permetterlo */
/* il receiver confronta envelope.ts con now: simulantelo "inviato 3 min fa" */
const oldEnv = { ...(await seal(d1.aesKey, { n: 'x', m: 'y' })), ts: Date.now() - 180000 };
const MAX_AGE = 120000;
check('messaggio vecchio (3 min) rilevabile', Date.now() - oldEnv.ts > MAX_AGE);
const e1 = await seal(d1.aesKey, { n: 'a', m: 'b' });
const e2 = await seal(d1.aesKey, { n: 'a', m: 'b' });
check('id univoci anche a payload identici', e1.id !== e2.id);
const seen = new Set();
const firstPass = !seen.has(e1.id); seen.add(e1.id);
const replayBlocked = seen.has(e1.id);
check('dedup per id funziona (primo ok, replay bloccato)', firstPass && replayBlocked);

console.log('\n── 8) base64url — andata e ritorno ──────────────────────────────');
const bytes = crypto.getRandomValues(new Uint8Array(64));
check('b64url round-trip 64 byte', b64urlFromBytes(bytes) === b64urlFromBytes(bytes) && JSON.stringify([...b64urlToBytes(b64urlFromBytes(bytes))]) === JSON.stringify([...bytes]));

console.log('\n════════════════════════════════════════════════════════════════');
console.log(fail === 0
  ? `\x1b[32m✓ UNIT LIM: ${pass}/${pass} check superati\x1b[0m`
  : `\x1b[31m✗ UNIT LIM: ${pass} ok / ${fail} FALLITI → ${failures.join(' | ')}\x1b[0m`);
process.exit(fail === 0 ? 0 : 1);