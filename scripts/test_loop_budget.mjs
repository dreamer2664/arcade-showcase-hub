/* ============================================================================
   VALIDAZIONE LOOP BUDGET — il modello DEVE coincidere con la realtà misurata
   ----------------------------------------------------------------------------
   Requisito (punto 7 del budget in loop): sul mock ntfy con i limiti REALI,
   il numero di loop completati prima del primo 429 deve coincidere col
   calcolo (±2%). Qui:

     1. model-vs-model: asserzioni sui valori attesi del modello
        (ntfyModel/internalModel: heartbeat 60 s vs 300 s, caso NEGATIVO,
        mode B con SSE sforati);
     2. driver mode A (ACK saltato, c=1 msg/loop) contro mock DAILY=250:
        loop completati prima del 429 == 250 ±2%;
     3. driver mode B (in+ack, c=2 msg/loop) contro mock DAILY=250:
        == 125 ±2%;
     4. driver burst (refill REALE 1/5 s, quota giornaliera altissima):
        == 60 ±2% (L_burst = floor(60/1)).

   Il mock (scripts/local-ntfy-relay.mjs) applica i limiti veri di ntfy.sh:
   bucket 60 + refill configurabile (NTFY_MOCK_REFILL_MS), tetto giornaliero
   (NTFY_MOCK_DAILY), 429 + Retry-After.

   Uso: node scripts/test_loop_budget.mjs
   ========================================================================== */

import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ntfyModel, internalModel, costPerLoop, LIMITS, computeModel } from './loop_budget.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const within2 = (measured, model) => Math.abs(measured - model) / Math.max(1, model) <= 0.02;

/* driver: POST sequenziali finché il relay risponde 429.
   loopsPerUnit = messaggi consumati per UN loop sul relay. */
async function driveUntil429(port, loopsPerUnit, totalUnits) {
  let loops = 0;
  for (let i = 0; i < totalUnits; i++) {
    let got429 = false;
    for (let u = 0; u < loopsPerUnit; u++) {
      const r = await fetch(`http://localhost:${port}/lim-budget-driver`, {
        method: 'POST', body: `loop-${i}-${u}`,
      });
      if (r.status === 429) { got429 = true; break; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
    }
    if (got429) break;
    loops++;
  }
  return loops;
}

function startMock(port, env) {
  return spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), String(port)],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, ...env } });
}

async function main() {
  console.log('\n════ VALIDAZIONE LOOP BUDGET (modello vs mock con limiti reali) ════\n');

  /* ---------- 1. asserzioni sul modello ---------- */
  const m60 = ntfyModel({ T: 4, mode: 'A', hbGapS: 60 });
  ok('modello: ntfy T=4h hb 60s → daily 10 (f=240 msg di heartbeat)', m60.daily === 10, `daily=${m60.daily}`);
  const m300 = ntfyModel({ T: 4, mode: 'A', hbGapS: 300 });
  ok('modello: ntfy T=4h hb 300s → daily 202 (f=48 msg)', m300.daily === 202, `daily=${m300.daily}`);
  ok('modello: bottleneck ntfy = messaggi/giorno (non richieste/banda)', m300.bottleneck === 'messaggi/giorno', m300.bottleneck);
  const mNeg = ntfyModel({ T: 8, mode: 'A', hbGapS: 60 });
  ok('modello: T=8h hb 60s → daily NEGATIVO → design bug dichiarato', mNeg.daily < 0 && mNeg.designBug === true, `daily=${mNeg.daily}`);
  const mB = ntfyModel({ T: 4, mode: 'B', hbGapS: 300, pcs: 30 });
  ok('modello: mode B con 30 hub → SSE 32/30 sforati → design bug', mB.sse.ok === false && mB.designBug === true, JSON.stringify(mB.sse));
  const mB28 = ntfyModel({ T: 4, mode: 'B', hbGapS: 300, pcs: 28 });
  /* mode B: f = (4·3600/300)·c.msg(2) = 96 msg di heartbeat → floor((250−96)/2) = 77 */
  ok('modello: mode B con 28 hub → SSE 30/30 ok, daily 77 (f=96, c=2)', mB28.sse.ok === true && mB28.daily === 77, JSON.stringify({ sse: mB28.sse, daily: mB28.daily }));
  const mi = internalModel({ T: 4 });
  ok('modello: interno T=4h → 4800 loop, bottleneck globalPerMin', mi.lMax === 4800 && /globalPerMin/.test(mi.bottleneck), JSON.stringify(mi));
  const mc = computeModel({ eventHours: 4 });
  ok('modello: scenario sano → L_max pianificato 2400 (safety 0.5)', mc.scenarios.healthy.planned === 2400, String(mc.scenarios.healthy.planned));
  ok('costo/loop: mode A c.msg=1, mode B c.msg=2', costPerLoop('A').msg === 1 && costPerLoop('B').msg === 2);

  /* ---------- 2. driver mode A vs mock (DAILY=250, refill veloce) ---------- */
  const mockA = startMock(8795, { NTFY_MOCK_LIMITS: '1', NTFY_MOCK_DAILY: '250', NTFY_MOCK_REFILL_MS: '1' });
  await new Promise((r) => setTimeout(r, 600));
  const loopsA = await driveUntil429(8795, 1, 400);
  const modelA = Math.floor((LIMITS.ntfy.msgDaily - 0) / costPerLoop('A').msg);   // driver: f=0
  ok(`mock mode A: loop prima del 429 = ${loopsA}, modello = ${modelA} (±2%)`,
     within2(loopsA, modelA), `loops=${loopsA}`);

  /* ---------- 3. driver mode B vs mock (in+ack per loop) ---------- */
  const mockB = startMock(8796, { NTFY_MOCK_LIMITS: '1', NTFY_MOCK_DAILY: '250', NTFY_MOCK_REFILL_MS: '1' });
  await new Promise((r) => setTimeout(r, 600));
  const loopsB = await driveUntil429(8796, 2, 400);
  const modelB = Math.floor(LIMITS.ntfy.msgDaily / costPerLoop('B').msg);
  ok(`mock mode B: loop prima del 429 = ${loopsB}, modello = ${modelB} (±2%)`,
     within2(loopsB, modelB), `loops=${loopsB}`);

  /* ---------- 4. burst vs mock (refill REALE 1/5 s, quota giornaliera alta) ---------- */
  const mockC = startMock(8797, { NTFY_MOCK_LIMITS: '1', NTFY_MOCK_DAILY: '100000', NTFY_MOCK_REFILL_MS: '5000' });
  await new Promise((r) => setTimeout(r, 600));
  const loopsC = await driveUntil429(8797, 1, 200);
  const modelC = Math.floor(LIMITS.ntfy.reqBurst / costPerLoop('A').req);
  ok(`mock burst (refill reale): loop prima del 429 = ${loopsC}, modello = ${modelC} (±2%)`,
     within2(loopsC, modelC), `loops=${loopsC}`);

  mockA.kill(); mockB.kill(); mockC.kill();
  console.log(`\n  ${pass}/${pass + fail} check superati${fail ? ' — FALLITI: ' + fail : ''}\n`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });