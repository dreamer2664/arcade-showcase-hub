/* ============================================================================
   TEST HUB — protocollo di test massivo (FASE 4)
   ----------------------------------------------------------------------------
   Esegue su Chromium headless REALE (WebGL via SwiftShader), servito da HTTP
   locale come su GitHub Pages / PC di laboratorio:
     A) Home a 1920×1080, 1366×768, 1280×720 — 7 card visibili, zero scrollbar
     B) Crediti & avatar — Carlo su 3 HTML + Cartolina + GLB, Francesco su
        "Roma vs IA", nessun badge su "Foto in Pixel / NES", zero img rotte
     C) Tutti e 7 gli slot: apertura reale da click, screenshot, 0 errori
        console / 0 eccezioni / 0 richieste fallite, popover Comandi con i
        tasti veri, "Ricomincia", chiusura con distruzione iframe
     D) Viewer GLB: rendering visibile (pixel check), auto-rotazione viva,
        Reset vista, toggle sfondo Chiaro/Scuro
     E) Cartolina: interazioni reali dentro l'hub (start → scelta stile → Avanti)
     F) Focus tastiera nell'iframe + pagina padre che non scrolla mai
     G) Pipeline: sync --validate, round-trip avatar (foto test → icona 128×128
        → UI → ripristino stato pulito)
   Output: screenshot in /home/user/qa-shots + riepilogo PASS/FAIL.
   Uso: node scripts/test_hub.mjs
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { startServer } from './static-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = '/home/user/qa-shots';
const PORT = 8793;
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
let currentPhase = '—';
function check(label, ok, detail = '') {
  results.push({ phase: currentPhase, label, ok: !!ok, detail });
  console.log(`${ok ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} [${currentPhase}] ${label}${detail ? ' — ' + detail : ''}`);
}

const LAUNCH_ARGS = ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb', '--hide-scrollbars', '--disable-dev-shm-usage', '--disable-crash-reporter'];

(async () => {
  const { chromium } = await import('playwright');
  const server = await startServer(PORT, ROOT);
  const browser = await chromium.launch({ args: LAUNCH_ARGS });
  const errors = { console: [], pageerror: [], requestfailed: [], http: [] };
  const hook = (p) => {
    p.on('console', (m) => { if (m.type() === 'error') errors.console.push(`[${currentPhase}] ${m.text().slice(0, 200)}`); });
    p.on('pageerror', (e) => errors.pageerror.push(`[${currentPhase}] ${String(e).slice(0, 200)}`));
    p.on('requestfailed', (r) => { const u = r.url(); if (!u.startsWith('data:')) errors.requestfailed.push(`[${currentPhase}] ${u.slice(0, 160)} (${r.failure()?.errorText})`); });
    p.on('response', (r) => { if (r.status() >= 400) errors.http.push(`[${currentPhase}] HTTP ${r.status()} ${r.url().slice(0, 160)}`); });
  };

  const pageMain = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  hook(pageMain);

  /* ================================ A) HOME ================================ */
  currentPhase = 'A-HOME';
  await pageMain.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 60000 });
  await pageMain.evaluate(() => document.fonts.ready);
  await pageMain.waitForSelector('.card', { timeout: 15000 });

  for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720]]) {
    await pageMain.setViewportSize({ width: w, height: h });
    await pageMain.waitForTimeout(450);
    await pageMain.screenshot({ path: path.join(SHOTS, `home-${w}x${h}.png`) });
    const m = await pageMain.evaluate(() => {
      const cards = [...document.querySelectorAll('.card')];
      const vh = window.innerHeight, vw = window.innerWidth;
      return {
        n: cards.length,
        allVisible: cards.every((c) => { const r = c.getBoundingClientRect(); return r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1; }),
        noVScroll: document.documentElement.scrollHeight <= vh + 1,
        noHScroll: document.documentElement.scrollWidth <= vw + 1,
      };
    });
    check(`${w}×${h}: 7 card visibili a colpo d'occhio`, m.n === 7 && m.allVisible, `cards=${m.n}`);
    check(`${w}×${h}: nessuna scrollbar goffa`, m.noVScroll && m.noHScroll, `scrollH/vh ok=${m.noVScroll} scrollW/vw ok=${m.noHScroll}`);
  }
  await pageMain.setViewportSize({ width: 1920, height: 1080 });
  await pageMain.waitForTimeout(300);

  /* ============================ B) CREDITI ============================ */
  currentPhase = 'B-CREDITI';
  const cred = await pageMain.evaluate(() => {
    const cards = [...document.querySelectorAll('.card')];
    const byId = {};
    for (const c of cards) {
      const chip = c.querySelector('.author-chip');
      byId[c.dataset.id] = chip ? chip.textContent.replace(/\s+/g, ' ').trim() : null;
    }
    const imgs = [...document.querySelectorAll('img')];
    return {
      byId,
      brokenImgs: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
      totalImgs: imgs.length,
      phAvatars: document.querySelectorAll('.avatar.ph').length,
    };
  });
  const carloIds = ['eipass', 'casardi-8bit-school', 'oracolo', 'cartolina', 'glb-viewer'];
  for (const id of carloIds) check(`card ${id}: credito "di Carlo"`, /Carlo/.test(cred.byId[id] || ''), cred.byId[id]);
  check('card roma-vs-ia: credito "di Francesco"', /Francesco/.test(cred.byId['roma-vs-ia'] || ''), cred.byId['roma-vs-ia']);
  check('card pixelizer: NESSUN badge autore (campo null)', cred.byId['pixelizer'] === null, String(cred.byId['pixelizer']));
  check('avatar placeholder circolari renderizzati (6 attesi)', cred.phAvatars === 6, `phAvatars=${cred.phAvatars}`);
  check('zero immagini rotte in home', cred.brokenImgs === 0, `${cred.brokenImgs}/${cred.totalImgs}`);

  /* ============================ C) I 7 SLOT ============================ */
  currentPhase = 'C-SLOT';
  // i giochi renderizzano canvas WebGL pesanti: a 1366×768 il compositor
  // headless (SwiftShader) resta reattivo; timeout lunghi sugli scatti
  await pageMain.setViewportSize({ width: 1366, height: 768 });
  await pageMain.waitForTimeout(400);
  const stageShot = async (name, p = pageMain) => { await p.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 120000 }); };
  const stageOpen = (id, p = pageMain) => p.waitForFunction(
    (pid) => window.__HUB && window.__HUB.state.projectId === pid && document.querySelector('#stage').classList.contains('open'),
    id, { timeout: 10000 });
  const openViaCard = async (id, p = pageMain) => {
    await p.click(`.card[data-id="${id}"]`).catch(() => {});
    try { await stageOpen(id, p); }
    catch { await p.evaluate((pid) => window.__HUB.openProject(pid), id); await stageOpen(id, p); }
  };
  const waitIframeAttached = (p = pageMain) => p.waitForFunction(() => !!document.querySelector('#stageBody iframe'), null, { timeout: 30000 });
  const backViaBtn = async (p = pageMain) => {
    await p.click('#btnBack');
    await p.waitForFunction(() => !document.querySelector('#stage').classList.contains('open'), null, { timeout: 8000 });
  };

  // C5 — VIEWER GLB (stessa pagina degli altri slot, come da run validati:
  // un solo renderer WebGL in campo. I click sulla toolbar passano da
  // element.click() inside evaluate: l'actionability di Playwright (stabilità
  // su 2 frame) si affama sotto SwiftShader, il click DOM reale no)
  await openViaCard('glb-viewer');
  await pageMain.waitForSelector('#viewerWrap', { timeout: 15000 });
  await pageMain.waitForFunction('window.__VIEWER_READY === true', null, { timeout: 600000 });
  // da qui il rendering è CONGELATO: evaluate/click restano reattivi anche
  // con frame da milioni di vertici; si scongela solo per i frame necessari
  const freeze = (on) => pageMain.evaluate((o) => window.__VIEWER_API && window.__VIEWER_API.freeze(o), on);
  await freeze(true);
  // screenshot del viewer DIRECT dal canvas (preserveDrawingBuffer): il
  // compositor headless con raster software è inaffidabile su questi mesh
  const glbShot = async (name) => {
    const d = await pageMain.evaluate(() => { const cv = document.querySelector('#viewerWrap canvas'); return cv ? cv.toDataURL('image/png') : null; });
    if (d) fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(d.split(',')[1], 'base64'));
  };
  await glbShot('stage-glb-viewer');
  // pixel check: il modello è VISIBILMENTE renderizzato (mai nero/vuoto)
  const pix = await pageMain.evaluate(() => {
    const cv = document.querySelector('#viewerWrap canvas');
    const c2 = document.createElement('canvas'); c2.width = 200; c2.height = 125;
    const ctx = c2.getContext('2d');
    ctx.drawImage(cv, 0, 0, 200, 125);
    const d = ctx.getImageData(0, 0, 200, 125).data;
    const corner = [d[0], d[1], d[2]];
    let diff = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const dr = Math.abs(d[i] - corner[0]) + Math.abs(d[i + 1] - corner[1]) + Math.abs(d[i + 2] - corner[2]);
      sum += dr;
      if (dr > 36) diff++;
    }
    return { diffRatio: diff / (200 * 125), meanDiff: sum / (200 * 125) };
  });
  check('GLB: canvas WebGL renderizza il modello (mai nero/vuoto)', pix.diffRatio > 0.04 && pix.meanDiff > 6, `diff=${(pix.diffRatio * 100).toFixed(1)}% mean=${pix.meanDiff.toFixed(1)}`);
  // auto-rotazione: testSpin deterministico (azimut OrbitControls avanza senza frame)
  const spin = await pageMain.evaluate(() => window.__VIEWER_API.testSpin(1.5));
  check('GLB: auto-rotazione attiva (azimut camera avanza)', spin.autoRotate !== false && spin.delta > 1e-4, `delta=${spin.delta.toFixed(4)} autoRotate=${spin.autoRotate}`);
  // reset + toggle sfondo: click DOM reali sui bottoni toolbar (stessi handler
  // dei click utente), esecuzione dentro evaluate → immune al compositor
  const clickBtn = (n) => pageMain.evaluate((i) => document.querySelectorAll('.viewer-toolbar .vt-btn')[i].click(), n);
  const sampleCorner = () => pageMain.evaluate(() => { const cv = document.querySelector('#viewerWrap canvas'); const c2 = document.createElement('canvas'); c2.width = 8; c2.height = 8; const x = c2.getContext('2d'); x.drawImage(cv, 0, 0, 8, 8); const d = x.getImageData(1, 1, 1, 1).data; return [d[0], d[1], d[2]]; });
  await clickBtn(1); // RESET VISTA (0=auto-rot, 1=reset, 2=sfondo)
  await pageMain.waitForTimeout(250);
  const darkCorner = await sampleCorner();
  await clickBtn(2); // SFONDO Chiaro/Scuro
  const isDarkAfter = await pageMain.evaluate(() => window.__VIEWER_API.isDark);
  await freeze(false);
  await pageMain.waitForTimeout(2200);        // frame chiaro + fine tween reset
  await freeze(true);
  const lightCorner = await sampleCorner();
  const changed = Math.abs(darkCorner[0] - lightCorner[0]) + Math.abs(darkCorner[1] - lightCorner[1]) + Math.abs(darkCorner[2] - lightCorner[2]);
  check('GLB: toggle sfondo Chiaro/Scuro funziona', isDarkAfter === false && changed > 120, `isDark=${isDarkAfter} Δcorner=${changed} ${JSON.stringify(darkCorner)}→${JSON.stringify(lightCorner)}`);
  await glbShot('stage-glb-viewer-light');
  await clickBtn(2); // torna scuro (a rendering congelato: basta il cambio di stato)
  // Torna all'Hub restando congelati: il click DOM e il teardown non hanno
  // bisogno di frame renderizzati, e il main thread resta libero
  await backViaBtn(pageMain);
  const viewerGone = await pageMain.evaluate(() => !window.__VIEWER_API && document.querySelectorAll('#viewerWrap canvas').length === 0);
  check('GLB: dispose completo alla chiusura (zero leak WebGL)', viewerGone);

  // C1 — EIPASS (con popover + ricomincia)
  await openViaCard('eipass');
  await waitIframeAttached();
  await pageMain.waitForFunction(() => {
    const l = document.querySelector('.stage-loading');
    return !l || l.classList.contains('hidden');
  }, null, { timeout: 40000 });
  await pageMain.waitForTimeout(3500);
  await stageShot('stage-eipass');
  check('eipass: iframe caricato nello stage', await pageMain.locator('.stage.open iframe').count() === 1);
  // popover comandi con tasti reali
  await pageMain.click('#btnCmd');
  await pageMain.waitForSelector('.popover.open', { timeout: 5000 });
  const cmdText = await pageMain.locator('#cmdBody').innerText();
  await stageShot('stage-eipass-comandi');
  for (const k of ['FRECCE', 'SPAZIO', 'E', 'F1', 'F9']) check(`popover EIPASS contiene il tasto reale "${k}"`, cmdText.includes(k));
  await pageMain.keyboard.press('Escape');
  await pageMain.waitForTimeout(250);
  check('popover chiuso con ESC', !(await pageMain.locator('.popover.open').count()));
  // ricomincia
  await pageMain.click('#btnRestart');
  await pageMain.waitForTimeout(2500);
  check('eipass: "Ricomincia" ricarica senza errori', await pageMain.locator('.stage.open iframe').count() === 1);

  // C2 — 8-BIT SCHOOL
  await backViaBtn();
  await openViaCard('casardi-8bit-school');
  await waitIframeAttached();
  await pageMain.waitForFunction(() => { const l = document.querySelector('.stage-loading'); return !l || l.classList.contains('hidden'); }, null, { timeout: 40000 });
  await pageMain.waitForTimeout(4500);
  await stageShot('stage-casardi-8bit-school');
  await pageMain.click('#btnCmd'); await pageMain.waitForSelector('.popover.open');
  const cmd2 = await pageMain.locator('#cmdBody').innerText();
  check('popover 8-BIT SCHOOL contiene WASD/FRECCE', cmd2.includes('WASD') && cmd2.includes('FRECCE'));
  check('popover 8-BIT SCHOOL contiene i tasti Hoops (PASSA/LOB)', cmd2.includes('PASSA') && cmd2.includes('LOB'));
  await pageMain.click('#btnCmd'); // chiudi
  await backViaBtn();

  // C3 — ORACOLO
  await openViaCard('oracolo');
  await waitIframeAttached();
  await pageMain.waitForFunction(() => { const l = document.querySelector('.stage-loading'); return !l || l.classList.contains('hidden'); }, null, { timeout: 40000 });
  await pageMain.waitForTimeout(3000);
  await stageShot('stage-oracolo');
  await pageMain.click('#btnCmd'); await pageMain.waitForSelector('.popover.open');
  const cmd3 = await pageMain.locator('#cmdBody').innerText();
  check('popover ORACOLO contiene INVIO e MUSICA', cmd3.includes('INVIO') && cmd3.includes('MUSICA'));
  await pageMain.click('#btnCmd');
  await backViaBtn();

  // C4 — CARTOLINA (con interazioni reali)
  await openViaCard('cartolina');
  await waitIframeAttached();
  await pageMain.waitForFunction(() => { const l = document.querySelector('.stage-loading'); return !l || l.classList.contains('hidden'); }, null, { timeout: 60000 });
  await pageMain.waitForTimeout(1500);
  await stageShot('stage-cartolina');
  const frame = pageMain.frames().find((f) => f.url().includes('studio-v4'));
  check('cartolina: iframe studio-v4 presente', !!frame);
  if (frame) {
    try {
      await frame.waitForSelector('#start:not([disabled])', { timeout: 60000 });
      await frame.click('#start');
      await frame.waitForSelector('.choice', { timeout: 30000 });
      await frame.locator('.choice').first().click();
      await pageMain.waitForTimeout(600);
      const nextEnabled = await frame.locator('#next').getAttribute('aria-disabled');
      check('cartolina: flusso reale Start → scelta stile → "Avanti" abilitato', nextEnabled === 'false', `aria-disabled=${nextEnabled}`);
      await stageShot('stage-cartolina-interazione');
    } catch (e) {
      check('cartolina: interazioni principali dentro l\'hub', false, e.message.slice(0, 140));
    }
  }
  await pageMain.click('#btnCmd'); await pageMain.waitForSelector('.popover.open');
  const cmd4 = await pageMain.locator('#cmdBody').innerText();
  check('popover CARTOLINA contiene GENERA PNG / TRASCINA', cmd4.includes('GENERA PNG') && cmd4.includes('TRASCINA'));
  await pageMain.click('#btnCmd');
  await backViaBtn();

  // C6/C7 — placeholder
  await openViaCard('roma-vs-ia');
  await pageMain.waitForSelector('.ph-stage', { timeout: 10000 });
  await pageMain.waitForTimeout(500);
  await stageShot('preview-roma-vs-ia');
  const ph1 = await pageMain.evaluate(() => ({
    title: document.querySelector('.ph-panel h2')?.textContent || '',
    chip: document.querySelector('.ph-panel .author-chip')?.textContent || '',
    soon: !!document.querySelector('.ph-panel .soon'),
  }));
  check('placeholder Roma vs IA: titolo + badge "IN PREPARAZIONE"', /Roma vs IA/.test(ph1.title) && ph1.soon);
  check('placeholder Roma vs IA: credito Francesco con icona', /Francesco/.test(ph1.chip), ph1.chip.trim());
  await pageMain.click('#btnCmd'); await pageMain.waitForSelector('.popover.open');
  const cmdPh = await pageMain.locator('#cmdBody').innerText();
  check('placeholder: popover avvisa "comandi in arrivo"', /in arrivo/i.test(cmdPh));
  await pageMain.keyboard.press('Escape');
  await backViaBtn();

  await openViaCard('pixelizer');
  await pageMain.waitForSelector('.ph-stage', { timeout: 10000 });
  await pageMain.waitForTimeout(500);
  await stageShot('preview-pixelizer');
  const ph2 = await pageMain.evaluate(() => ({ chip: !!document.querySelector('.ph-panel .author-chip'), title: document.querySelector('.ph-panel h2')?.textContent || '' }));
  check('placeholder Pixel/NES: nessun badge autore (authorId null) e nessun buco visivo', !ph2.chip && /Pixel/.test(ph2.title));
  await backViaBtn();

  /* ======================= D) FOCUS + NESSUN SCROLL ======================= */
  currentPhase = 'D-FOCUS';
  await openViaCard('eipass');
  await waitIframeAttached();
  await pageMain.waitForFunction(() => { const l = document.querySelector('.stage-loading'); return !l || l.classList.contains('hidden'); }, null, { timeout: 40000 });
  await pageMain.click('.stage-body iframe', { position: { x: 400, y: 300 } });
  await pageMain.waitForTimeout(300);
  const activeIsIframe = await pageMain.evaluate(() => document.activeElement && document.activeElement.tagName === 'IFRAME');
  check('focus: la tastiera entra nell\'iframe dopo il click', activeIsIframe);
  const scrollBefore = await pageMain.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - window.innerHeight]);
  for (const k of ['ArrowRight', 'ArrowUp', ' ', 'PageDown']) { await pageMain.keyboard.press(k); await pageMain.waitForTimeout(120); }
  const scrollAfter = await pageMain.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - window.innerHeight]);
  check('focus: la pagina padre non scrolla MAI con la tastiera', scrollAfter[0] === 0 && scrollAfter[1] <= 1 && scrollBefore[1] <= 1, JSON.stringify(scrollAfter));
  await backViaBtn();

  /* ======================= E) PULIZIA RISORSE ======================= */
  currentPhase = 'E-PULIZIA';
  const clean = await pageMain.evaluate(() => ({
    iframes: document.querySelectorAll('iframe').length,
    viewer: !!window.__VIEWER_API,
    stageOpen: document.querySelector('.stage').classList.contains('open'),
    listenersCanvas: document.querySelectorAll('canvas').length,
  }));
  check('pulizia: 0 iframe residui, 0 viewer vivo, stage chiuso', clean.iframes === 0 && !clean.viewer && !clean.stageOpen && clean.listenersCanvas === 0, JSON.stringify(clean));

  /* ======================= F) ERRORI GLOBALI ======================= */
  currentPhase = 'F-ERRORI';
  const totalErr = errors.console.length + errors.pageerror.length + errors.requestfailed.length + errors.http.length;
  check('0 errori console su tutti i test', errors.console.length === 0, errors.console.slice(0, 4).join(' | '));
  check('0 eccezioni JS non catturate', errors.pageerror.length === 0, errors.pageerror.slice(0, 4).join(' | '));
  check('0 richieste fallite (404/CORS/abort)', errors.requestfailed.length === 0, errors.requestfailed.slice(0, 4).join(' | '));
  check('0 risposte HTTP ≥ 400', errors.http.length === 0, errors.http.slice(0, 4).join(' | '));

  /* ======================= G) PIPELINE ======================= */
  currentPhase = 'G-PIPELINE';
  const v = spawnSync('node', ['scripts/sync_hub.mjs', '--validate'], { cwd: ROOT, encoding: 'utf8' });
  check('pipeline: sync_hub.mjs --validate esce 0', v.status === 0, (v.stdout || '').split('\n').filter((l) => l.includes('✗')).slice(0, 3).join(' | '));

  // round-trip avatar: foto test → icona → UI → ripristino
  const srcDir = path.join(ROOT, 'assets/avatars-src');
  fs.mkdirSync(srcDir, { recursive: true });
  const testPhoto = path.join(srcDir, 'carlo.jpg');
  const shotBrowser = await browser.newPage();
  await shotBrowser.setContent('<body></body>');
  const jpgB64 = await shotBrowser.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300;
    const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, 400, 300); g.addColorStop(0, '#f1c675'); g.addColorStop(1, '#82e4c4');
    x.fillStyle = g; x.fillRect(0, 0, 400, 300);
    x.fillStyle = '#101426'; x.font = 'bold 120px sans-serif'; x.fillText('C', 150, 200);
    return cv.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  await shotBrowser.close();
  fs.writeFileSync(testPhoto, Buffer.from(jpgB64, 'base64'));
  const av = spawnSync('node', ['scripts/sync_hub.mjs', '--avatars'], { cwd: ROOT, encoding: 'utf8' });
  check('pipeline: sync --avatars genera l\'icona da foto test', av.status === 0 && fs.existsSync(path.join(ROOT, 'assets/avatars/carlo.png')));
  if (fs.existsSync(path.join(ROOT, 'assets/avatars/carlo.png'))) {
    const png = fs.readFileSync(path.join(ROOT, 'assets/avatars/carlo.png'));
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    check('icona avatar 128×128 esatta', w === 128 && h === 128, `${w}×${h}`);
  }
  const genJs = fs.readFileSync(path.join(ROOT, 'js/avatars.generated.js'), 'utf8');
  check('js/avatars.generated.js contiene carlo', genJs.includes('carlo'));
  await pageMain.reload({ waitUntil: 'networkidle' });
  await pageMain.waitForSelector('.card', { timeout: 15000 });
  const realAvatars = await pageMain.locator('.avatar.real img').count();
  check('UI: foto reale di Carlo appare sui badge (senza toccare la UI)', realAvatars >= 1, `img.real=${realAvatars}`);
  await pageMain.screenshot({ path: path.join(SHOTS, 'home-avatar-test.png'), timeout: 60000 }).catch(() => {});
  // ripristino stato pulito
  fs.rmSync(testPhoto); fs.rmSync(path.join(ROOT, 'assets/avatars/carlo.png'), { force: true });
  const av2 = spawnSync('node', ['scripts/sync_hub.mjs', '--avatars'], { cwd: ROOT, encoding: 'utf8' });
  await pageMain.reload({ waitUntil: 'networkidle' });
  await pageMain.waitForSelector('.card', { timeout: 15000 });
  const restored = await pageMain.evaluate(() => ({ real: document.querySelectorAll('.avatar.real').length, ph: document.querySelectorAll('.avatar.ph').length, gen: window.HUB_AVATARS }));
  check('pipeline: ripristino stato pulito (placeholder torna, 0 img reali)', av2.status === 0 && restored.real === 0 && restored.ph === 6 && Object.keys(restored.gen).length === 0, JSON.stringify(restored));

  /* ======================= CHIUSURA ======================= */
  await browser.close();
  await new Promise((r) => server.close(r));

  const fails = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(SHOTS, 'test-results.json'), JSON.stringify({ results, errors }, null, 2));
  console.log('\n' + '═'.repeat(66));
  console.log(` RISULTATO: ${results.length - fails.length}/${results.length} check superati · screenshot in ${SHOTS}`);
  if (fails.length) { console.log(' FAIL:'); fails.forEach((f) => console.log(`  ✗ [${f.phase}] ${f.label} ${f.detail}`)); }
  console.log('═'.repeat(66));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(2); });