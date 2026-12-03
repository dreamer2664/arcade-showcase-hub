/* ============================================================================
   TEST BUDGET/LIMITI ntfy (nuovo, post-review P1-1)
   ----------------------------------------------------------------------------
   Verifica che il lato CLIENT rispetti i tetti reali di ntfy.sh PER IP
   (verificati: 60 req a bucket + 1/5s di refill · 250 msg/giorno · 30 SSE):

     1. publish oltre dailyMsgCap → { ok:false, reason:'relay-budget' }
        SENZA toccare il relay (il budget client-side blocca prima);
     2. canSpend('heartbeat') → false quando dayCount ≥ cap − hbReserve;
     3. 429 del relay + Retry-After → publish successivo fallisce con
        { ok:false, reason:'relay-saturated' } (client NON riprova);
     4. SSE che muore (NTFY_MOCK_SSE_DROP) → il client non si arrende:
        lo stato resta utilizzabile e l'invio possibile (unknown/online,
        mai 'offline' solo per un SSE rotto);
     5. il relay con NTFY_MOCK_LIMITS=1 risponde davvero 429 su POST
        oltre il tetto giornaliero (il mock ora applica i limiti veri).

   Uso: node scripts/test_lim_budget.mjs   (richiede 8788 libero)
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from './static-server.mjs';
import { randomEventKey } from '../js/lim/lim-crypto.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUB = 'http://localhost:8765';
const KEY = 'BUDGETLIM0000000000000A';   // 22 char b64url

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};

async function main() {
  console.log('\n════ TEST BUDGET ntfy (429 + tetto giornaliero) ════\n');

  /* relay ntfy CON limiti attivi: cap giornaliero 5 per poterli saturare in fretta */
  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, NTFY_MOCK_LIMITS: '1', NTFY_MOCK_DAILY: '5' } });
  const ntfyClean = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8790'],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, NTFY_MOCK_DAILY: '50' } });
  await new Promise((r) => setTimeout(r, 700));

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });

  /* ---------- 1. mock applica davvero i limiti (dal processo Node) ---------- */
  {
    let saw429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch('http://localhost:8788/lim-budtest', { method: 'POST', body: 'x' + i });
      if (r.status === 429) { saw429 = true; ok('MOCK: 429 con Retry-After oltre il cap giornaliero', r.headers.get('retry-after') !== null); break; }
    }
    ok('MOCK: il tetto giornaliero (NTFY_MOCK_DAILY=5) genera 429', saw429);
  }

  /* ---------- 2. client: budget client-side prima del 429 ---------- */
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(`
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2000, heartbeatMs: 5000, heartbeatStaleMs: 15000,
            perClientMs: 0, globalPerMin: 100000, cooldownMs: 0,
            storeMax: 50, seenMax: 200, queueMs: 0 },
  ntfy: { dailyMsgCap: 3, hbReserve: 1, sseGiveUpMs: 3000 },
  transports: [
    { id: 'ntfy-budget', kind: 'ntfy', url: 'http://localhost:8788', label: 'ntfy budget' },
  ],
};`);
  await page.goto(`${HUB}/index.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#limLaunch', { timeout: 15000 });

  /* il mock ora è SATURO (5 POST): il client deve vedere 429 dal relay */
  const sat0 = await page.evaluate(async () => {
    const { createLimClient } = await import('/js/lim/lim-client.js');
    const c = await createLimClient({ keyB64: new URL(location.href).hash.slice(3).split('?')[0] });
    await c.connect();
    const r = await c.publishMessage({ name: 'Sat0', msg: 'mock-saturo-429', clientId: 'sat0-cl' });
    c.close();
    return r;
  });
  ok('CLIENT: 429 del relay → reason relay-saturated (nessun retry infinito)',
     sat0.ok === false && sat0.reason === 'relay-saturated',
     JSON.stringify(sat0));

  const budget = await page.evaluate(async () => {
    /* relay pulito su :8790 (cap mock 50) ma cap CLIENT 3 → il blocco deve
       arrivare dal budget client-side, prima di toccare il relay */
    const { createLimClient } = await import('/js/lim/lim-client.js');
    const cfg = JSON.parse(JSON.stringify(window.getConfig()));
    cfg.transports = [{ id: 'ntfy-budget', kind: 'ntfy', url: 'http://localhost:8790', label: 'ntfy budget' }];
    const c = await createLimClient({ cfg });
    await c.connect();
    const out = [];
    for (let i = 0; i < 6; i++) {
      out.push(await c.publishMessage({ name: 'B' + i, msg: 'msg-budget-' + i, clientId: 'bud-cl' }));
    }
    c.close();
    return out;
  });
  const okCount = budget.filter((r) => r.ok).length;
  const budgetBlocked = budget.filter((r) => !r.ok && r.reason === 'relay-budget');
  ok('CLIENT: oltre dailyMsgCap (3) → relay-budget SENZA 429 del relay',
     okCount === 3 && budgetBlocked.length === 3,
     JSON.stringify(budget.map((r) => (r.ok ? 'ok' : r.reason))));

  /* ---------- 4. SSE rotto: il client non diventa offline per questo ---------- */
  /* nuovo relay con SSE-drop dopo 1 messaggio: la LIM pubblica, l'SSE del
     client muore → deve andare in polling/riprova, non arrendersi */
  const ntfyDrop = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8789'],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, NTFY_MOCK_SSE_DROP: '1' } });
  await new Promise((r) => setTimeout(r, 700));
  const page2 = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page2.addInitScript(`
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2000, heartbeatMs: 5000, heartbeatStaleMs: 15000,
            perClientMs: 0, globalPerMin: 100000, cooldownMs: 0,
            storeMax: 50, seenMax: 200, queueMs: 0 },
  ntfy: { dailyMsgCap: 250, hbReserve: 40, sseGiveUpMs: 2000 },
  transports: [
    { id: 'ntfy-drop', kind: 'ntfy', url: 'http://localhost:8789', label: 'ntfy drop' },
  ],
};`);
  await page2.goto(`${HUB}/index.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await page2.waitForSelector('#limLaunch', { timeout: 15000 });
  const sse = await page2.evaluate(async () => {
    const { createLimClient } = await import('/js/lim/lim-client.js');
    const c = await createLimClient({ keyB64: new URL(location.href).hash.slice(3).split('?')[0] });
    await c.connect();
    await new Promise((r) => setTimeout(r, 3500));   // lascia che l'SSE muoia
    const st1 = c.limState();
    const r = await c.publishMessage({ name: 'Drop', msg: 'sse-rotto-ma-inviato', clientId: 'drop-cl' });
    c.close();
    return { st1, r };
  });
  ok('SSE ROTTO: lo stato non va in offline (unknown = invio possibile)',
     sse.st1 !== 'offline', JSON.stringify(sse.st1));
  ok('SSE ROTTO: l\'invio riesce comunque (post HTTP indipendente dall\'SSE)',
     sse.r.ok === true && sse.r.confirmed === false, JSON.stringify(sse.r));

  /* ---------- 5. heartbeat LIM su ntfy: arriva solo con MQTT spento ---------- */
  const lim = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await lim.addInitScript(`
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2000, heartbeatMs: 3000, heartbeatStaleMs: 9000,
            perClientMs: 0, globalPerMin: 100000, cooldownMs: 0,
            storeMax: 50, seenMax: 200, queueMs: 0, ntfyHbMinMs: 60000 },
  transports: [
    { id: 'ntfy-only', kind: 'ntfy', url: 'http://localhost:8789', label: 'ntfy solo' },
  ],
};`);
  await lim.goto(`${HUB}/lim.html?debug=1#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await lim.waitForTimeout(2500);
  const hb = await lim.evaluate(() => {
    const s = window.__LIM_RECEIVER.state.stats;
    return { hbSent: s.hbSent, received: s.received };
  });
  ok('LIM: con solo ntfy l\'heartbeat parte (budget ≥60 s, canSpend)',
     hb.hbSent >= 1, JSON.stringify(hb));

  await browser.close();
  ntfy.kill(); ntfyClean.kill(); ntfyDrop.kill();

  console.log(`\n  ${pass}/${pass + fail} check superati${fail ? ' — FALLITI: ' + fail : ''}\n`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });