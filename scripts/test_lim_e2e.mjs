/* ============================================================================
   test_lim_e2e.mjs — E2E: 30 CONTESTI BROWSER + 30 PUBLISHER CONCORRENTI
   ----------------------------------------------------------------------------
   Due livelli di concorrenza (la sandbox ha ~2 GB di RAM: 30 renderer Chromium
   simultanei non ci stanno — in produzione i 30 PC sono macchine DISTINTE,
   quindi la concorrenza reale è quella di 30 browser separati, qui replicata
   a livello di relay con client Node):

   FASE 1 — 30 publisher MQTT concorrenti (client Node, uno per "PC"):
            60 messaggi simultanei → nessun perdita, nessun dup, ordine per PC.
   FASE 2 — 30 contesti Chromium REALI (3 onde da 10, stagger 100 ms):
            ognuno apre il vero pannello dell'hub e invia 2 messaggi attendendo
            l'ACK della LIM. Verifica: 60/60 arrivati, 0 dup, ordine per PC.
            (Cooldown per-PC e rate-limit sono verificati in test_lim.mjs:
             qui l'override mette perClientMs a 0 per isolare concorrenza.)

   Uso: node scripts/test_lim_e2e.mjs     (da hub/, server su :8765)
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import './_node_shim.mjs';
import { WebSocket } from 'ws';
globalThis.WebSocket = WebSocket;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUB = 'http://localhost:8765';
const KEY = 'E2ELIM000000000000000A';            // 22 char b64url
const N_PC = 30;

const { deriveEvent, seal } = await import('../js/lim/lim-crypto.js');
const mqtt = (await import('../vendor/mqtt/mqtt.esm.js')).default;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};

const OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 2000, heartbeatStaleMs: 6000,
            perClientMs: 0, globalPerMin: 5000, cooldownMs: 100,
            storeMax: 100, seenMax: 500, queueMs: 100 },
  transports: [
    { id: 'mqtt-emqx',  kind: 'mqtt', url: 'ws://localhost:8084/mqtt', label: 'MQTT e2e' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788',    label: 'ntfy e2e' },
  ],
};`;

async function main() {
  console.log(`\n════ E2E LIM · ${N_PC} PC concorrenti (2 fasi) ════\n`);

  const aedes = spawn(process.execPath, [join(ROOT, 'scripts/local-mqtt-relay.mjs'), '8084'], { cwd: ROOT, stdio: 'ignore' });
  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));

  const derived = await deriveEvent(KEY);
  const mqttTopicIn = `limmsg/${derived.topicId}/in`;

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });

  /* ---- LIM (proiettore) ---- */
  const lim = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const limErrors = [];
  lim.on('pageerror', (e) => limErrors.push(String(e)));
  await lim.addInitScript(OVERRIDE);
  await lim.goto(`${HUB}/lim.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await lim.waitForTimeout(1000);
  const limReady = await lim.evaluate(() => !!window.__LIM_RECEIVER?.state?.keyPresent);
  ok('E2E: LIM pronta', limReady);

  /* ================= FASE 1: 30 publisher Node concorrenti ================= */
  console.log('  … fase 1: 30 publisher MQTT concorrenti');
  const clients = [];
  for (let i = 0; i < N_PC; i++) {
    const c = mqtt.connect('ws://localhost:8084/mqtt', {
      clientId: 'e2e-node-' + String(i).padStart(2, '0'),
      protocolVersion: 4, connectTimeout: 6000, reconnectPeriod: 0,
      forceNativeWebSocket: true,
    });
    clients.push(c);
  }
  await Promise.all(clients.map((c) => new Promise((resolve, reject) => {
    c.once('connect', resolve);
    c.once('error', reject);
    setTimeout(() => reject(new Error('connect timeout')), 7000);
  })));
  ok('E2E-fase1: 30 client MQTT connessi simultaneamente', true);

  /* tutti.publicano 2 messaggi "quasi insieme" (Promise.all su 60 publish) */
  const tasks = [];
  for (let i = 0; i < N_PC; i++) {
    const pc = String(i).padStart(2, '0');
    for (const letter of ['a', 'b']) {
      const env = await seal(derived.aesKey, { cl: 'e2e-node-' + pc, n: 'Node' + pc, m: `conc-${letter}-${pc}`, ts: Date.now() });
      tasks.push(new Promise((resolve) => clients[i].publish(mqttTopicIn, JSON.stringify(env), { qos: 0 }, () => resolve())));
    }
  }
  await Promise.all(tasks);

  let conc = null;
  for (let i = 0; i < 20; i++) {
    await lim.waitForTimeout(700);
    conc = await lim.evaluate(() => {
      const msgs = window.__LIM_RECEIVER.state.messages.filter((m) => m.msg.startsWith('conc-'));
      const byPc = {};
      for (const m of msgs) { const p = m.msg.split('-'); (byPc[p[2]] ||= []).push(m); }
      const orderOk = Object.values(byPc).every((arr) => {
        const a = arr.find((m) => m.msg.split('-')[1] === 'a');
        const b = arr.find((m) => m.msg.split('-')[1] === 'b');
        return a && b && a.ts <= b.ts;
      });
      const ids = new Set(msgs.map((m) => m.id));
      return { count: msgs.length, pcs: Object.keys(byPc).length, dup: window.__LIM_RECEIVER.state.stats.dup, orderOk, unique: ids.size };
    });
    if (conc.count >= 60) break;
  }
  ok('E2E-fase1: 60/60 messaggi arrivati (nessuna perdita)', conc.count === 60, JSON.stringify(conc));
  ok('E2E-fase1: 30 PC distinti, 2 messaggi ciascuno', conc.pcs === 30, `pcs=${conc.pcs}`);
  ok('E2E-fase1: nessun duplicato', conc.dup === 0 && conc.unique === conc.count, JSON.stringify(conc));
  ok('E2E-fase1: ordine per-PC rispettato', conc.orderOk === true);

  /* puliamo lo store per la fase 2 */
  await lim.evaluate(() => window.__LIM_RECEIVER.clearAll());
  for (const c of clients) { try { c.end(true); } catch (_) {} }

  /* ================= FASE 2: 30 contesti Chromium (3 onde × 10) ================= */
  console.log('  … fase 2: 30 contesti browser reali (3 onde da 10)');
  const WAVES = 3, PER_WAVE = 10;
  const results = [];
  let nextPc = 0;

  async function runPc(i) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    try {
      await page.addInitScript(OVERRIDE);
      await page.goto(`${HUB}/index.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#limLaunch', { timeout: 20000 });
      await page.click('#limLaunch');
      await page.waitForFunction(() => window.__LIM?.client?.keyPresent === true, null, { timeout: 20000 });
      await page.waitForFunction(() => window.__LIM?.client?.limOnline?.() === true, null, { timeout: 20000 });
      const pc2 = String(i).padStart(2, '0');
      const a = await page.evaluate(async ({ pc2, cid }) => {
        const c = window.__LIM.client;
        return c.publishMessage({ name: 'Ctx' + pc2, msg: 'e2e-a-' + pc2, clientId: cid + '-a' });
      }, { pc2, cid: 'e2e-pc-' + pc2 });
      const b = await page.evaluate(async ({ pc2, cid }) => {
        const c = window.__LIM.client;
        return c.publishMessage({ name: 'Ctx' + pc2, msg: 'e2e-b-' + pc2, clientId: cid + '-b' });
      }, { pc2, cid: 'e2e-pc-' + pc2 });
      return { i, a, b, errs };
    } catch (e) {
      return { i, a: { ok: false, reason: 'exc:' + e.message }, b: { ok: false, reason: 'exc:' + e.message }, errs };
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  for (let w = 0; w < WAVES; w++) {
    const wave = [];
    for (let k = 0; k < PER_WAVE; k++) {
      wave.push(runPc(nextPc++));
      await new Promise((r) => setTimeout(r, 100));     // stagger: non tutti allo stesso ms
    }
    const waveRes = await Promise.all(wave);
    results.push(...waveRes);
    const waveOk = waveRes.every((r) => r.a.ok && r.b.ok);
    console.log(`  … onda ${w + 1}/${WAVES}: ${waveRes.filter((r) => r.a.ok && r.b.ok).length}/10 PC ok`);
    if (!waveOk) break;
  }

  const allOk = results.length === N_PC && results.every((r) => r.a.ok === true && r.b.ok === true);
  const bad = results.filter((r) => !(r.a.ok && r.b.ok));
  ok(`E2E-fase2: ${results.length}/${N_PC} contesti browser con ACK (60 invii)`, allOk,
     bad.length ? JSON.stringify(bad.slice(0, 3).map((r) => ({ i: r.i, a: r.a, b: r.b }))) : '');
  const noErrors = results.every((r) => r.errs.length === 0);
  ok('E2E-fase2: nessun pageerror sui contesti', noErrors, results.filter((r) => r.errs.length).slice(0, 2).map((r) => r.errs[0]).join(' | '));

  await lim.waitForTimeout(2500);
  const check = await lim.evaluate(() => {
    const msgs = window.__LIM_RECEIVER.state.messages;
    const stats = window.__LIM_RECEIVER.state.stats;
    const byPc = {};
    for (const m of msgs) {
      const parts = m.msg.split('-');            // ['e2e', 'a'|'b', '05']
      const pc = parts[2] || '?';
      (byPc[pc] ||= []).push(m);
    }
    const pcOk = Object.keys(byPc).length === 30 && Object.values(byPc).every((arr) => arr.length === 2);
    const orderOk = pcOk && Object.values(byPc).every((arr) => {
      const a = arr.find((m) => m.msg.split('-')[1] === 'a');
      const b = arr.find((m) => m.msg.split('-')[1] === 'b');
      return a && b && a.ts <= b.ts;
    });
    const ids = new Set(msgs.map((m) => m.id));
    return {
      count: msgs.length, uniqueIds: ids.size, displayed: stats.displayed,
      dup: stats.dup, filtered: stats.filtered, ratelimited: stats.ratelimited, badShape: stats.badShape,
      orderOk, pcs: Object.keys(byPc).length,
      nodes: document.querySelectorAll('#limTicker .lim-msg').length,
    };
  });
  ok('E2E-fase2: 60 messaggi browser mostrati (nessuna perdita)', check.count === 60, JSON.stringify(check));
  ok('E2E-fase2: nessun duplicato', check.dup === 0 && check.uniqueIds === check.count, `dup=${check.dup}`);
  ok('E2E-fase2: niente filtrati / rate-limit / forma errata', check.filtered === 0 && check.ratelimited === 0 && check.badShape === 0, JSON.stringify(check));
  ok('E2E-fase2: ordine per-PC rispettato', check.orderOk === true && check.pcs === 30);
  ok('E2E: LIM senza pageerror', limErrors.length === 0, limErrors.slice(0, 2).join(' | '));

  await lim.screenshot({ path: '/home/user/qa-shots/lim-e2e-30pc.png' });

  await browser.close();
  aedes.kill();
  ntfy.kill();

  console.log(`\n════ RISULTATO E2E: ${pass} passed, ${fail} failed ════\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });