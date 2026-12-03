/* Screenshot delle due applicazioni (hub + LIM) per la consegna.
   Relay ntfy locale su :8788, server statico su :8765, chiave da event.key. */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './static-server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = readFileSync(join(ROOT, 'event.key'), 'utf8').trim();
const HUB = 'http://localhost:8765';
const SHOTS = join(ROOT, 'qa-shots');

const OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 1500, heartbeatStaleMs: 5000,
            perClientMs: 0, globalPerMin: 5000, cooldownMs: 100,
            storeMax: 100, seenMax: 500, queueMs: 100 },
  transports: [
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788', label: 'ntfy (demo)' },
  ],
};`;

const MSGS = [
  ["Carlo", "Benvenuti al Open Day!"],
  ["Giulia", "L'Oracolo di Delfi è TOP"],
  ["Francesco", "La sede in 3D è spettacolare"],
  ["Alessia", "Voto 10 alla cartolina!"],
  ["Marco", "8-Bit School è il migliore"],
  ["Sara", "Grazie a tutto il team!"],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  const server = await startServer(8765, ROOT);
  await sleep(800);

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });

  /* ---- LIM (proiettore) ---- */
  const lim = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await lim.addInitScript(OVERRIDE);
  await lim.goto(`${HUB}/lim.html#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await lim.waitForTimeout(1500);

  /* ---- HUB (PC laboratorio) ---- */
  const hub = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await hub.addInitScript(OVERRIDE);
  await hub.goto(`${HUB}/index.html#k=${KEY}`, { waitUntil: 'domcontentloaded' });
  await sleep(3000);                                   // lascia respirare l'arcade
  await hub.screenshot({ path: join(SHOTS, 'app-hub-home.png') });

  await hub.waitForSelector('#limLaunch', { timeout: 15000 });
  await hub.click('#limLaunch');
  await hub.waitForFunction(() => window.__LIM?.client?.limOnline?.() === true, null, { timeout: 25000 });

  /* compila la UI come farebbe un visitatore (nome + messaggio) e invia */
  for (const [n, m] of MSGS) {
    await hub.evaluate(({ n, m }) => {
      const nameEl = document.getElementById('limName');
      const msgEl = document.getElementById('limMsg');
      if (nameEl) { nameEl.value = n; nameEl.dispatchEvent(new Event('input')); }
      if (msgEl) { msgEl.value = m; msgEl.dispatchEvent(new Event('input')); }
    }, { n, m });
    const res = await hub.evaluate(async ({ n, m }) => {
      const c = window.__LIM.client;
      return c.publishMessage({ name: n, msg: m, clientId: 'shot-' + Math.random().toString(36).slice(2, 9) });
    }, { n, m });
    console.log(`  invio ${n}: ${JSON.stringify(res)}`);
    await sleep(350);
  }
  await sleep(1200);
  await hub.screenshot({ path: join(SHOTS, 'app-hub-lim-panel.png') });

  await sleep(2000);                                   // ticker animato
  await lim.screenshot({ path: join(SHOTS, 'app-lim.png') });

  const shown = await lim.evaluate(() => window.__LIM_RECEIVER.state.stats.displayed);
  console.log(`  LIM: mostrati ${shown} messaggi`);

  await browser.close();
  ntfy.kill();
  server.close();
  console.log('  screenshot in', SHOTS);
  process.exit(0);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });