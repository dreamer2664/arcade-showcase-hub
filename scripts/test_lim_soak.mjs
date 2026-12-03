/* ============================================================================
   test_lim_soak.mjs — SOAK: 2000 messaggi accelerati sulla LIM
   ----------------------------------------------------------------------------
   · Sender lato NODE (veloce, zero RAM browser): sigilla 2000 messaggi e li
     pubblica su DUE trasporti insieme (MQTT locale + ntfy locale) → la LIM
     deve deduppare (ogni messaggio mostrato UNA volta) e tenere il DOM
     limitato anche dopo 8 h di evento simulato.
   · Verifiche:
       - displayed == 2000, dup == 2000, received == 4000
       - nodi DOM ≤ 40, store ≤ 100, seen ≤ 500 (tetti hard)
       - heap JS stabile (crescita mid→end contenuta)
       - RECONNECT: relay ntfy ucciso e riavviato → torna 'online' da solo
   Uso: node scripts/test_lim_soak.mjs        (da hub/)
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import './_node_shim.mjs';                       // navigator minimo per il bundle mqtt
import { WebSocket } from 'ws';
globalThis.WebSocket = WebSocket;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUB = 'http://localhost:8765';
const KEY = 'SOAKLIM00000000000000A';           // 22 char b64url
const N_MESSAGES = 2000;

const { deriveEvent, seal } = await import('../js/lim/lim-crypto.js');
const mqtt = (await import('../vendor/mqtt/mqtt.esm.js')).default;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};

const NAMES = ['Luna', 'Marco', 'Sara', 'Teo', 'Alice', 'Luca', 'Giulia', 'Milo', 'Nina', 'Pietro'];
const MSGS = ['Auguri a tutti!', 'Bravi ragazzi!', 'Che bella scuola!', 'Forza Casardi!', 'Grazie di tutto!', 'Sei stato bravo!', 'Che bel progetto!', 'Continuate così!', 'Grandi tutti!', ' Complimenti!'.trim()];

async function main() {
  console.log('\n════ SOAK LIM · 2000 messaggi accelerati ════\n');

  const aedes = spawn(process.execPath, [join(ROOT, 'scripts/local-mqtt-relay.mjs'), '8084'], { cwd: ROOT, stdio: 'ignore' });
  let ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));

  const derived = await deriveEvent(KEY);
  const topicIn = `lim-${derived.topicId}-in`;
  const mqttTopicIn = `limmsg/${derived.topicId}/in`;

  /* ---- sender MQTT (node) ---- */
  const mqttClient = mqtt.connect('ws://localhost:8084/mqtt', {
    clientId: 'soak-sender', protocolVersion: 4, connectTimeout: 5000, reconnectPeriod: 1000,
    /* il bundle vendorizzato è browser-first: in NODE forza il percorso
       WebSocket nativo (globalThis.WebSocket = ws). Nei browser non serve. */
    forceNativeWebSocket: true,
  });
  await new Promise((resolve, reject) => {
    mqttClient.once('connect', resolve);
    mqttClient.once('error', reject);
    setTimeout(() => reject(new Error('mqtt sender timeout')), 6000);
  });
  const mqttPublish = (topic, text) => new Promise((resolve) => mqttClient.publish(topic, text, { qos: 0 }, () => resolve()));

  const ntfyPost = async (text) => {
    await fetch(`http://localhost:8788/${topicIn}`, { method: 'POST', body: text, cache: 'no-store' });
  };

  /* ---- pagina LIM ---- */
  const OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 5000, heartbeatStaleMs: 15000,
            perClientMs: 0, globalPerMin: 1000000, cooldownMs: 0,
            storeMax: 100, seenMax: 500, queueMs: 0, maxAgeMs: 120000, clockSkewMs: 60000 },
  transports: [
    { id: 'mqtt-local', kind: 'mqtt', url: 'ws://localhost:8084/mqtt', label: 'MQTT soak' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788',    label: 'ntfy soak' },
  ],
};`;

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.addInitScript(OVERRIDE);
  await page.goto(`${HUB}/lim.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  const ready = await page.evaluate(() => !!window.__LIM_RECEIVER?.state?.keyPresent);
  ok('SOAK: LIM pronta (chiave + receiver)', ready);

  const sample = () => page.evaluate(() => ({
    nodes: document.querySelectorAll('#limTicker .lim-msg').length,
    store: window.__LIM_RECEIVER.state.messages.length,
    seen: window.__LIM_RECEIVER.state.seen.size,
    heap: performance.memory ? performance.memory.usedJSHeapSize : 0,
    stats: { ...window.__LIM_RECEIVER.state.stats },
    queued: window.__LIM_RECEIVER.state ? undefined : undefined,
  }));

  /* ---- invio accelerato: 2000 × (mqtt + ntfy) a raffiche di 25 ---- */
  const t0 = Date.now();
  const samples = [];
  let sent = 0;
  const BATCH = 25;
  while (sent < N_MESSAGES) {
    const batch = [];
    for (let i = 0; i < BATCH && sent < N_MESSAGES; i++, sent++) {
      const cl = 'soak-cl-' + (sent % 50);
      const env = await seal(derived.aesKey, {
        cl,
        n: NAMES[sent % NAMES.length],
        m: MSGS[sent % MSGS.length],
        ts: Date.now(),
      });
      batch.push(JSON.stringify(env));
    }
    await Promise.all(batch.map((text) => Promise.all([mqttPublish(mqttTopicIn, text), ntfyPost(text)])));
    if (sent % 500 === 0) {
      const s = await sample();
      samples.push({ at: sent, ...s });
      console.log(`  … inviati ${sent}/${N_MESSAGES} — nodi ${s.nodes} · store ${s.store} · seen ${s.seen} · mostrati ${s.stats.displayed} · heap ${(s.heap / 1048576).toFixed(1)}MB`);
    }
  }
  console.log(`  invio completo in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  /* ---- attendiamo che la LIM processesse tutto ---- */
  let final = null;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(1000);
    final = await sample();
    if (final.stats.displayed >= N_MESSAGES) break;
  }
  samples.push({ at: sent, ...final });

  await page.waitForTimeout(2500);          // lascia drenare il queue di render
  final = await sample();
  ok('SOAK: tutti i 2000 messaggi mostrati', final.stats.displayed === N_MESSAGES, `displayed=${final.stats.displayed}`);
  ok('SOAK: dedup esatto (ogni messaggio 2 volte sui trasporti → 1 copia)', final.stats.dup === N_MESSAGES, `dup=${final.stats.dup}`);
  ok('SOAK: ricevuti 4000 envelope', final.stats.received === N_MESSAGES * 2, `received=${final.stats.received}`);
  ok('SOAK: ACK inviati dalla LIM', final.stats.ackSent >= N_MESSAGES, `ackSent=${final.stats.ackSent}`);
  ok('SOAK: DOM limitato ≤ 40 nodi', final.nodes <= 40, `nodes=${final.nodes}`);
  ok('SOAK: store limitato ≤ 100', final.store <= 100, `store=${final.store}`);
  ok('SOAK: seen limitato ≤ 500', final.seen <= 500, `seen=${final.seen}`);

  const mid = samples[Math.floor(samples.length / 2)];
  const heapGrowthMB = (final.heap - mid.heap) / 1048576;
  ok('SOAK: heap JS stabile (crescita mid→end < 15 MB)', heapGrowthMB < 15, `crescita=${heapGrowthMB.toFixed(1)}MB (mid ${(mid.heap / 1048576).toFixed(1)} → end ${(final.heap / 1048576).toFixed(1)})`);
  ok('SOAK: nessun pageerror', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

  await page.screenshot({ path: '/home/user/qa-shots/lim-soak-2000.png' });

  /* ---- RECONNECT: ntfy locale muore e rinasce → la LIM deve riprendersi da sola ---- */
  console.log('  … test reconnect: uccido il relay ntfy e lo riavvio');
  ntfy.kill();
  await page.waitForTimeout(4000);                       // SSE muore → offline
  const during = await page.evaluate(() => window.__LIM_RECEIVER.statuses());
  ok('RECONNECT: ntfy segnala offline quando il relay muore', during['ntfy-local'] === 'offline', JSON.stringify(during));
  ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  let backOnline = false;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => window.__LIM_RECEIVER.statuses());
    if (st['ntfy-local'] === 'online') { backOnline = true; break; }
  }
  ok('RECONNECT: ntfy torna online da solo dopo il riavvio', backOnline);
  const mqttStill = await page.evaluate(() => window.__LIM_RECEIVER.statuses());
  ok('RECONNECT: MQTT mai caduto durante il test', mqttStill['mqtt-local'] === 'online', JSON.stringify(mqttStill));

  await browser.close();
  mqttClient.end(true);
  aedes.kill();
  ntfy.kill();

  console.log(`\n════ RISULTATO SOAK: ${pass} passed, ${fail} failed ════\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });