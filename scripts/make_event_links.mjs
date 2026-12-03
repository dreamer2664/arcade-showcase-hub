/* ============================================================================
   make_event_links.mjs — genera i LINK PER EVENTO della LIM  [hub]
   ----------------------------------------------------------------------------
   La LIM di un evento deve MOSTRARE SOLO la LIM stessa (fullscreen). Per questo
   la chiave evento (128 bit, mai committata) viaggia nel FRAGMENT dell'URL
   (#k=…), che il browser non invia ai server e che finisce solo nel localStorage
   del PC/LIM — Topics e log restano puliti.

   Cosa fa:
     · genera una chiave nuova (CSPRNG), la salva in event.key (gitignorato)
       e in lim-link-LOCAL.txt (gitignorato)
     · stampa i DUE link LIM (Pages + localhost del PC)
     · --reuse-event: riusa la chiave esistente (stesso evento su più PC)

   Uso:
     node scripts/make_event_links.mjs
     node scripts/make_event_links.mjs --reuse-event

   Poi:
     1. sul PC collegato alla LIM: apri il link, premi F11 (fullscreen)
     2. su OGNI PC del laboratorio: apri index.html#k=<CHIAVE> (stessa chiave!)
        e scrivi dalla scheda "SCRIVI SULLA LIM"
   ========================================================================== */

import { randomEventKey } from '../js/lim/lim-crypto.js';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY_FILE = join(ROOT, 'event.key');
const LINKS_FILE = join(ROOT, 'lim-link-LOCAL.txt');
const PAGES_BASE = 'https://dreamer2664.github.io/arcade-showcase-hub/';
const LOCAL_BASE = 'http://localhost:8765/';

const reuse = process.argv.includes('--reuse-event');

let key, isNew;
if (existsSync(KEY_FILE) && !process.argv.includes('--new-event')) {
  key = readFileSync(KEY_FILE, 'utf8').trim();
  isNew = false;
} else {
  key = randomEventKey();
  writeFileSync(KEY_FILE, key + '\n', 'utf8');
  isNew = true;
}

const today = new Date().toISOString().slice(0, 10);
const pages = `${PAGES_BASE}lim.html#k=${key}`;
const local = `${LOCAL_BASE}lim.html#k=${key}`;
const hubWithKey = `${LOCAL_BASE}index.html#k=${key}`;
const hubPagesWithKey = `${PAGES_BASE}index.html#k=${key}`;

/* scorciatoie .url da trascinare sul desktop: contengono la chiave come il
   link testuale (gitignorate: apri-*.url) */
writeFileSync(join(ROOT, 'apri-hub.url'), '[InternetShortcut]\r\nURL=' + hubPagesWithKey + '\r\n', 'utf8');
writeFileSync(join(ROOT, 'apri-lim.url'), '[InternetShortcut]\r\nURL=' + pages + '\r\n', 'utf8');

writeFileSync(LINKS_FILE, [
  `# LINK LIM — evento del ${today}  (generati da scripts/make_event_links.mjs)`,
  '# NON committare e NON pubblicare: contengono la chiave dell\'evento.',
  '',
  `LIM  (PC proiettore):  ${pages}`,
  `LIM  (in locale):      ${local}`,
  `HUB  (PC laboratorio): ${hubWithKey}`,
  `HUB  (Pages):          ${hubPagesWithKey}`,
  '',
].join('\n'), 'utf8');

console.log('');
console.log('  ══════ LINK EVENTO LIM ══════');
console.log(isNew ? '  (nuova chiave generata; --new-event forza una chiave nuova)' : reuse ? '  (riuso chiave esistente: stesso evento)' : '  (chiave esistente riusata: stesso evento — --new-event per una nuova)');
console.log('');
console.log('  ▶ PC LIM (proiettore) — apri e premi F11:');
console.log(`      ${pages}`);
console.log(`      oppure in locale:  ${local}`);
console.log('');
console.log('  ▶ PC LABORATORIO (i visitor scrivono da qui):');
console.log(`      ${hubWithKey}`);
console.log(`      (Pages, senza server locale: ${hubPagesWithKey})`);
console.log('');
console.log('  ▶ Salvati anche in: event.key + lim-link-LOCAL.txt + apri-hub.url/apri-lim.url (gitignorati)');
console.log('    (avvia_hub.bat legge event.key se è accanto allo script: chiavetta = funziona)');
console.log('');