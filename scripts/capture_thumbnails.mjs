/* ============================================================================
   CAPTURE THUMBNAILS — pipeline anteprime reali (headless Chromium)
   ----------------------------------------------------------------------------
   Cattura screenshot VERI di ogni station attiva e li salva come copertine
   delle card in assets/thumbnails/<id>.png (1280×800, ratio 16:10 = card).
   Per il viewer 3D entra nell'Hub (#/p/glb-viewer), attende il primo frame
   renderizzato (window.__VIEWER_READY) e ritaglia lo stage sotto la topbar.

   Uso:  node scripts/capture_thumbnails.mjs [id1 id2 ... | --all]
   (senza argomenti: cattura solo le thumbnail mancanti)
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './static-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8791;

const LAUNCH_ARGS = [
  '--enable-unsafe-swiftshader',           // WebGL via SwiftShader in headless
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--force-color-profile=srgb',
  '--hide-scrollbars',
];

async function loadConfig() {
  const mod = await import('../projects.config.js');
  return mod.PROJECTS;
}

/**
 * Cattura le thumbnail. ids: array di id (vuoto = solo mancanti).
 * @returns {Promise<{ok:string[], skipped:string[], failed:string[]}>}
 */
export async function runCapture(ids = [], { all = false } = {}) {
  const result = { ok: [], skipped: [], failed: [] };
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('⚠ Playwright non disponibile: esegui `npm i playwright && npx playwright install chromium` nella root del progetto (o in tools/).');
    result.failed.push('playwright-missing');
    return result;
  }

  const PROJECTS = await loadConfig();
  const targets = PROJECTS.filter((p) => p.type !== 'placeholder')
    .filter((p) => (all || ids.length === 0 || ids.includes(p.id)));

  if (!targets.length) {
    console.log('Nessuna thumbnail da rigenerare (tutte presenti o id non attivi).');
    return result;
  }

  const server = await startServer(PORT, ROOT);
  const browser = await chromium.launch({ args: LAUNCH_ARGS });

  try {
    for (const p of targets) {
      const out = path.join(ROOT, 'assets/thumbnails', `${p.id}.png`);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      console.log(`→ cattura ${p.id} (${p.type})…`);
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      page.setDefaultTimeout(120000);
      try {
        if (p.type === 'glb') {
          await page.goto(`http://127.0.0.1:${PORT}/#/p/${p.id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForFunction('window.__VIEWER_READY === true', null, { timeout: 300000 });
          await page.waitForTimeout(2500);            // lascia girare qualche frame
          // Su GPU software (SwiftShader) ogni frame da milioni di vertici blocca
          // il compositor per minuti: leggiamo i pixel DIRETTAMENTE dal canvas
          // (preserveDrawingBuffer) invece di passare dal compositor.
          const dataUrl = await page.evaluate(() => {
            const cv = document.querySelector('#viewerWrap canvas');
            return cv ? cv.toDataURL('image/png') : null;
          });
          if (!dataUrl) throw new Error('canvas del viewer non trovato');
          fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
        } else {
          await page.goto(`http://127.0.0.1:${PORT}/${p.path}`, { waitUntil: 'load', timeout: 90000 });
          await page.evaluate(() => document.fonts.ready);
          // attese specifiche per schermata iniziale ricca
          if (p.id === 'cartolina') {
            // il boot prepara il catalogo (#start si abilita); la schermata
            // "cabinet" di benvenuto è la copertina naturale
            await page.waitForSelector('#start:not([disabled])', { timeout: 90000 });
            await page.waitForTimeout(1800);
          } else if (p.id === 'eipass') {
            await page.waitForSelector('canvas', { state: 'attached', timeout: 30000 });
            await page.waitForTimeout(3500);
          } else if (p.id === 'casardi-8bit-school') {
            // il canvas WebGL è nascosto finché non entri nella mostra:
            // la copertina è la schermata/wordmark iniziale
            await page.waitForTimeout(4500);
          } else if (p.id === 'oracolo') {
            await page.waitForTimeout(3000);
          } else {
            await page.waitForTimeout(2500);
          }
          await page.screenshot({ path: out, timeout: 120000 });
        }
        const kb = Math.round(fs.statSync(out).size / 1024);
        console.log(`  ✓ ${out.replace(ROOT + '/', '')} (${kb} KB)`);
        result.ok.push(p.id);
      } catch (err) {
        console.error(`  ✗ ${p.id}: ${err.message}`);
        result.failed.push(p.id);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await new Promise((r) => server.close(r));
  }
  return result;
}

/* esecuzione diretta */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const ids = args.filter((a) => !a.startsWith('--'));
  const r = await runCapture(ids, { all });
  console.log(`\nRisultato: ${r.ok.length} catturate · ${r.failed.length} fallite`);
  process.exit(r.failed.length ? 1 : 0);
}