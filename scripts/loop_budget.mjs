/* ============================================================================
   LOOP BUDGET — tutti i limiti del sistema LIM espressi in LOOP
   ----------------------------------------------------------------------------
   1 LOOP = un messaggio che completa il ciclo PC → LIM: l'hub pubblica, la LIM
   lo accetta (decifra, valida, filtra, rate-limit), lo mostra e rimanda
   l'ACK ok:true, e l'hub lo riceve. Rifiutati, duplicati e messaggi senza ACK
   NON sono loop: consumano risorse e sono contati come OVERHEAD.

   Modello (parametri in lim.config.js → budget{}):
     · per ogni risorsa R: quota Q_R, finestra, costo c_R in unità di R per UN
       loop, per trasporto;
     · overhead fisso f_R per unità di tempo (heartbeat/probe/keepalive) per la
       durata T dell'evento;
     · L_max(R) = floor((Q_R − f_R·T) / c_R);  a finestra: L_burst = B/c_R,
       L_sostenuti/min = ρ/c_R.  Risultato NEGATIVO → design bug, dichiarato;
     · L_max(trasporto) = min su R;  scenari di sistema + collo di bottiglia;
     · domanda D (30 PC, turni 15 min, 1 o 3 loop/visitante) e margine =
       L_max/D, con fattore di sicurezza 0.5 (IP scuola condiviso, relay
       pubblici senza garanzie: NON pianificare oltre il 50% della quota).

   Fonti limiti (vedi anche lim.config.js e REPORT_LOOP_BUDGET.md):
     · ntfy.sh: header ratelimit-policy MISURATI il 2026-12-02
       ("requests";q=60;w=300 · "messages";q=250;w=86400) + docs ufficiali
       (30 SSE/IP, 200 MB/24h, messaggio 4096 B) + server.yml (burst 60,
       replenish 5 s). Gli header NON arrivano su 200/404 (verificato: solo
       su 429) → la fonte primaria resta la misura del 2 dicembre.
     · broker MQTT pubblici (EMQX/HiveMQ/Mosquitto): quote anonymous
       NON DOCUMENTATE → «non documentato»; latenze misurate 2026-12-02
       (connect 319–713 ms, eco 497–1148 ms). Nessuna misura stress sui
       servizi pubblici: il costo per loop è solo il nostro protocollo.
     · limiti interni: lim.config.js (globalPerMin 20, perClientMs 30 s…).

   Uso: node scripts/loop_budget.mjs [--T 4] [--json] [--md] [--write]
        (--md = tabelle markdown per REPORT_LOOP_BUDGET.md)
   ========================================================================== */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------ limiti reali */
export const LIMITS = {
  ntfy: {
    msgDaily: 250,                    // "messages";q=250;w=86400 (misurato 2 dic) + docs
    reqBurst: 60,                     // "requests";q=60;w=300 (misurato) = server.yml burst
    reqWindowS: 300,                  // w=300 → sostenuto 60/300s = 12/min = 1 ogni 5 s
    sseLimit: 30,                     // docs: 30 sottoscrizioni concorrenti per visitor (IP)
    bytesDaily: 200 * 1024 * 1024,    // docs: 200 MB per visitor per 24 h (ntfy.sh)
    msgMaxB: 4096,                    // docs: lunghezza messaggio 4096 B (oltre → attachment)
    source: 'header ratelimit-policy misurati 2026-12-02 (lim.config.js) + docs.ntfy.sh + server.yml',
  },
  mqtt: {
    documented: false,
    note: 'EMQX/HiveMQ/Mosquitto pubblici: quote anonymous NON documentate. ' +
          'Latenze misurate 2026-12-02: connect 319–713 ms, eco 497–1148 ms. ' +
          'Nessuno stress sui servizi pubblici: nel modello il costo/loop è solo il nostro protocollo.',
  },
  internal: {
    globalPerMin: 20,                 // accettati/min (receiver = autorità)
    perClientMs: 30000,               // 1 messaggio ogni 30 s per PC
    seenMax: 500,                     // tetto MEMORIA (non quota)
    storeMax: 100,                    // tetto MEMORIA (non quota)
  },
  pages: {
    note: 'GitHub Pages: banda ~100 GB/mese (soft) — SOLO controllo: la pagina hub ' +
          '(~0.4 MB + vendor mqtt ~1.3 MB) si scarica 1 volta per PC/giorno: irrilevante.',
  },
};

/* ------------------------------------------------- costo per UN loop/trasporto */
/* mode 'A' = hub publish-only su ntfy (DESIGN ATTUALE: la LIM salta l'ACK,
   config ntfy.skipAckWhenPublishOnly) → 1 messaggio per loop.
   mode 'B' = iporetico: l'hub ascolta 'ack' su ntfy → 2 messaggi per loop
   (in + ack) e +1 SSE per ogni pagina hub. */
export function costPerLoop(mode) {
  const bytes = 420;                  // envelope {v,id,ts,c} ~340 B + HTTP (test)
  return mode === 'B'
    ? { msg: 2, req: 2, ssePerHub: 1, bytes: Math.round(bytes * 1.4) }
    : { msg: 1, req: 1, ssePerHub: 0, bytes };
}

/* --------------------------------------------------------------- modello ntfy */
export function ntfyModel({ T, mode = 'A', hbGapS = 60, safety = 0.5, pcs = 30 }) {
  const N = LIMITS.ntfy;
  const c = costPerLoop(mode);
  /* f_R: heartbeat della LIM su ntfy (solo con MQTT giù) = 1 msg ogni hbGapS.
     Il receiver lo ADATTA: oltre il 50% della quota il gap va a 300 s. */
  const fMsg = (T * 3600) / hbGapS * c.msg;
  const daily = Math.floor((N.msgDaily - fMsg) / c.msg);
  const burst = Math.floor(N.reqBurst / c.req);
  const sustainedPerMin = (N.reqBurst / N.reqWindowS) * 60 / c.req;
  const sustainedTotal = sustainedPerMin * T * 60;
  const sseLim = 2;                   // LIM ascolta in+probe su ntfy
  const sseHubs = mode === 'B' ? pcs : 0;
  const sseOk = sseLim + sseHubs <= N.sseLimit;
  const bytesLoops = Math.floor(N.bytesDaily / c.bytes);
  const rows = [
    { name: 'messaggi/giorno', value: daily },
    { name: 'richieste sostenute', value: Math.floor(sustainedTotal) },
    { name: 'banda (200 MB/24h)', value: bytesLoops },
  ];
  const minRow = rows.reduce((a, b) => (b.value < a.value ? b : a));
  return {
    mode, T, hbGapS, c, fMsg: Math.round(fMsg),
    daily, burst,
    sustainedPerMin: Math.round(sustainedPerMin * 10) / 10,
    sse: { needed: sseLim + sseHubs, limit: N.sseLimit, ok: sseOk },
    lMax: minRow.value, bottleneck: minRow.name,
    designBug: daily < 0 || !sseOk,
    planned: Math.floor(minRow.value * safety),
  };
}

/* ------------------------------------------------------------ modello interno */
export function internalModel({ T, safety = 0.5, pcs = 30 }) {
  const I = LIMITS.internal;
  const globalLoops = I.globalPerMin * T * 60;
  const perPcLoops = (60000 / I.perClientMs) * T * 60 * pcs;
  const binding = Math.min(globalLoops, perPcLoops);
  return {
    globalLoops: Math.floor(globalLoops),
    perPcLoops: Math.floor(perPcLoops),
    lMax: Math.floor(binding),
    bottleneck: globalLoops <= perPcLoops
      ? `interno globalPerMin (${I.globalPerMin}/min)`
      : `interno perClientMs (${pcs} PC × 2/min)`,
    planned: Math.floor(binding * safety),
  };
}

/* ------------------------------------------------------------------- scenario */
export function computeModel(overrides = {}) {
  const src = readFileSync(join(ROOT, 'lim.config.js'), 'utf8');
  const window = {};
  new Function('window', 'location', src)(window, { search: '', hash: '' });
  const cfg = window.LIM_CONFIG;
  const B = { ...cfg.budget, ...overrides };
  const T = B.eventHours;
  const safety = B.safetyFactor;

  const mqtt = internalModel({ T, safety, pcs: B.pcs });
  const ntfy60 = ntfyModel({ T, mode: 'A', hbGapS: 60, safety, pcs: B.pcs });
  const ntfy300 = ntfyModel({ T, mode: 'A', hbGapS: 300, safety, pcs: B.pcs });
  const ntfyB = ntfyModel({ T, mode: 'B', hbGapS: 300, safety, pcs: B.pcs });

  const visitors = B.pcs * B.visitorsPerPcPerHour * T;
  const Dbase = visitors * B.loopsPerVisitorBase;
  const Dstress = visitors * B.loopsPerVisitorStress;

  return {
    T, safety, pcs: B.pcs,
    budget: B,
    scenarios: {
      /* tutti i trasporti sani: l'hub usa il primo sano (MQTT); ntfy resta
         riserva → la sua quota non la consuma quasi nessuno */
      healthy: { ...mqtt, via: 'MQTT (ntfy solo riserva)', ntfyNote: 'f≈0: heartbeat su MQTT' },
      /* MQTT bloccato dal firewall: tutto su ntfy, mode A (ACK saltato) */
      ntfyOnly: {
        ...ntfy60, via: 'ntfy publish-only',
        note60: `con heartbeat ${ntfy60.hbGapS}s`, note300: `con heartbeat adattivo 300s → ${ntfy300.planned} loop pianificati`,
        recommended: ntfy300, modeB: ntfyB,
      },
      mqttOnly: { ...mqtt, via: 'MQTT diretto' },
    },
    demand: {
      visitors, Dbase, Dstress,
      marginHealthyBase: +(mqtt.planned / Dbase).toFixed(2),
      marginHealthyStress: +(mqtt.planned / Dstress).toFixed(2),
      marginNtfyBase: +(ntfy60.planned / Dbase).toFixed(2),
      marginNtfyStress: +(ntfy60.planned / Dstress).toFixed(2),
      marginNtfy300Base: +(ntfy300.planned / Dbase).toFixed(2),
      marginNtfy300Stress: +(ntfy300.planned / Dstress).toFixed(2),
    },
  };
}

/* ------------------------------------------------------------------- output -- */
function mdTable(model) {
  const s = model.scenarios;
  const bug = (x) => (x.designBug ? ' ⚠ DESIGN BUG (risultato ≤0 o SSE sforati)' : '');
  return [
    `| Scenario | Via | L_max (loop) | Collo di bottiglia | Pianificati (×${model.safety}) |`,
    `|---|---|---|---|---|`,
    `| Tutti i trasporti sani | ${s.healthy.via} | **${s.healthy.lMax}** | ${s.healthy.bottleneck} | ${s.healthy.planned} |`,
    `| Solo ntfy (MQTT bloccato), hb 60 s | ntfy publish-only | **${s.ntfyOnly.lMax}**${bug(s.ntfyOnly)} | ${s.ntfyOnly.bottleneck} | ${s.ntfyOnly.planned} |`,
    `| Solo ntfy, hb adattivo 300 s | ntfy publish-only | **${s.ntfyOnly.recommended.lMax}**${bug(s.ntfyOnly.recommended)} | ${s.ntfyOnly.recommended.bottleneck} | ${s.ntfyOnly.recommended.planned} |`,
    `| Solo MQTT | ${s.mqttOnly.via} | **${s.mqttOnly.lMax}** | ${s.mqttOnly.bottleneck} | ${s.mqttOnly.planned} |`,
    '',
    `Domanda (T=${model.T} h, ${model.pcs} PC, ${model.budget.visitorsPerPcPerHour} visitatori/PC/h): ` +
    `${model.demand.visitors} visitatori → D_base=${model.demand.Dbase} loop, D_stress=${model.demand.Dstress} loop.`,
    '',
    `| Scenario | Margine base (L_max pian. / D_base) | Margine stress |`,
    `|---|---|---|`,
    `| MQTT (sani) | ${model.demand.marginHealthyBase}× | ${model.demand.marginHealthyStress}× |`,
    `| Solo ntfy hb 60 s | ${model.demand.marginNtfyBase}× | ${model.demand.marginNtfyStress}× |`,
    `| Solo ntfy hb 300 s | ${model.demand.marginNtfy300Base}× | ${model.demand.marginNtfy300Stress}× |`,
  ].join('\n');
}

function detail(model) {
  const s = model.scenarios;
  return [
    `## Dettaglio risorse (T = ${model.T} h, safety ${model.safety})`,
    '',
    '### ntfy.sh (per IP condiviso della scuola)',
    `- Quota: ${LIMITS.ntfy.msgDaily} msg/giorno · burst ${LIMITS.ntfy.reqBurst} req (finestra ${LIMITS.ntfy.reqWindowS} s → ${LIMITS.ntfy.reqBurst / LIMITS.ntfy.reqWindowS * 60}/min sostenuti) · ${LIMITS.ntfy.sseLimit} SSE · ${Math.round(LIMITS.ntfy.bytesDaily / 1024 / 1024)} MB/24h · msg max ${LIMITS.ntfy.msgMaxB} B`,
    `- Costo/loop mode A (ACK saltato): msg 1 · req 1 · SSE 0/pagina hub · ~${costPerLoop('A').bytes} B`,
    `- Costo/loop mode B (hub ascolta ack): msg 2 · req 2 · SSE 1/pagina hub`,
    `- f (heartbeat LIM su ntfy, solo con MQTT giù): ${s.ntfyOnly.fMsg} msg con hb 60 s per T=${model.T} h → L_max giornaliero ${s.ntfyOnly.daily}${s.ntfyOnly.daily < 0 ? ' (NEGATIVO: design bug — a 1 hb/min la quota dura ~3,5 h)' : ''}`,
    `- Con hb adattivo 300 s: f = ${s.ntfyOnly.recommended.fMsg} msg → L_max ${s.ntfyOnly.recommended.lMax} (${s.ntfyOnly.recommended.bottleneck})`,
    `- Burst istantaneo: L_burst = ${s.ntfyOnly.burst} loop (mode A) / ${Math.floor(LIMITS.ntfy.reqBurst / costPerLoop('B').req)} (mode B)`,
    `- SSE mode B con ${model.pcs} hub: ${s.ntfyOnly.modeB.sse.needed}/${s.ntfyOnly.modeB.sse.limit} → ${s.ntfyOnly.modeB.sse.ok ? 'ok' : 'SFORA: il mode B regge solo con ≤ ' + (LIMITS.ntfy.sseLimit - 2) + ' PC hub'}`,
    '',
    '### Broker MQTT pubblici',
    `- ${LIMITS.mqtt.note}`,
    `- Costo/loop: 2 publish QoS0 sulla connessione già aperta (in+ack) + keepalive 25 s e heartbeat 10 s AMMORTIZATI: quota sconteggiata → il limite vincolante è interno.`,
    '',
    '### Limiti interni (receiver = autorità)',
    `- globalPerMin ${LIMITS.internal.globalPerMin}/min → ${s.healthy.globalLoops} loop in T=${model.T} h; perClientMs ${LIMITS.internal.perClientMs} → ${s.healthy.perPcLoops} loop con ${model.pcs} PC.`,
    `- Collo di bottiglia: ${s.healthy.bottleneck}. seenMax/storeMax sono tetti di MEMORIA, non quote.`,
    '',
    '### GitHub Pages (solo controllo)',
    `- ${LIMITS.pages.note}`,
    '',
    '### Fonti',
    `- ntfy: ${LIMITS.ntfy.source}`,
    '- MQTT: documentazione ufficiale (nessuna quota anonymous pubblicata) + misure 2026-12-02 in lim.config.js.',
    '- Interni: lim.config.js.',
  ].join('\n');
}

const args = process.argv.slice(2);
const getArg = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const model = computeModel({ eventHours: Number(getArg('T', 4)) });

if (args.includes('--json')) {
  console.log(JSON.stringify(model, null, 2));
} else {
  console.log('\n════ LOOP BUDGET — limiti in loop (1 loop = ciclo completo PC→LIM) ════\n');
  console.log(mdTable(model));
  console.log('');
  console.log(detail(model));
  console.log('');
}

if (args.includes('--write')) {
  const out = join(ROOT, 'REPORT_LOOP_BUDGET_tables.md');
  writeFileSync(out, mdTable(model) + '\n\n' + detail(model) + '\n', 'utf8');
  console.log('Tabelle scritte in REPORT_LOOP_BUDGET_tables.md (le narrative restano nel REPORT generato).');
}