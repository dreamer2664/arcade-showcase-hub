import { chromium } from 'playwright';
const browser = await chromium.launch();
const hubA = await browser.newPage();
hubA.on('console', m => console.log('[console]', m.text().slice(0, 140)));
hubA.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
await hubA.addInitScript(`window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 3000, heartbeatStaleMs: 8000, perClientMs: 0, globalPerMin: 500, cooldownMs: 100, storeMax: 100, seenMax: 500, queueMs: 100 },
  ntfy: { sseGiveUpMs: 8000, dailyMsgCap: 250, hbReserve: 40 },
  transports: [
    { id: 'mqtt-emqx', kind: 'mqtt', url: 'ws://localhost:9/mqtt', label: 'bloccato' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788', label: 'ntfy locale' },
  ]
};`);
await hubA.goto('http://localhost:8765/index.html?debug=1#k=FWLIM0000000000000000A', { waitUntil: 'domcontentloaded' });
await hubA.waitForSelector('#limLaunch', { timeout: 15000 });
await hubA.click('#limLaunch');
await hubA.waitForTimeout(6000);
await hubA.waitForTimeout(14000);
console.log('statuses:', await hubA.evaluate(() => JSON.stringify(window.__LIM?.client?.statuses?.())));
console.log('hb:', await hubA.evaluate(() => JSON.stringify({ hb: window.__LIM?.client?.lastHeartbeatAt, st: window.__LIM?.client?.limState?.() })));
/* SSE diretto dalla pagina: EventSource su /hb topic? */
const sse = await hubA.evaluate(async () => {
  const ev = new EventSource('http://localhost:8788/lim-test-hb/sse');
  const got = await new Promise((res) => {
    ev.onopen = () => res('open');
    ev.onerror = () => res('error');
    setTimeout(() => res('timeout'), 3000);
  });
  ev.close();
  return got;
});
console.log('sse diretto:', sse);
/* cosa sta davvero succedendo nel client */
console.log('diag:', await hubA.evaluate(async () => {
  const out = { active: null, statuses: null, es: [] };
  try {
    out.active = window.__LIM.client.activeId();
    out.statuses = window.__LIM.client.statuses();
    const r = await fetch('http://localhost:8788/lim-fwlim00-hb/sse');
    out.sseHttp = r.status;
    out.headers = [...r.headers.entries()].filter(([k]) => k.includes('type') || k.includes('cache'));
  } catch (e) { out.err = e.message; }
  return JSON.stringify(out);
}));
/* prova manuale: un solo topic SSE, come farebbe il transport */
const manual = await hubA.evaluate(async () => {
  try {
    const es = new EventSource('http://localhost:8788/lim-fwlim00-hb/sse');
    const r = await new Promise((res) => { es.onopen = () => res('open'); es.onerror = () => res('err'); setTimeout(() => res('to'), 2500); });
    es.close();
    return r;
  } catch (e) { return 'throw ' + e.message; }
});
console.log('manual sse:', manual);
await browser.close();
process.exit(0);
