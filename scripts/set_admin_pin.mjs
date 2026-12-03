/* Imposta il PIN del pannello admin LIM in lim.config.js (hash sha256).
   Uso: node scripts/set_admin_pin.mjs <PIN 4-6 cifre>
   Il PIN in chiaro NON viene scritto da nessuna parte: solo l'hash.
   Poi pushare: il sito è statico, il PIN nuovo vale al prossimo deploy. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pin = String(process.argv[2] || '').trim();
if (!/^\d{4,6}$/.test(pin)) {
  console.error('Uso: node scripts/set_admin_pin.mjs <PIN di 4-6 cifre>');
  process.exit(1);
}
const hash = createHash('sha256').update('lim-admin-v1' + pin).digest('hex');
const file = join(ROOT, 'lim.config.js');
const src = readFileSync(file, 'utf8');
const re = /(admin:\s*\{\s*\n\s*pinHash:\s*')[0-9a-f]{64}(')/;
if (!re.test(src)) { console.error('pinHash non trovato in lim.config.js'); process.exit(1); }
writeFileSync(file, src.replace(re, `$1${hash}$2`), 'utf8');
console.log('PIN impostato (hash ' + hash.slice(0, 12) + '…). Ricorda: pushare per il sito pubblico.');
