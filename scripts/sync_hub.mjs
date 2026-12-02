/* ============================================================================
   SYNC HUB — pipeline di sostituzione rapida (FASE 2)
   ----------------------------------------------------------------------------
   Un solo comando per tenere l'Hub allineato ai file più recenti:

     node scripts/sync_hub.mjs                     valida config + avatar + smoke-test
     node scripts/sync_hub.mjs --all               + rigenera TUTTE le thumbnail
     node scripts/sync_hub.mjs --thumbs eipass     + rigenera solo le indicate
     node scripts/sync_hub.mjs --avatars           genera icone 128×128 da assets/avatars-src/
     node scripts/sync_hub.mjs --validate          solo validazione integrità
     node scripts/sync_hub.mjs --smoke             solo smoke-test (0 errori, 0 404)
     node scripts/sync_hub.mjs --from-zip x.zip    re-estae "Crea la tua Cartolina" e
                                                   riscrive il path nello config

   AVATAR (foto reali di Carlo & Francesco):
     1) copia le foto in  assets/avatars-src/carlo.jpg  e/o  francesco.png
        (formati: .png .jpg .jpeg .webp — il nome deve iniziare con l'id autore)
     2) node scripts/sync_hub.mjs --avatars
        → ritaglio quadrato centrale 128×128 in assets/avatars/<id>.png
        →(js/avatars.generated.js) aggiornato: l'hub mostra le foto vere
          accanto ai loro progetti senza toccare una riga di UI.
     3) per tornare al placeholder: elimina la foto da avatars-src e rilancia
        --avatars (l'hub torna agli avatar circolari con l'iniziale).
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { startServer } from './static-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const C = (s) => `\x1b[36m${s}\x1b[0m`;
const OK = (s) => `\x1b[32m✓\x1b[0m ${s}`;
const BAD = (s) => `\x1b[31m✗\x1b[0m ${s}`;
const WARN = (s) => `\x1b[33m⚠\x1b[0m ${s}`;

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const doAll = has('--all');
const only = {
  validate: has('--validate'),
  thumbs: has('--thumbs'),
  avatars: has('--avatars'),
  smoke: has('--smoke'),
  fromZip: has('--from-zip'),
};
const anyExplicit = Object.values(only).some(Boolean);

async function loadConfig() {
  const mod = await import(`../projects.config.js?t=${Date.now()}`);
  return mod;
}

/* ------------------------------------------------------------ 1. VALIDA -- */
async function validate() {
  console.log(C('\n[1/4] VALIDAZIONE CONFIG + FILE'));
  const { PROJECTS, AUTHORS } = await loadConfig();
  let errors = 0;
  for (const p of PROJECTS) {
    const checks = [];
    if (p.type === 'placeholder') {
      if (p.art) checks.push([fs.existsSync(path.join(ROOT, p.art)), p.art]);
      if (p.authorId && !AUTHORS[p.authorId]) { errors++; console.log(BAD(`${p.id}: authorId "${p.authorId}" non registrato in AUTHORS`)); }
    } else {
      if (!p.path) { errors++; console.log(BAD(`${p.id}: type "${p.type}" ma path null`)); continue; }
      const abs = path.join(ROOT, p.path);
      checks.push([fs.existsSync(abs), p.path]);
      if (fs.existsSync(abs)) {
        const st = fs.statSync(abs);
        checks.push([st.size > 0, `${p.path} (${(st.size / 1024).toFixed(0)} KB)`]);
        if (p.type === 'glb' && st.size > 12) {
          const buf = Buffer.alloc(4);
          const fd = fs.openSync(abs, 'r'); fs.readSync(fd, buf, 0, 4, 0); fs.closeSync(fd);
          checks.push([buf.toString('latin1') === 'glTF', 'header binario glTF ok']);
        }
        if (p.type === 'zip') {
          const dir = path.dirname(abs);
          checks.push([fs.existsSync(path.join(dir, 'assets')), 'cartella assets/ del progetto presente']);
        }
      }
      if (p.thumbnail) checks.push([fs.existsSync(path.join(ROOT, p.thumbnail)), p.thumbnail]);
      if (p.authorId && !AUTHORS[p.authorId]) { errors++; console.log(BAD(`${p.id}: authorId "${p.authorId}" non registrato in AUTHORS`)); }
    }
    const bad = checks.filter(([c]) => !c);
    if (bad.length) { errors += bad.length; for (const [, f] of bad) console.log(BAD(`${p.id}: file mancante/vuoto → ${f}`)); }
    else console.log(OK(`${p.id}: ${checks.length} verifiche ok`));
  }
  // avatar dichiarati ma non generati non sono un errore (placeholder iniziale)
  return errors;
}

/* ----------------------------------------------------------- 2. AVATAR -- */
async function avatars() {
  console.log(C('\n[2/4] AVATAR AUTORI (assets/avatars-src → assets/avatars)'));
  const { AUTHORS } = await loadConfig();
  const srcDir = path.join(ROOT, 'assets/avatars-src');
  const outDir = path.join(ROOT, 'assets/avatars');
  fs.mkdirSync(outDir, { recursive: true });
  const found = {};
  if (fs.existsSync(srcDir)) {
    for (const f of fs.readdirSync(srcDir)) {
      const id = Object.keys(AUTHORS).find((k) => f.toLowerCase().startsWith(k) && /\.(png|jpe?g|webp)$/i.test(f));
      if (id && !found[id]) found[id] = path.join(srcDir, f);
    }
  }
  const generated = {};
  const ids = Object.keys(AUTHORS);
  for (const id of ids) {
    const outFile = path.join(outDir, `${id}.png`);
    if (!found[id]) {
      if (fs.existsSync(outFile)) { fs.rmSync(outFile); console.log(WARN(`${id}: foto sorgente rimossa → ${outFile} eliminato, torna il placeholder iniziale`)); }
      else console.log(`${id}: nessuna foto in avatars-src → placeholder circolare con iniziale (come previsto)`);
      continue;
    }
    // ritaglio quadrato centrale + resize 128×128 via canvas headless
    try {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({ args: ['--mute-audio'] });
      const page = await browser.newPage();
      const dataUrl = 'data:image/png;base64,' + fs.readFileSync(found[id]).toString('base64');
      const b64 = await page.evaluate(async (src) => {
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
        const S = 128;
        const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
        const ctx = cv.getContext('2d');
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
        return cv.toDataURL('image/png').split(',')[1];
      }, dataUrl);
      await browser.close();
      fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
      generated[id] = `assets/avatars/${id}.png`;
      console.log(OK(`${id}: icona 128×128 generata → assets/avatars/${id}.png`));
    } catch (err) {
      console.log(BAD(`${id}: generazione fallita (${err.message}) — serve playwright: npm i playwright`));
    }
  }
  // rigenera il registro caricato dall'hub (sempre presente → zero 404)
  const list = Object.entries(generated);
  const body = `/* ============================================================================\n   AVATARS GENERATED — NON MODIFICARE A MANO\n   Rigenerato da scripts/sync_hub.mjs --avatars il ${new Date().toISOString().slice(0, 16).replace('T', ' ')}.\n   Solo gli id elencato qui hanno un'immagine reale; gli altri mostrano il\n   placeholder circolare con l'iniziale (mai 404).\n   ========================================================================== */\nwindow.HUB_AVATARS = ${JSON.stringify(Object.fromEntries(list), null, 2)};\n`;
  fs.writeFileSync(path.join(ROOT, 'js/avatars.generated.js'), body);
  console.log(OK(`js/avatars.generated.js aggiornato (${list.length ? list.map(([k]) => k).join(', ') : 'nessuna foto reale: placeholder in uso'})`));
  return list.length;
}

/* -------------------------------------------------------- 3. THUMBNAILS -- */
async function thumbs(ids) {
  console.log(C('\n[3/4] THUMBNAIL (headless Chromium)'));
  const { runCapture } = await import('./capture_thumbnails.mjs');
  const { PROJECTS } = await loadConfig();
  let targets = ids && ids.length ? ids : [];
  if (doAll || (!targets.length && !anyExplicit)) {
    // di default: solo mancanti
    targets = PROJECTS.filter((p) => p.type !== 'placeholder' && (!p.thumbnail || !fs.existsSync(path.join(ROOT, p.thumbnail)))).map((p) => p.id);
    if (!targets.length) { console.log('Tutte le thumbnail presenti (usa --all per rigenerarle tutte).'); return 0; }
  }
  if (!targets.length) { console.log('Nessuna thumbnail richiesta.'); return 0; }
  const r = await runCapture(targets);
  return r.failed.length;
}

/* ------------------------------------------------------------ 4. SMOKE -- */
async function smoke() {
  console.log(C('\n[4/4] SMOKE-TEST (0 errori console · 0 404 · stage pulito)'));
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { console.log(BAD('playwright non disponibile: smoke-test saltato')); return 1; }
  const { PROJECTS } = await loadConfig();
  const server = await startServer(8792, ROOT);
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 160)); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + String(e).slice(0, 160)));
  page.on('requestfailed', (r) => problems.push('requestfailed: ' + r.url().slice(0, 120)));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url().slice(0, 120)}`); });

  try {
    await page.goto(`http://127.0.0.1:8792/`, { waitUntil: 'networkidle', timeout: 60000 });
    const cards = await page.locator('.card').count();
    if (cards !== PROJECTS.length) problems.push(`card attese ${PROJECTS.length}, trovate ${cards}`);
    for (const p of PROJECTS) {
      await page.evaluate((id) => window.__HUB.openProject(id), p.id);
      if (p.type === 'glb') {
        await page.waitForFunction('window.__VIEWER_READY === true', null, { timeout: 240000 }).catch(() => problems.push('glb: viewer mai pronto'));
        await page.waitForTimeout(800);
      } else if (p.type === 'placeholder') {
        await page.waitForSelector('.ph-stage', { timeout: 10000 }).catch(() => problems.push('placeholder non aperto: ' + p.id));
      } else {
        await page.waitForFunction((id) => { const f = document.querySelector('#stageBody iframe'); return f && f.src && f.src !== 'about:blank'; }, p.id, { timeout: 15000 }).catch(() => problems.push('iframe mai caricato: ' + p.id));
        await page.waitForTimeout(2500);
      }
      await page.evaluate(() => window.__HUB.closeStage());
      await page.waitForTimeout(400);
      const left = await page.locator('#stageBody iframe').count();
      if (left > 0) problems.push('iframe residuo dopo la chiusura: ' + p.id);
    }
  } catch (err) {
    problems.push('smoke: ' + err.message);
  } finally {
    await browser.close().catch(() => {});
    await new Promise((r) => server.close(r));
  }
  if (problems.length) { problems.forEach((p) => console.log(BAD(p))); return problems.length; }
  console.log(OK('smoke-test superato: 0 errori, 0 404, stage pulito per tutti i slot'));
  return 0;
}

/* -------------------------------------------------------------- ZIP IN -- */
async function fromZip(zipPath) {
  console.log(C('\nFROM-ZIP: re-estrazione "Crea la tua Cartolina"'));
  if (!zipPath || !fs.existsSync(zipPath)) { console.log(BAD('ZIP non trovato: ' + zipPath)); return 1; }
  const dest = path.join(ROOT, 'projects/cartolina');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zipPath, '-d', dest]);
  // individua l'entry-point web (studio-v4/index.html o fallback)
  let entry = null;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (/studio-v4[\\/]index\.html$/.test(abs.replace(/\\/g, '/'))) entry = abs;
    }
  };
  walk(dest);
  if (!entry) {
    const walk2 = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk2(abs);
        else if (e.name === 'index.html' && !entry) entry = abs;
      }
    };
    walk2(dest);
  }
  if (!entry) { console.log(BAD('index.html non trovato nello ZIP')); return 1; }
  const rel = path.relative(ROOT, entry).replace(/\\/g, '/');
  // riscrive il path del progetto cartolina in projects.config.js
  const cfgPath = path.join(ROOT, 'projects.config.js');
  let cfg = fs.readFileSync(cfgPath, 'utf8');
  const before = cfg;
  cfg = cfg.replace(/(id:\s*'cartolina'[\s\S]*?path:\s*')[^']*(')/, `$1${rel}$2`);
  if (cfg === before) { console.log(WARN('path cartolina non riscritto automaticamente: aggiorna projects.config.js a mano → ' + rel)); }
  else { fs.writeFileSync(cfgPath, cfg); console.log(OK(`projects.config.js aggiornato: cartolina → ${rel}`)); }
  console.log(OK('ZIP estratto in projects/cartolina/'));
  return 0;
}

/* ---------------------------------------------------------------- main -- */
(async () => {
  console.log(C('═'.repeat(64)));
  console.log(C('  SYNC HUB — pipeline di aggiornamento Open Day Casardi'));
  console.log(C('═'.repeat(64)));
  let fail = 0;
  if (only.fromZip) fail += await fromZip(val('--from-zip'));
  const wantValidate = !anyExplicit || only.validate || only.thumbs || doAll || only.smoke;
  if (wantValidate) fail += (await validate() > 0 ? 1 : 0);
  if (!anyExplicit || only.avatars || doAll) fail += 0, await avatars();
  if (!anyExplicit || only.thumbs || doAll) fail += await thumbs(only.thumbs ? args.slice(args.indexOf('--thumbs') + 1).filter((a) => !a.startsWith('--')) : null);
  if (!anyExplicit || only.smoke) fail += await smoke();
  console.log(C('\n' + '═'.repeat(64)));
  console.log(fail ? BAD(`sync completato CON ${fail} problemi`) : OK('sync completato: hub pronto'));
  process.exit(fail ? 1 : 0);
})();