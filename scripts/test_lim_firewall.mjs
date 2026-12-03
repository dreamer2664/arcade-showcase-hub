/* ============================================================================
   test_lim_firewall.mjs — FIREWALL SIMULATO + 443 REALE (ntfy.sh) + DUE ORIGINI
   ----------------------------------------------------------------------------
   A) FIREWALL SIMULATO (relay locali):
      · MQTT → porta rifiutata (ws://localhost:9 = "porta non-443 bloccata")
      · ntfy → relay locale :8788 (stand-in del path HTTPS 443)
      Verifiche: invio dell'hub CEDE DA SOLO a ntfy (failover) + ACK; la
      diagnostica (triple-click su #limCount) mostra MQTT Rosso + ntfy Verde.

   B) 443 REALE + DUE ORIGINI (traffico LEGGERO su ntfy.sh pubblico — 4 POST):
      · LIM su  http://localhost:8765  (origine 1)
      · HUB su  http://127.0.0.1:8766  (origine 2 — secondo server statico)
      · chiave evento DIVERSA (topic separato, zero interferenze)
      Verifiche: 3 messaggi traversano ntfy.sh (443) da un'origine all'altra,
      latenza misurata; 1 POST pubblico verifica la direzione LIM→PC (443).

   C) GREP del percorso messaggio: nessun localhost/IP-LAN nei file del
      percorso (js/lim/*, lim.config.js, lim.html, index.html, js/hub.js).

   Uso: node scripts/test_lim_firewall.mjs   (da hub/, richiede rete esterna
   per la fase B: ntfy.sh). La fase A+C girano offline.
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from './static-server.mjs';
import { randomEventKey, deriveEvent } from '../js/lim/lim-crypto.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUB1 = 'http://localhost:8765';
const HUB2 = 'http://127.0.0.1:8766';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); };
};

async function main() {
  console.log('\n════ TEST FIREWALL · 443 · DUE ORIGINI ════\n');

  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  const server2 = await startServer(8766, ROOT);
  await new Promise((r) => setTimeout(r, 600));

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });

  /* ================= A) firewall simulato (relay locali) ================= */
  console.log('  … fase A: MQTT bloccato (porta rifiutata), ntfy disponibile');
  const FW_OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 3000, heartbeatStaleMs: 8000,
            perClientMs: 0, globalPerMin: 500, cooldownMs: 100,
            storeMax: 100, seenMax: 500, queueMs: 100 },
  transports: [
    { id: 'mqtt-emqx',  kind: 'mqtt', url: 'ws://localhost:9/mqtt',  label: 'MQTT (bloccato dal firewall)' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788',  label: 'ntfy locale (path 443)' },
  ],
};`;
  const KEY_A = 'FWLIM0000000000000000A';   // 22 char b64url (regex #k= lo esige)
  const limA = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const limAErrors = [];
  limA.on('pageerror', (e) => limAErrors.push(String(e)));
  await limA.addInitScript(FW_OVERRIDE);
  await limA.goto(`${HUB1}/lim.html?debug=1#k=${KEY_A}`, { waitUntil: 'domcontentloaded' });
  await limA.waitForTimeout(1200);

  const hubA = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await hubA.addInitScript(FW_OVERRIDE);
  await hubA.goto(`${HUB1}/index.html?debug=1#k=${KEY_A}`, { waitUntil: 'domcontentloaded' });
  await hubA.waitForSelector('#limLaunch', { timeout: 15000 });
  await hubA.click('#limLaunch');
  await hubA.waitForFunction(() => window.__LIM?.client?.activeId?.() === 'ntfy-local', null, { timeout: 25000 });

  const sendA = await hubA.evaluate(async () => {
    const c = window.__LIM.client;
    return c.publishMessage({ name: 'Firewall', msg: 'Sono passato dal 443!', clientId: 'fw-cl' });
  });
  ok('A: con MQTT bloccato l\'invio cede da solo a ntfy (443) con ACK',
     sendA.ok === true && sendA.via === 'ntfy-local', JSON.stringify(sendA));

  const gotA = await limA.evaluate(() => window.__LIM_RECEIVER.state.messages.some((m) => m.msg === 'Sono passato dal 443!'));
  ok('A: la LIM ha ricevuto il messaggio via ntfy', gotA === true);

  /* diagnostica: mqtt rosso, ntfy verde (triple click su #limCount = admin) */
  for (let i = 0; i < 3; i++) { await limA.click('#limCount'); await limA.waitForTimeout(150); }
  await limA.waitForSelector('#limPin.show', { timeout: 3000 });
  await limA.fill('#limPinInput', '2468');
  await limA.click('#limPin button');
  await limA.waitForSelector('#limAdmin.open', { timeout: 3000 });
  await limA.click('#admDiag');
  let diagA = [];
  for (let i = 0; i < 60; i++) {
    await limA.waitForTimeout(500);
    diagA = await limA.evaluate(() => [...document.querySelectorAll('.diag-row')].map((r) => ({
      ok: r.classList.contains('ok'), bad: r.classList.contains('bad'), txt: r.textContent.slice(0, 40),
    })));
    if (diagA.length === 2 && diagA.every((r) => r.ok || r.bad)) break;
  }
  const mqttRow = diagA.find((r) => /MQTT/i.test(r.txt));
  const ntfyRow = diagA.find((r) => /ntfy/i.test(r.txt));
  ok('A: diagnostica → MQTT ROSSO (bloccato dal firewall)', mqttRow && mqttRow.bad === true, JSON.stringify(diagA));
  ok('A: diagnostica → ntfy VERDE (443 raggiungibile)', ntfyRow && ntfyRow.ok === true, JSON.stringify(diagA));
  ok('A: LIM senza pageerror con MQTT bloccato', limAErrors.length === 0, limAErrors.slice(0, 2).join(' | '));
  await limA.screenshot({ path: '/home/user/qa-shots/lim-diagnostica-firewall.png' });

  await hubA.close();
  await limA.close();

  /* ================= B) 443 reale + due origini (ntfy.sh pubblico) ================= */
  console.log('  … fase B: ntfy.sh pubblico (443), LIM :8765 + hub :8766 (2 origini)');
  const KEY_B = randomEventKey();
  const PUB_OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 4000, heartbeatMs: 8000, heartbeatStaleMs: 20000,
            perClientMs: 0, globalPerMin: 60, cooldownMs: 100,
            storeMax: 100, seenMax: 500, queueMs: 100 },
  transports: [
    { id: 'ntfy-pub', kind: 'ntfy', url: 'https://ntfy.sh', label: 'ntfy.sh (443 pubblico)' },
  ],
};`;
  const dB = await deriveEvent(KEY_B);
  const limB = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const limBErrors = [];
  limB.on('pageerror', (e) => limBErrors.push(String(e)));
  await limB.addInitScript(PUB_OVERRIDE);
  await limB.goto(`${HUB1}/lim.html?debug=1#k=${KEY_B}`, { waitUntil: 'domcontentloaded' });

  const hubB = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await hubB.addInitScript(PUB_OVERRIDE);
  await hubB.goto(`${HUB2}/index.html?debug=1#k=${KEY_B}`, { waitUntil: 'domcontentloaded' });
  await hubB.waitForSelector('#limLaunch', { timeout: 20000 });
  await hubB.click('#limLaunch');

  /* beide pagine devono collegarsi al relay pubblico (status online) */
  let onlineLimb = false, onlineHubB = false;
  for (let i = 0; i < 60 && !(onlineLimb && onlineHubB); i++) {
    await hubB.waitForTimeout(500);
    onlineLimb = await limB.evaluate(() => document.getElementById('limConnDot')?.classList.contains('on') === true);
    /* l'hub su ntfy.sh NON può vedere la LIM (publish-only): lo stato onesto
       è 'unknown' = trasporto attivo e non offline, invio possibile */
    onlineHubB = await hubB.evaluate(() => {
      const c = window.__LIM?.client;
      return !!c && c.activeId() === 'ntfy-pub' && c.limState() !== 'offline';
    });
  }
  ok('B: LIM online su ntfy.sh (443)', onlineLimb === true);
  ok('B: hub su ntfy.sh: trasporto attivo, stato non offline (unknown atteso)', onlineHubB === true);

  /* direzione LIM→PC (443): la LIM pubblica il heartbeat su limmsg/<id>/hb.
     Lo osserviamo da Node via SSE di ntfy.sh (poll) → prova il path 443
     nella direzione LIM→internet senza toccare le pagine. */
  {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 22000);
    let sawHb = false;
    try {
      /* SSE continuo (poll=1 chiuderebbe subito lo stream) */
      const res = await fetch(`https://ntfy.sh/lim-${dB.topicId}-hb/json?since=30s`, {
        signal: ctrl.signal, headers: { Accept: 'text/event-stream' },
      });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const t0 = Date.now();
      while (!sawHb && Date.now() - t0 < 20000) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try { const ev = JSON.parse(line); if (ev.event === 'message' && ev.topic === `lim-${dB.topicId}-hb`) { sawHb = true; break; } } catch (_) {}
        }
      }
    } catch (_) { /* abort = timeout: sawHb resta false */ }
    clearTimeout(timer);
    ok('B: heartbeat LIM visto su ntfy.sh (direzione LIM→PC via 443)', sawHb === true);
  }

  /* 3 messaggi dall'origine 127.0.0.1:8766 → LIM su localhost:8765 (443) */
  const latencies = [];
  for (let i = 1; i <= 3; i++) {
    const t0 = Date.now();
    const res = await hubB.evaluate(async (n) => {
      const c = window.__LIM.client;
      return c.publishMessage({ name: 'Pubb' + n, msg: 'ciao-pubblico-' + n, clientId: 'pub-cl-' + n });
    }, i);
    if (!res.ok) { ok(`B: messaggio ${i} inviato`, false, JSON.stringify(res)); continue; }
    let arrived = false;
    for (let j = 0; j < 100; j++) {
      await limB.waitForTimeout(60);
      const n = await limB.evaluate(() => window.__LIM_RECEIVER.state.messages.filter((m) => m.msg.startsWith('ciao-pubblico-')).length);
      if (n >= i) { arrived = true; latencies.push(Date.now() - t0); break; }
    }
    ok(`B: messaggio ${i} traversato ntfy.sh (443) tra due origini`, arrived === true);
    await hubB.waitForTimeout(400);
  }
  if (latencies.length) {
    const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    console.log(`     latenze (ms): ${JSON.stringify(latencies)} → media ${avg} ms`);
    ok('B: latenza end-to-end via 443 (media < 6 s)', avg < 6000, `media=${avg}ms`);
  }

  const checkB = await limB.evaluate(() => {
    const msgs = window.__LIM_RECEIVER.state.messages.filter((m) => m.msg.startsWith('ciao-pubblico-'));
    const ids = new Set(msgs.map((m) => m.id));
    return { count: msgs.length, unique: ids.size, dup: window.__LIM_RECEIVER.state.stats.dup };
  });
  ok('B: 3/3 arrivati, zero duplicati', checkB.count === 3 && checkB.unique === 3 && checkB.dup === 0, JSON.stringify(checkB));
  ok('B: LIM senza pageerror', limBErrors.length === 0, limBErrors.slice(0, 2).join(' | '));
  await limB.screenshot({ path: '/home/user/qa-shots/lim-443-pubblico.png' });

  await hubB.close();
  await limB.close();

  /* ================= C) grep percorso messaggio ================= */
  const files = [
    'js/lim/lim-filter.js', 'js/lim/lim-crypto.js', 'js/lim/lim-transport.js',
    'js/lim/lim-client.js', 'js/lim/lim-receiver.js', 'js/lim/lim-hub.js', 'js/lim/lim-page.js',
    'lim.config.js', 'lim.html', 'index.html', 'js/hub.js',
  ];
  const bad = [];
  const RE = /localhost|127\.0\.0\.1|192\.168\.|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b172\.(1[6-9]|2\d|3[01])\./;
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    /* i COMMENTI possono citare localhost (es. "su http non-localhost"):
       conta solo il CODE — togliamo i commenti di riga e di blocco */
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    code.split('\n').forEach((line, i) => {
      if (RE.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 70)}`);
    });
  }
  ok('C: percorso messaggio SENZA localhost/IP-LAN', bad.length === 0, bad.slice(0, 3).join(' | '));

  await browser.close();
  ntfy.kill();
  server2.close();

  console.log(`\n════ RISULTATO FIREWALL: ${pass} passed, ${fail} failed ════\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });