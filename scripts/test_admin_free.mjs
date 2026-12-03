/* ============================================================================
   TEST ADMIN-FREE — la LIM e l'hub devono funzionare SENZA privilegi
   ----------------------------------------------------------------------------
   Requisiti coperti (vedi SETUP_SENZA_ADMIN.md):
     · Chromium AVVIATO SENZA FLAG SPECIALI (launch() nudo: se un ambiente
       esigesse --no-sandbox lo dichiara nel log, ma qui non serve);
     · profilo PULITO a ogni sessione (un browser context nuovo per scenario:
       localStorage isolato, come un PC appena azzerato);
     · chiave evento da #k= nel link (scenario A);
     · chiave dal campo «Incolla la chiave evento» dell'hub, incollata con
       spazi E trattino lungo (–) (scenario B);
     · azzeramento dello storage a METÀ evento: messaggio chiaro + rientro
       manuale, mai blocco silenzioso (scenario C);
     · chiave in grande nel pannello admin LIM (protetto da PIN) + pulsanti
       COPIA e download .url (scenario D);
     · Service Worker: registrazione, ricarica OFFLINE dalla cache, cleanup
       (scenario E);
     · server.ps1 in loopback: verificato con ss -ltn SE pwsh è presente,
       altrimenti «non testabile» (checklist manuale) (scenario F).

   Uso: node scripts/test_admin_free.mjs   (relay locali :8084/:8788, hub :8765)
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn, execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from './static-server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/* porta DEDICATA (8767): la suite è self-contained e non confligge con un
   eventuale server dev già in ascolto su 8765 (convenzione delle altre suite) */
const PORT = 8767;
const HUB = `http://localhost:${PORT}`;
const KEY = 'AFRE-ELIM000000000000A';       // 22 char b64url ESATTI (con '-')
const PASTED = ' AFRE–ELIM 000000000000A '; // spazi + trattino lungo (en dash)

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const hasMsg = (page, m) => page.evaluate(
  (t) => window.__LIM_RECEIVER?.state?.messages?.some((x) => x.msg === t) === true, m);

async function main() {
  console.log('\n════ TEST ADMIN-FREE (account studente, zero privilegi) ════\n');

  const mqtt = spawn(process.execPath, [join(ROOT, 'scripts/local-mqtt-relay.mjs'), '8084'], { cwd: ROOT, stdio: 'ignore' });
  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  let server;
  try { server = await startServer(PORT, ROOT); }
  catch (e) { console.error('FATAL: porta ' + PORT + ' occupata: ' + e.message); process.exit(1); }
  await new Promise((r) => setTimeout(r, 700));

  /* Chromium NUDO: nessun flag speciale (requisito). Se un ambiente più
     restrittivo lo impedisse, il fallback viene DICHIARATO nel log. */
  let browser;
  try {
    browser = await chromium.launch();
    console.log('  · chromium.launch() senza alcun flag ✓');
  } catch (_) {
    browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    console.log('  · ATTENZIONE: launch() nudo rifiutato dall\'ambiente → flag di harness (consenso esplicito)');
  }

  const OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 3000, heartbeatStaleMs: 12000,
            perClientMs: 0, globalPerMin: 500, cooldownMs: 1500,
            storeMax: 100, seenMax: 500, queueMs: 100 },
  transports: [
    { id: 'mqtt-local', kind: 'mqtt', url: 'ws://localhost:8084/mqtt', label: 'MQTT locale (test)' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788',    label: 'ntfy locale (test)' },
  ],
};`;

  try {
    /* LIM condivisa: riceve i messaggi di tutti gli scenari */
    const limCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const lim = await limCtx.newPage();
    await lim.addInitScript(OVERRIDE);
    await lim.goto(`${HUB}/lim.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
    await lim.waitForTimeout(1500);

    /* ---------- A) chiave da #k= (profilo pulito) ---------- */
    const ctxA = await browser.newContext();
    const hubA = await ctxA.newPage();
    await hubA.addInitScript(OVERRIDE);
    await hubA.goto(`${HUB}/index.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
    await hubA.waitForSelector('#limLaunch', { timeout: 15000 });
    await hubA.click('#limLaunch');
    await hubA.waitForFunction(() => window.__LIM?.client?.limState?.() === 'online', null, { timeout: 25000 });
    ok('A: chiave da #k= nel link → client online', true);
    await hubA.fill('#limName', 'Teo A');
    await hubA.fill('#limMsg', 'admin-free-A');
    await hubA.click('#limSend');
    await hubA.waitForTimeout(3200);
    const resA = await hubA.textContent('#limResult');
    ok('A: invio confermato (ACK)', /Apparso sulla LIM/i.test(resA), resA.slice(0, 60));
    ok('A: LIM ha ricevuto il messaggio', await hasMsg(lim, 'admin-free-A'));

    /* ---------- B) campo «Incolla la chiave evento» ---------- */
    const ctxB = await browser.newContext();
    const hubB = await ctxB.newPage();
    await hubB.addInitScript(OVERRIDE);
    await hubB.goto(`${HUB}/index.html?debug=1`, { waitUntil: 'domcontentloaded' });
    await hubB.waitForSelector('#limLaunch', { timeout: 15000 });
    await hubB.click('#limLaunch');
    await hubB.waitForTimeout(500);
    ok('B: senza chiave → campo CHIAVE EVENTO visibile', await hubB.isVisible('#limKeyBox'));
    ok('B: lo stato spiega come rimediare', /chiave/i.test(await hubB.textContent('#limStatusTxt')));
    /* chiave non valida → errore chiaro, mai silenzio (prima dell'inserimento
       valida: dopo, il box si nasconde perché la chiave c'è) */
    await hubB.fill('#limKeyInput', 'corta');
    await hubB.click('#limKeyUse');
    await hubB.waitForTimeout(300);
    ok('B: chiave non valida → messaggio d\'errore chiaro',
       (await hubB.textContent('#limKeyErr')).length > 10);
    await hubB.fill('#limKeyInput', PASTED);          // spazi + trattino lungo
    await hubB.click('#limKeyUse');
    await hubB.waitForFunction(() => window.__LIM?.client?.keyPresent === true, null, { timeout: 8000 });
    ok('B: chiave incollata con spazi/trattino lungo → normalizzata e accettata', true);
    await hubB.waitForFunction(() => window.__LIM?.client?.limState?.() === 'online', null, { timeout: 25000 });
    await hubB.fill('#limName', 'Sara B');
    await hubB.fill('#limMsg', 'admin-free-B');
    await hubB.click('#limSend');
    await hubB.waitForTimeout(3200);
    ok('B: messaggio con chiave manuale → ricevuto dalla LIM', await hasMsg(lim, 'admin-free-B'));

    /* ---------- C) azzeramento storage a metà evento ---------- */
    const ctxC = await browser.newContext();
    const hubC = await ctxC.newPage();
    await hubC.addInitScript(OVERRIDE);
    await hubC.goto(`${HUB}/index.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
    await hubC.waitForSelector('#limLaunch', { timeout: 15000 });
    await hubC.click('#limLaunch');
    await hubC.waitForFunction(() => window.__LIM?.client?.limState?.() === 'online', null, { timeout: 25000 });
    await hubC.fill('#limName', 'Luca C1');
    await hubC.fill('#limMsg', 'admin-free-C1');
    await hubC.click('#limSend');
    await hubC.waitForTimeout(3200);
    const gotC1 = await hasMsg(lim, 'admin-free-C1');
    /* il profilo si azzera (come al login della scuola): localStorage via */
    await hubC.evaluate(() => { try { localStorage.clear(); } catch (_) {} });
    await hubC.reload({ waitUntil: 'domcontentloaded' });
    await hubC.waitForSelector('#limLaunch', { timeout: 15000 });
    await hubC.click('#limLaunch');
    await hubC.waitForTimeout(800);
    const statusTxt = await hubC.textContent('#limStatusTxt');
    const boxVisible = await hubC.isVisible('#limKeyBox');
    ok('C: dopo azzeramento → stato chiaro + campo chiave (niente blocco muto)',
       /chiave/i.test(statusTxt) && boxVisible, statusTxt.slice(0, 60));
    await hubC.fill('#limKeyInput', KEY);
    await hubC.click('#limKeyUse');
    await hubC.waitForFunction(() => window.__LIM?.client?.limState?.() === 'online', null, { timeout: 25000 });
    await hubC.fill('#limName', 'Luca C2');
    await hubC.fill('#limMsg', 'admin-free-C2');
    await hubC.click('#limSend');
    await hubC.waitForTimeout(3500);
    const gotC2 = await hasMsg(lim, 'admin-free-C2');
    ok('C: prima e dopo l\'azzeramento i messaggi arrivano', gotC1 && gotC2, `C1=${gotC1} C2=${gotC2}`);

    /* ---------- D) chiave in grande nel pannello admin LIM (PIN) ---------- */
    for (let i = 0; i < 3; i++) { await lim.click('#limCount'); await lim.waitForTimeout(150); }
    await lim.waitForSelector('#limPin.show', { timeout: 3000 });
    await lim.fill('#limPinInput', '2468');
    await lim.click('#limPin button');
    await lim.waitForSelector('#limAdmin.open', { timeout: 3000 });
    await lim.waitForTimeout(400);
    const admKey = await lim.textContent('#admKeyValue');
    ok('D: pannello admin (PIN) mostra la chiave evento in grande', admKey.includes(KEY), admKey.slice(0, 40));
    ok('D: pulsanti COPIA + download .url HUB/LIM presenti',
       await lim.evaluate(() => !!document.getElementById('admKeyCopy') &&
         !!document.getElementById('admKeyUrlHub') && !!document.getElementById('admKeyUrlLim')));
    await lim.click('#admClose');

    /* ---------- E) Service Worker: cache + offline ---------- */
    const ctxE = await browser.newContext();
    const hubE = await ctxE.newPage();
    await hubE.addInitScript(OVERRIDE);
    await hubE.goto(`${HUB}/index.html`, { waitUntil: 'domcontentloaded' });
    const swOk = await hubE.evaluate(() =>
      navigator.serviceWorker.register('sw.js').then(() => true).catch(() => false));
    ok('E: sw.js si registra (localhost = secure context)', swOk);
    await hubE.evaluate(() => navigator.serviceWorker.ready);
    await hubE.waitForTimeout(2000);                       // install + precache CORE
    await ctxE.setOffline(true);
    await hubE.reload({ waitUntil: 'domcontentloaded' });
    await hubE.waitForTimeout(2000);
    const offlineOk = await hubE.evaluate(() =>
      !!document.querySelector('#limLaunch') || document.body.innerText.length > 200);
    ok('E: OFFLINE → l\'hub si carica dalla cache del SW', offlineOk);
    /* cleanup: niente SW residui che potrebbero rovinare le altre suite */
    await ctxE.setOffline(false);
    await hubE.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      for (const k of await caches.keys()) await caches.delete(k);
    });
    await hubE.waitForTimeout(600);
    ok('E: cleanup completo (0 registrazioni, 0 cache)',
       await hubE.evaluate(async () =>
         (await navigator.serviceWorker.getRegistrations()).length === 0 &&
         (await caches.keys()).length === 0));

    /* ---------- F) server.ps1 in loopback (solo se c'è pwsh) ---------- */
    let pwsh = false;
    try { execSync('command -v pwsh', { stdio: 'ignore' }); pwsh = true; } catch (_) {}
    if (pwsh) {
      const child = spawn('pwsh', ['-NoProfile', '-File', join(ROOT, 'server.ps1')],
        { cwd: ROOT, stdio: 'ignore', env: { ...process.env, HUB_PORT: '8793' } });
      await new Promise((r) => setTimeout(r, 2500));
      let out = '';
      try { out = execSync(`ss -ltn 2>/dev/null | grep ':8793 ' || true`, { encoding: 'utf8' }); } catch (_) {}
      child.kill('SIGTERM');
      const locals = out.split('\n').map((l) => l.trim().split(/\s+/)[3] || '').filter(Boolean);
      const bad = locals.filter((a) => /0\.0\.0\.0|^\*|^\[::\]|::/i.test(a));
      ok('F: server.ps1 ascolta SOLO loopback (ss -ltn)', bad.length === 0 && locals.length > 0, JSON.stringify(locals));
    } else {
      console.log('  · F: server.ps1 → pwsh assente in questo ambiente: bind loopback NON TESTABILE qui');
      console.log('    (prefissi http://localhost:8765/ e http://127.0.0.1:8765/ verificati a mano;');
      console.log('     checklist manuale: SETUP_SENZA_ADMIN.md §5)');
    }
  } finally {
    await browser.close();
    mqtt.kill(); ntfy.kill();
    server.close?.();
  }

  console.log(`\n  ${pass}/${pass + fail} check superati${fail ? ' — FALLITI: ' + fail : ''}\n`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });