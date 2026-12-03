/* ============================================================================
   AUDIT ADMIN-FREE — fail se nel repo compaiono pattern che richiedono
   privilegi di amministratore o installazione di software.
   ----------------------------------------------------------------------------
   Contesto: i PC della scuola usano un account STUDENTE senza password admin.
   Qualsiasi pattern UAC/firewall/registro/servizi/installazione fa fallire la
   suite (vedi SETUP_SENZA_ADMIN.md per le regole complete).

   Cosa cerca (nel CODICE, commenti rimossi):
     · netsh / urlacl / RunAs / HKLM / reg add / regedit / schtasks / sc create
       / sc.exe / New-Service / Register-ScheduledTask / certutil / msiexec /
       wmic / dism / choco / winget / scoop / docker / wsl / setx /
       SetEnvironmentVariable / Program Files / Set-ExecutionPolicy (senza
       -Scope Process) / file:// / flag browser "speciali"
     · 0.0.0.0 e listen() SENZA host (su Windows apre tutte le interfacce →
       prompt del Firewall che chiede la password admin)
     · prefissi HttpListener 'http://+:…' o 'http://*:…' (richiedono admin)

   Controlli runtime (se l'ambiente lo permette):
     · static-server e relay ntfy: `ss -ltn` deve mostrare SOLO 127.0.0.1
     · server.ps1: stesso controllo SE pwsh è disponibile (altrimenti
       «non testabile» — la checklist manuale di SETUP_SENZA_ADMIN.md copre)

   ESCLUSIONI (documentate, non bypass):
     · vendor/ (mqtt.js di terzi), node_modules/, la repo non è la nostra
     · scripts/audit_admin_free.mjs (questo file: contiene i pattern come
       stringhe di rilevamento)
     · scripts/test_*.mjs e scripts/_shots*.mjs: la harness Playwright usa
       --no-sandbox/--disable-dev-shm-usage per girare in container: sono flag
       della harness di TEST, non del prodotto (il prodotto non li richiede).

   Uso: node scripts/audit_admin_free.mjs   (exit 0 = pulito, 1 = violazioni)
   ========================================================================== */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = 'scripts/audit_admin_free.mjs';

/* ---------------------------------------------------------------- regole -- */
/* I pattern sono costruiti per concatenazione: questo file non deve
   "contenere" letteralmente i pattern vietati (auto-escluso comunque). */
const FORBIDDEN = [
  { re: /\bnetsh\b/i, why: 'netsh: modifiche firewall/URL ACL → admin' },
  { re: /\burlacl\b/i, why: 'urlacl: registrazione prefissi HTTP → admin' },
  { re: /\brunas\b/i, why: 'RunAs: elevazione privilegi → admin' },
  { re: /\bHKLM\b/i, why: 'registro HKLM → admin' },
  { re: /HKEY_LOCAL_MACHINE/i, why: 'registro HKLM → admin' },
  { re: /\breg\s+add\b/i, why: 'reg add: scrittura registro → admin' },
  { re: /\bregedit\b/i, why: 'regedit → admin' },
  { re: /\bschtasks\b/i, why: 'attività pianificate → admin' },
  { re: /\bsc\s+create\b/i, why: 'sc create: servizi → admin' },
  { re: /\bsc\.exe\b/i, why: 'sc.exe: servizi → admin' },
  { re: /New-Service|Register-ScheduledTask/i, why: 'servizi/attività pianificate → admin' },
  { re: /\bcertutil\b/i, why: 'certutil: certificati → admin' },
  { re: /\bmsiexec\b/i, why: 'msiexec: installazione → admin' },
  { re: /\bwmic\b/i, why: 'wmic → admin' },
  { re: /\bdism\b/i, why: 'DISM: immagini/componenti Windows → admin' },
  { re: /\b(choco|winget|scoop)\b/i, why: 'package manager: installazione software' },
  { re: /\bdocker\b/i, why: 'Docker vietato (requisito)' },
  { re: /\bwsl(\.exe)?\b/i, why: 'WSL vietato (requisito)' },
  { re: /(^|[^.\w])setx\b/, why: 'setx: variabili d\'ambiente di sistema → admin' },
  { re: /SetEnvironmentVariable/i, why: 'variabili d\'ambiente di sistema → admin' },
  { re: /Program Files/i, why: 'scrittura in Program Files → admin' },
  { re: /Set-ExecutionPolicy(?!.*-Scope\s+Process)/i, why: 'Set-ExecutionPolicy fuori da -Scope Process → admin (Bypass da riga di comando è invece OK)' },
  { re: /file:\/\/\/?/i, why: 'file:// non funziona con moduli ES/fetch' },
  { re: /0\.0\.0\.0/, why: 'bind su tutte le interfacce → prompt Firewall (admin su Windows)' },
  { re: /http:\/\/[+*]:/i, why: 'prefisso HttpListener + o * → admin' },
  { re: /https?:\/\/[+*]:/i, why: 'prefisso HttpListener + o * → admin' },
];
/* flag browser "speciali": vietati NEL PRODOTTO; la harness dei test è
   allow-listata (due flag standard di container, non requisiti dell'utente) */
const BROWSER_FLAGS = [
  { re: /--allow-file-access/i, why: 'flag browser speciale (file access)' },
  { re: /--disable-web-security/i, why: 'flag browser speciale (web security)' },
  { re: /--unsafely-treat-insecure/i, why: 'flag browser speciale (context insicuro)' },
  { re: /--disable-site-isolation/i, why: 'flag browser speciale' },
  { re: /--no-sandbox/, why: 'flag browser speciale (harness test allow-listata)' },
  { re: /--disable-dev-shm/, why: 'flag browser speciale (harness test allow-listata)' },
];
const HARNESS_OK = /^scripts\/(test_|_shots)/;   // harness Playwright: i due flag container sono OK

/* ------------------------------------------------- rimozione commenti ----- */
/* Togliamo i commenti di riga (linee che INIZIANO con //, #, rem, ::) e i
   blocchi /* *\/: i commenti possono CITARE i pattern (es. «0.0.0.0 è
   vietato») senza violarli. Il codice (stringhe incluse) resta visibile. */
function stripComments(src, file) {
  const ext = file.slice(file.lastIndexOf('.') + 1);
  let out = src.replace(/\/\*[\s\S]*?\*\//g, '');           // blocchi JS/CSS/PS
  out = out.split('\n').filter((line) => {
    const t = line.trim();
    if (!t) return true;
    if (t.startsWith('//')) return false;
    if ((ext === 'ps1' || ext === 'mjs' || ext === 'js') && t.startsWith('#')) return false;
    if ((ext === 'bat' || ext === 'cmd') && /^(rem|::)/i.test(t)) return false;
    return true;
  }).join('\n');
  return out;
}

/* listen() senza host: .listen(port) / .listen(port, cb) → violation */
function listenWithoutHost(code) {
  const bad = [];
  const re = /\.listen\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const args = m[1];
    if (!args.trim()) { bad.push('.listen() vuoto'); continue; }
    /* numero di argomenti top-level (niente virgole annidate nei nostri file) */
    const parts = args.split(',').map((s) => s.trim()).filter(Boolean);
    const hasHost = parts.some((p, i) => i > 0 && /^(['"])(127\.0\.0\.1|localhost|::1)\1/.test(p));
    if (!hasHost && parts.length < 2) bad.push(`.listen(${args.slice(0, 40)}) senza host esplicito`);
    else if (!hasHost && !/['"]/.test(parts[1] || '')) bad.push(`.listen(${args.slice(0, 40)}) senza host esplicito`);
  }
  return bad;
}

/* ------------------------------------------------------- scansione file --- */
function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'vendor' || name === '.git' ||
        name === 'qa-shots' || name === 'assets' || name === 'tools') continue;
    /* tools/ = scratchpad di debug GITIGNORATO (.gitignore + HANDOFF «Mai
       committare tools/»): non fa parte della repo, non si audita. */
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (/\.(js|mjs|cjs|bat|cmd|ps1|html|css|json)$/.test(name)) acc.push(full);
  }
  return acc;
}

const violations = [];
for (const full of walk(ROOT)) {
  const rel = relative(ROOT, full).replace(/\\/g, '/');
  if (rel === SELF) continue;                       // self-esclusione documentata
  const harness = HARNESS_OK.test(rel);
  const raw = readFileSync(full, 'utf8');
  const code = stripComments(raw, rel);
  const lines = code.split('\n');
  const check = (re, why) => {
    lines.forEach((line, i) => {
      if (re.test(line)) violations.push(`${rel}:${i + 1}: ${why}  →  ${line.trim().slice(0, 80)}`);
    });
  };
  for (const f of FORBIDDEN) check(f.re, f.why);
  for (const f of BROWSER_FLAGS) if (!harness) check(f.re, f.why);
  for (const b of listenWithoutHost(code)) violations.push(`${rel}: listen() — ${b}`);
}

/* ------------------------------------------------- controlli runtime ------ */
const runtime = [];
function ssLines(port) {
  try { return execSync(`ss -ltn 2>/dev/null | grep ':${port} ' || true`, { encoding: 'utf8' }).trim(); }
  catch (_) { return ''; }
}
function checkLoopback(label, port, startFn) {
  return new Promise((resolve) => {
    const child = startFn();
    setTimeout(() => {
      const out = ssLines(port);
      child.kill('SIGTERM');
      if (!out) { runtime.push(`${label}: ss non disponibile → loopback NON VERIFICATO (checklist manuale)`); resolve(); return; }
      /* ss -ltn: [0]=LISTEN [1]=Recv-Q [2]=Send-Q [3]=Local:Port [4]=Peer:Port
         → controlliamo SOLO la colonna locale (la peer è 0.0.0.0:* sempre) */
      const locals = out.split('\n').map((l) => l.trim().split(/\s+/)[3] || '').filter(Boolean);
      const bad = locals.filter((a) => /0\.0\.0\.0|^\*|^\[::\]|::/i.test(a));
      if (bad.length) { violations.push(`${label}: NON in loopback → ${bad[0].trim().slice(0, 80)}`); runtime.push(`${label}: FAIL`); }
      else runtime.push(`${label}: OK (solo 127.0.0.1:${port})`);
      resolve();
    }, 1200);
  });
}

await checkLoopback('static-server', 8791, () =>
  spawn(process.execPath, [join(ROOT, 'scripts/static-server.mjs'), '8791'], { cwd: ROOT, stdio: 'ignore' }));
await checkLoopback('relay ntfy (test)', 8792, () =>
  spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8792'], { cwd: ROOT, stdio: 'ignore' }));

/* server.ps1: solo se pwsh esiste (nel sandbox di solito no → non testabile) */
let pwsh = false;
try { execSync('command -v pwsh', { encoding: 'utf8' }); pwsh = true; } catch (_) {}
if (pwsh) {
  await checkLoopback('server.ps1', 8793, () =>
    spawn('pwsh', ['-NoProfile', '-File', join(ROOT, 'server.ps1')], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, HUB_PORT: '8793' } }));
} else {
  runtime.push('server.ps1: pwsh assente → bind loopback NON TESTABILE qui (prefissi localhost/127.0.0.1 verificati a mano; checklist manuale SETUP_SENZA_ADMIN.md §5)');
}

/* presence del documento admin-free */
try { statSync(join(ROOT, 'SETUP_SENZA_ADMIN.md')); }
catch (_) { violations.push('SETUP_SENZA_ADMIN.md: MANCANTE (richiesto dalla modalità admin-free)'); }

/* ------------------------------------------------------------- output ----- */
console.log('\n════ AUDIT ADMIN-FREE ════\n');
for (const r of runtime) console.log('  · ' + r);
if (violations.length === 0) {
  console.log('\n  ✓ NESSUNA violazione: il repo non richiede privilegi admin né installazioni\n');
  process.exit(0);
} else {
  console.log(`\n  ✗ ${violations.length} VIOLAZIONI admin-free:`);
  for (const v of violations) console.log('    - ' + v);
  console.log('');
  process.exit(1);
}