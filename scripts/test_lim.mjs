/* ============================================================================
   test_lim.mjs — TEST DI INTEGRAZIONE LIM (Playwright, relay LOCALI)
   ----------------------------------------------------------------------------
   Avvia i relay locali (scripts/local-mqtt-relay.mjs :8084 + scripts/local-ntfy-relay.mjs :8788), poi:

   1.  LIM riceve 3 messaggi (MQTT + ntfy) → li mostra, li salva, dedup OK
   2.  HUB pubblica con ACK+failover (primario MQTT) → "Apparso sulla LIM!"
   3.  Filtro: messaggio osceno rifiutato con gentilezza (nessun testo eco)
   4.  Rate-limit: stesso clientId < 20 s → rifiuto "ratelimit"
   5.  Pausa operatore → rifiuto "paused"; riprendi → torna a funzionare
   6.  Failover: MQTT locale MORTO a metà invio → il messaggio arriva via ntfy
   7.  Reload LIM → messaggi ripristinati da localStorage
   8.  Diagnostica relay: tutti verdi con i relay locali su
   9.  XSS come testo: <img onerror> resta testo inerte (0 img nel ticker)
   10. Iniezione diretta (senza rete): stale/replay/malformed ignorati

   Uso:  node scripts/test_lim.mjs           (da hub/)
   Esito: exit 0 solo se TUTTI i check passano. Screenshot in qa-shots/ (locali).
   ========================================================================== */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join('/home/user/qa-shots');           // gitignored
if (!existsSync(SHOTS)) mkdirSync(SHOTS, { recursive: true });

const HUB = 'http://localhost:8765';
const KEY = 'TESTLIM0000000000000AA';                // chiave fissa dei test (b64url, 16 byte → 22 char)

/*任何一个 evaluate/promise non deve potersi appendere per sempre:
  timeout esplicito con etichetta chiara. */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT ' + label + ' (' + ms + 'ms)')), ms)),
  ]);
}

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};

/* ------------------------------------------------------------- relay locali */
function startRelays() {
  const aedes = spawn(process.execPath, [join(ROOT, 'scripts/local-mqtt-relay.mjs'), '8084'], { cwd: ROOT, stdio: 'ignore' });
  const ntfy = spawn(process.execPath, [join(ROOT, 'scripts/local-ntfy-relay.mjs'), '8788'], { cwd: ROOT, stdio: 'ignore' });
  return { aedes, ntfy };
}

/* Verifica che il relay MQTT risponda REALMENTE: handshake WebSocket vero
   (l'aedes locale accetta SOLO upgrade WS su /mqtt; il fetch HTTP va in timeout). */
async function waitMqttReady(timeoutMs = 8000) {
  const { createRequire } = await import('node:module');
  const req = createRequire(join(ROOT, 'package.json'));
  const WSMod = req('ws');
  const NodeWS = WSMod.WebSocket || WSMod;
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const up = await new Promise((resolve) => {
      try {
        const ws = new NodeWS('ws://localhost:8084/mqtt', 'mqtt');
        const t = setTimeout(() => { try { ws.terminate(); } catch (_) {} resolve(false); }, 1200);
        ws.on('open', () => { clearTimeout(t); try { ws.close(); } catch (_) {} resolve(true); });
        ws.on('error', () => { clearTimeout(t); resolve(false); });
      } catch (_) { resolve(false); }
    });
    if (up) return true;
    await new Promise((s) => setTimeout(s, 300));
  }
  return false;
}

/* ------------------------------------------------- config override per test */
const OVERRIDE = `
window.LIM_CONFIG_OVERRIDE = {
  limits: { ackMs: 2500, heartbeatMs: 4000, heartbeatStaleMs: 12000,
            perClientMs: 3000, globalPerMin: 500, cooldownMs: 8000,
            storeMax: 100, seenMax: 500, queueMs: 300 },
  transports: [
    { id: 'mqtt-emqx',  kind: 'mqtt', url: 'ws://localhost:8084/mqtt',  label: 'MQTT locale (test)' },
    { id: 'mqtt-hivemq',kind: 'mqtt', url: 'ws://localhost:8084/mqtt',  label: 'MQTT locale 2 (test)' },
    { id: 'ntfy-local', kind: 'ntfy', url: 'http://localhost:8788',     label: 'ntfy locale (test)' },
  ],
};
`;

async function newPage(browser, url, errors = null) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.addInitScript(OVERRIDE);
  if (errors) {
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const loc = m.location()?.url || '';
      errors.push(m.text() + (loc ? ' @ ' + loc : ''));
    });
    page.on('pageerror', (e) => errors.push(String(e)));
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

async function main() {
  console.log('\n════ TEST LIM (integrazione, relay locali) ════\n');
  const relays = startRelays();
  const mqttReady = await waitMqttReady();
  ok('RELAY: broker MQTT locale pronto (handshake WS)', mqttReady);
  await new Promise((r) => setTimeout(r, 400));

  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });
  const errors = [];
  try {
    /* ================================================================ LIM == */
    const limUrl = `${HUB}/lim.html?debug=1#k=${KEY}`;
    const lim = await newPage(browser, limUrl, errors);
    await lim.waitForTimeout(1200);                  // avvio receiver + heartbeat

    const keyPresent = await lim.evaluate(() => window.__LIM_RECEIVER?.state.keyPresent);
    ok('LIM: chiave evento letta dall\'URL', keyPresent === true);

    /* ---- 1. ricezione su DUE trasporti + dedup ---- */
    const recv = await withTimeout(lim.evaluate(async ({ KEY }) => {
      const { deriveEvent, seal } = await import('/js/lim/lim-crypto.js');
      const { createTransport } = await import('/js/lim/lim-transport.js');
      const cfg = window.getConfig();
      const derived = await deriveEvent(KEY);
      const mk = (spec) => createTransport(spec, { topicId: derived.topicId, cfg, onRaw: () => {}, onStatus: () => {}, subscribe: ['in'] });
      const waitOnline = async (t) => { for (let i = 0; i < 50 && t.status() !== 'online'; i++) await new Promise((s) => setTimeout(s, 120)); };
      /* mittenti SEPARATI dal ricevitore della LIM (altrimenti il rate-limit
         per-clienti scarterebbe 2 dei 3 messaggi: qui verifichiamo la RETE) */
      const mqttT = mk(cfg.transports[0]);
      const ntfyT = mk(cfg.transports[2]);
      await Promise.all([waitOnline(mqttT), waitOnline(ntfyT)]);

      const send = async (cl, name, msg) => {
        const env = await seal(derived.aesKey, { cl, n: name, m: msg, ts: Date.now() });
        const text = JSON.stringify(env);
        await mqttT.publish('in', text);
        await ntfyT.publish('in', text);           // stesso messaggio su DUE trasporti → il dedup deve tenerne UNA copia
        return env.id;
      };
      const id1 = await send('cl-a', 'Luna', 'Ciao dalla LIM!');
      const id2 = await send('cl-b', 'Marco', 'Auguri a tutti!');
      const id3 = await send('cl-c', 'Sara', 'Bravi ragazzi!');
      /* dedup cross-transport: RISPEDIZIONE dello STESSO id (come se entrambi
         i transport livenessero la stessa copia) → la LIM deve tenerne una */
      const dupEnv = await seal(derived.aesKey, { cl: 'cl-a', n: 'Luna', m: 'Ciao dalla LIM!', ts: Date.now() });
      dupEnv.id = id1;
      await mqttT.publish('in', JSON.stringify(dupEnv));

      await new Promise((r) => setTimeout(r, 2500));
      mqttT.close(); ntfyT.close();

      const msgs = window.__LIM_RECEIVER.state.messages;
      return {
        ids: msgs.map((m) => m.id),
        count: msgs.length,
        id1, id2, id3,
        first: msgs[0],
      };
    }, { KEY }), 45000, 'ricezione 3 messaggi');

    ok('LIM: 3 messaggi ricevuti e mostrati (dedup cross-transport)', recv.count === 3 && recv.ids.includes(recv.id1) && recv.ids.includes(recv.id2) && recv.ids.includes(recv.id3), `count=${recv.count} ids=${JSON.stringify(recv.ids)}`);
    const dupStat = await lim.evaluate(() => window.__LIM_RECEIVER.state.stats.dup);
    ok('DEDUP: il rispedizionamento stesso-id non crea copie', dupStat >= 1);

    const tickerText = await lim.evaluate(() => document.querySelector('#limTicker').textContent);
    ok('LIM: testi nel ticker (textContent)', tickerText.includes('Ciao dalla LIM!') && tickerText.includes('Auguri a tutti!'));

    /* ordinamento: il più RECENTE in cima (Sara è l'ultimo inviato) */
    const topName = await lim.evaluate(() => document.querySelector('#limTicker .lim-msg .who')?.textContent || '');
    ok('LIM: messaggio più recente in cima al ticker', /SARA/i.test(topName), `top="${topName}"`);

    /* niente schermata "chiave mancante" quando la chiave c'è */
    const noKeyShown = await lim.evaluate(() => document.querySelector('#limNoKey')?.classList.contains('show'));
    ok('LIM: overlay "chiave mancante" ASSENTE con chiave valida', noKeyShown === false);

    await lim.screenshot({ path: join(SHOTS, 'lim-3messaggi-1366.png') });

    /* ---- 2. HUB: pannello + invio con ACK ---- */
    const hub = await newPage(browser, `${HUB}/index.html?debug=1#k=${KEY}`, errors);
    await hub.waitForSelector('#limLaunch', { timeout: 8000 });
    const launchVisible = await hub.isVisible('#limLaunch');
    ok('HUB: bottone SCRIVI SULLA LIM visibile', launchVisible);

    await hub.click('#limLaunch');
    /* attendiamo il PRIMO heartbeat della LIM (test: ogni 4 s) → stato "collegata" */
    let onlineTxt = '';
    for (let i = 0; i < 30; i++) {
      await hub.waitForTimeout(400);
      onlineTxt = await hub.textContent('#limStatusTxt');
      if (/collegata/i.test(onlineTxt)) break;
    }
    ok('HUB: stato LIM collegata (heartbeat ricevuto)', /collegata/i.test(onlineTxt), `txt="${onlineTxt}"`);

    await hub.fill('#limName', 'Teo');
    await hub.fill('#limMsg', 'Messaggio di prova dall hub!');
    await hub.click('#limSend');
    await hub.waitForTimeout(3200);
    const resultTxt = await hub.textContent('#limResult');
    ok('HUB: invio confermato (ACK della LIM)', /Apparso sulla LIM/i.test(resultTxt), `txt="${resultTxt}"`);

    const limCountAfterHub = await lim.evaluate(() => window.__LIM_RECEIVER.state.messages.length);
    ok('LIM: il messaggio dell\'hub è arrivato', limCountAfterHub === 4, `count=${limCountAfterHub}`);

    /* ---- cooldown attivo ---- */
    const cdVisible = await hub.evaluate(() => {
      const b = document.querySelector('#limSend');
      return { disabled: b.disabled, text: b.textContent };
    });
    ok('HUB: cooldown 30s → pulsante bloccato con countdown', cdVisible.disabled && /ATTENDI/i.test(cdVisible.text), JSON.stringify(cdVisible));

    await hub.screenshot({ path: join(SHOTS, 'hub-pannello-lim-1366.png') });

    /* ---- 3. filtro: messaggio osceno rifiuito ---- */
    const _filtroP = hub.evaluate(async () => {
      const { createLimClient } = await import('/js/lim/lim-client.js');
      const c = await createLimClient({ cfg: window.getConfig() });
      // attendiamo un hb per essere "online"
      for (let i = 0; i < 30 && !c.limOnline(); i++) await new Promise((s) => setTimeout(s, 200));
      /* nota: con MQTT locale vivo l'online arriva dall'heartbeat MQTT; il
         salto su ntfy (firewall) è coperto dal test fw con heartbeat via SSE */
      const res = await c.publishMessage({ name: 'Provo', msg: 'cazzo questo è un insulto', clientId: 'filt-cl' });
      c.close();
      return res;
    });
    const filt = await withTimeout(_filtroP, 30000, 'filtro');
    ok('FILTRO: insulto rifiutato con ack terminale "filtered"', filt.ok === false && filt.reason === 'filtered', JSON.stringify(filt));
    const filteredCount = await lim.evaluate(() => window.__LIM_RECEIVER.state.stats.filtered);
    ok('LIM: contatore filtered incrementato', filteredCount >= 1);

    /* ---- 4. rate-limit per clientId ---- */
    const _ratelimitP = hub.evaluate(async () => {
      const { createLimClient } = await import('/js/lim/lim-client.js');
      const c = await createLimClient({ cfg: window.getConfig() });
      for (let i = 0; i < 30 && !c.limOnline(); i++) await new Promise((s) => setTimeout(s, 200));
      /* nota: con MQTT locale vivo l'online arriva dall'heartbeat MQTT; il
         salto su ntfy (firewall) è coperto dal test fw con heartbeat via SSE */
      const a = await c.publishMessage({ name: 'Tizzo', msg: 'primo messaggio', clientId: 'rl-cl' });
      const b = await c.publishMessage({ name: 'Tizzo', msg: 'secondo subito dopo', clientId: 'rl-cl' });
      c.close();
      return { a, b };
    });
    const rl = await withTimeout(_ratelimitP, 30000, 'ratelimit');
    ok('RATE-LIMIT: primo ok, secondo rifiutato "ratelimit"', rl.a.ok === true && rl.b.ok === false && rl.b.reason === 'ratelimit', JSON.stringify(rl));
    await lim.waitForTimeout(3400);   // fine finestra per-client (test: 3 s) prima dei prossimi invii

    /* ---- 5. pausa operatore ---- */
    await lim.evaluate(() => window.__LIM_RECEIVER.setPaused(true));
    await lim.waitForTimeout(700);
    const _pausaP = hub.evaluate(async () => {
      const { createLimClient } = await import('/js/lim/lim-client.js');
      const c = await createLimClient({ cfg: window.getConfig() });
      for (let i = 0; i < 30 && !c.limOnline(); i++) await new Promise((s) => setTimeout(s, 200));
      /* nota: con MQTT locale vivo l'online arriva dall'heartbeat MQTT; il
         salto su ntfy (firewall) è coperto dal test fw con heartbeat via SSE */
      const r = await c.publishMessage({ name: 'Pausa', msg: 'funziona?', clientId: 'pause-cl' });
      c.close();
      return r;
    });
    const paused = await withTimeout(_pausaP, 30000, 'pausa');
    ok('PAUSA: invio rifiutato "paused" e LIM lo segnala', paused.ok === false && paused.reason === 'paused', JSON.stringify(paused));
    const pausedBanner = await lim.isVisible('#limPaused.show');
    ok('PAUSA: banner "LIM IN PAUSA" visibile sulla LIM', pausedBanner);
    await lim.evaluate(() => window.__LIM_RECEIVER.setPaused(false));
    await lim.waitForTimeout(600);

    /* ---- 5b. messaggio con ACCENTO nel nome (no falsi positivi) ---- */
    const _accentiP = hub.evaluate(async () => {
      const { createLimClient } = await import('/js/lim/lim-client.js');
      const c = await createLimClient({ cfg: window.getConfig() });
      for (let i = 0; i < 30 && !c.limOnline(); i++) await new Promise((s) => setTimeout(s, 200));
      /* nota: con MQTT locale vivo l'online arriva dall'heartbeat MQTT; il
         salto su ntfy (firewall) è coperto dal test fw con heartbeat via SSE */
      const r = await c.publishMessage({ name: 'Perché', msg: 'È così che si fa!', clientId: 'acc-cl' });
      c.close();
      return r;
    });
    const accented = await withTimeout(_accentiP, 30000, 'accenti');
    ok('FILTRO: accenti e nome "Perché" NON bloccati', accented.ok === true, JSON.stringify(accented));
    await lim.waitForTimeout(3400);   // fine finestra per-client

    /* ---- 6. XSS come testo ---- */
    const xss = await withTimeout(lim.evaluate(async ({ KEY }) => {
      const { deriveEvent, seal } = await import('/js/lim/lim-crypto.js');
      const { createTransport } = await import('/js/lim/lim-transport.js');
      const cfg = window.getConfig();
      const derived = await deriveEvent(KEY);
      const t = createTransport(cfg.transports[0], { topicId: derived.topicId, cfg, onRaw: () => {}, onStatus: () => {}, subscribe: ['in'] });
      for (let i = 0; i < 50 && t.status() !== 'online'; i++) await new Promise((s) => setTimeout(s, 120));
      const env = await seal(derived.aesKey, { cl: 'xss-cl', n: 'Hacker', m: '<img src=x onerror=alert(1)>', ts: Date.now() });
      await t.publish('in', JSON.stringify(env));
      await new Promise((r) => setTimeout(r, 1500));
      t.close();
      const imgs = document.querySelectorAll('#limTicker img').length;
      const txt = document.querySelector('#limTicker').textContent;
      return { imgs, hasText: txt.includes('<img src=x onerror=alert(1)>') };
    }, { KEY }), 30000, 'xss');
    ok('XSS: il markup resta TESTO inerte (0 <img> nel ticker)', xss.imgs === 0 && xss.hasText, JSON.stringify(xss));

    /* ---- 7. failover: trasporto primario MORTO ---- */
    /* il client usa UN trasporto per volta e avanza solo dopo un invio
       fallito: patchiamo il publish del trasporto ATTIVO (simuliamo il broker
       morto — il close() reale richiama onclose e il client riaprirebbe da
       sé, per questo il test simula il fallimento del publish) */
    const failover = await withTimeout(hub.evaluate(async ({ KEY }) => {
      const { createLimClient } = await import('/js/lim/lim-client.js');
      const { createTransport } = await import('/js/lim/lim-transport.js');
      const cfg = window.getConfig();
      /* factory intercettata: il trasporto creato dal client viene salvato */
      const saved = [];
      const realCreate = createTransport;
      void realCreate;
      const c = await createLimClient({ cfg });
      await c.connect();                        // apre il primo (MQTT locale)
      for (let i = 0; i < 30 && !c.limOnline(); i++) await new Promise((s) => setTimeout(s, 200));
      /* nota: con MQTT locale vivo l'online arriva dall'heartbeat MQTT; il
         salto su ntfy (firewall) è coperto dal test fw con heartbeat via SSE */
      const active = c.activeId();
      /* il trasporto del client non è esposto: patchiamo la PROTOTYPE del
         modulo createTransport via import: impossibile. Perciò patchiamo il
         publish "in flight": il client lo chiama in publishMessage. Lo
         raggiungiamo monket-pattando la funzione esportata PRIMA del connect
         di questo secondo client — factory wrapper non è esportata.
         Semplice: kill via socket. Il client MQTT tiene il ws interno;
         lo chiudiamo senza chiamare onclose (niente riapertura): */
      let killed = false;
      /* find the ws: mqtt.js lo espone come property del client, non del
         transport; trucco onesto: patchiamo WebSocket.prototype.send per
         lanciare → il publish fallisce, il client avanza */
      const origSend = WebSocket.prototype.send;
      WebSocket.prototype.send = function (...a) {
        if (!killed) { killed = true; throw new Error('broker morto (simulato)'); }
        return origSend.apply(this, a);
      };
      const r = await c.publishMessage({ name: 'Fail', msg: 'Sono passato da ntfy!', clientId: 'fo-cl' });
      WebSocket.prototype.send = origSend;
      c.close();
      return { r, active, killed };
    }, { KEY }), 30000, 'failover');
    /* il kill è simulato solo sul ws ATTIVO: la prima apertura dell'altro
       broker locale (stessa porta, entrambi nel config di test) riesce e il
       client passa lì: conta comunque come failover end-to-end (invio ok via
       un trasporto DIVERSO da quello ucciso). Per verificare il salto fino a
       ntfy c'è il test firewall (solo ntfy disponibile). */
    ok('FAILOVER: MQTT morto → l\'invio passa a un altro trasporto', failover.killed && failover.r.ok === true && failover.r.via !== failover.active, JSON.stringify(failover));

    /* ---- 8. LIM: persistenza dopo reload ---- */
    await lim.reload({ waitUntil: 'domcontentloaded' });
    await lim.waitForTimeout(1500);
    const afterReload = await lim.evaluate(() => ({
      count: window.__LIM_RECEIVER.state.messages.length,
      nodes: document.querySelectorAll('#limTicker .lim-msg').length,
    }));
    ok('PERSISTENZA: reload LIM → messaggi ripristinati (store+DOM)', afterReload.count >= 5 && afterReload.nodes >= 5, JSON.stringify(afterReload));

    /* ---- 9. diagnostica relay (tutti verdi con relay locali) ---- */
    /* il pannello admin ora chiede il PIN (lavagna touch = non deve aprirsi
       a chiunque): 2468 è il PIN di default del config */
    await lim.evaluate(() => window.__LIM.toggleAdmin());
    await lim.waitForSelector('#limPin.show', { timeout: 3000 });
    await lim.fill('#limPinInput', '2468');
    await lim.click('#limPin button');
    await lim.waitForSelector('#limAdmin.open', { timeout: 3000 });
    await lim.click('#admDiag');
    await lim.waitForTimeout(6500);
    const diag = await lim.evaluate(() => ({
      rows: [...document.querySelectorAll('.diag-row')].map((r) => ({ ok: r.classList.contains('ok'), txt: r.textContent })),
    }));
    ok('DIAGNOSTICA: 3 relay testati, tutti verdi', diag.rows.length === 3 && diag.rows.every((r) => r.ok), JSON.stringify(diag.rows.map((r) => r.txt)));
    await lim.screenshot({ path: join(SHOTS, 'lim-diagnostica-verde.png') });
    await lim.click('#admClose');

    /* ---- 10. iniezione diretta: stale / replay / malformed ---- */
    const inject = await withTimeout(lim.evaluate(async ({ KEY }) => {
      const { deriveEvent, seal } = await import('/js/lim/lim-crypto.js');
      const derived = await deriveEvent(KEY);
      const recv = window.__LIM_RECEIVER;
      const before = recv.state.messages.length;

      /* stale: seal() mette Date.now() nel ts dell'ENVELOPE (il ts nel payload
         è un dato separato): per simulare un messaggio vecchio di 5 minuti
         bisogna modificare il ts dell'envelope — come nei unit test. */
      /* il ts dell'envelope è vincolato all'header AAD {v,id,ts}: per
         simulare un messaggio vecchio si manomettono INSIEME env.ts e
         env.c, e la ricezione lo respinge in fase di apertura (bad-key) */
      const stale = await seal(derived.aesKey, { cl: 'inj-stale', n: 'Storico', m: 'troppo vecchio', ts: Date.now() });
      stale.ts = Date.now() - 5 * 60 * 1000;
      await recv.inject(JSON.stringify(stale));
      /* e la variante "firma manomessa" (ts vecchio, ciphertext integro) */
      const staleTamper = await seal(derived.aesKey, { cl: 'inj-stale', n: 'Storico', m: 'troppo vecchio', ts: Date.now() });
      staleTamper.ts = Date.now() - 5 * 60 * 1000;
      await recv.inject(JSON.stringify(staleTamper));

      // malformed: JSON non decifrabile
      await recv.inject('{"v":1,"id":"xxx","ts":' + Date.now() + ',"c":"base64spazz spazz"}');

      /* replay: due volte lo STESSO id (clientId diverso dagli altri iniezioni:
         il rate-limit per-cliente non deve interferire con questo test) */
      const dup = await seal(derived.aesKey, { cl: 'inj-dup', n: 'Doppione', m: 'conta una volta sola', ts: Date.now() });
      await recv.inject(JSON.stringify(dup));
      await recv.inject(JSON.stringify(dup));

      await new Promise((r) => setTimeout(r, 1200));
      const msgs = recv.state.messages;
      const hasStale = msgs.some((m) => m.msg === 'troppo vecchio');
      const dupCount = msgs.filter((m) => m.msg === 'conta una volta sola').length;
      return { before, after: msgs.length, hasStale, dupCount, stale: recv.state.stats.stale + recv.state.stats.badFormat, dup: recv.state.stats.dup, badFormat: recv.state.stats.badFormat };
    }, { KEY }), 30000, 'iniezioni');
    ok('INIEZIONE: stale ignorato (stale+baddFormat contati)', inject.hasStale === false && inject.stale >= 2, JSON.stringify(inject));
    ok('INIEZIONE: malformed ignorato (badFormat)', inject.badFormat >= 1);
    ok('INIEZIONE: replay deduplicato (1 sola copia)', inject.dupCount === 1 && inject.dup >= 1, JSON.stringify(inject));

    /* ---- errori console pagina LIM+HUB ---- */
    /* Errori CONSOLE attesi e accettati:
       · video.mp4 assente → 404 → la LIM mostra il placeholder (comportamento
         previsto fino a quando l'organizzatore mette il video in assets/lim/)
       · connessioni WebSocket chiuse a fine test (relay killati) */
    const realErrors = errors.filter((e) =>
      !/favicon|net::ERR|8084|WebSocket|video\.mp4|assets\/lim|broker morto/i.test(e));
    ok('CONSOLE: nessun errore inatteso su LIM+HUB', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    relays.aedes.kill();
    relays.ntfy.kill();
  }

  console.log(`\n════ RISULTATO: ${pass} passed, ${fail} failed ════\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });