/* ============================================================================
   LIM · PAGINA LIM (js/lim/lim-page.js) — il proiettore / la LIM dell'evento
   ----------------------------------------------------------------------------
   · Riceve i messaggi (receiver = autorità: dedup, filtro, rate-limit, store)
   · Li mostra nella colonna "HALL OF FAME": nuovi in cima, vecchi che scorrono
     giù e sfumano; numero di righe visibili CALCOLATO dall'altezza reale
   · Burst: i messaggi arrivati insieme entrano a gruppi (~700 ms) per non
     schiacciare la colonna
   · Video ~75%: se assets/lim/video.mp4 manca → placeholder pixel-art dei
     3 capitoli + scelta del video da USB (pannello admin)
   · Pannello admin NASCOSTO: tripla click sul contatore dei messaggi →
     pausa invii / svuota tutto / nascondi-cancelletto per messaggio /
     diagnostica relay / scegli video
   · Wake Lock + riconnessione automatica (gestita dai transport) + cursore
     che svanisce dopo 3 s
   · DOM limitato: al massimo ~40 nodi messaggio (8 h di evento tranquille)
   ========================================================================== */

import { createReceiver, LS_STORE } from './lim-receiver.js';
import { readEventKey, readEventKeyFromUrl } from './lim-client.js';
/* config unica: lim.config.js è uno script classico → window.getConfig */
const getConfig = () => window.getConfig();

const cfg = getConfig();
const $ = (sel) => document.querySelector(sel);

/* WebCrypto assente (http non-localhost, browser vecchi): niente cifratura è
   possibile → messaggio chiaro invece di una LIM muta */
if (!(window.crypto && window.crypto.subtle)) {
  const warn = document.createElement('div');
  warn.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000c;color:#ffd479;font-family:monospace;font-size:14px;padding:24px;text-align:center;z-index:9999';
  warn.textContent = 'WebCrypto non disponibile in questo browser/contesto: usa Chrome o Edge recenti, su https:// o su localhost.';
  document.addEventListener('DOMContentLoaded', () => document.body.append(warn));
  if (document.body) document.body.append(warn);
}
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* --------------------------------------------------------------- stato DOM -- */
const ticker = $('#limTicker');
const emptyEl = $('#limEmpty');
const countEl = $('#limCount');
const connDot = $('#limConnDot');
const videoEl = $('#limVideo');
const placeholderEl = $('#limPlaceholder');

const MAX_NODES = 40;               // limite duro per 8 h di evento
let nodeQueue = [];                 // messaggi in attesa di entrare (burst)
let flushTimer = null;
let lastFlushAt = 0;
const BATCH_MS = cfg.limits.queueMs || 700;

/* -------------------------------------------------------------- ricezione -- */
const urlKey = readKeyFromUrl();
const receiver = createReceiver({
  cfg,
  keyB64: urlKey,
  onMessage: (msg) => queueMessage(msg),
  onStatus: renderConn,
  onHb: renderConn,          // ogni beat aggiorna punto-connessione e banner pausa
});
if (!urlKey) $('#limNoKey').classList.add('show');   // senza chiave: schermata explicativa
receiver.start().then(() => {
  // ripristino messaggi salvati (reload della LIM): [vecchio…nuovo] + prepend
  // → il più recente resta in cima, come in arrivo live
  for (const m of receiver.state.messages) renderMessage(m, { instant: true, fresh: false });
  renderConn();
  renderCount();
});
/* hook di test: SOLO con ?debug=1 (in produzione nessun gancio globale) */
if (window.limDebugEnabled && window.limDebugEnabled()) window.__LIM_RECEIVER = receiver;

function readKeyFromUrl() {
  try {
    const m = String(location.hash || '').match(/[#&]k=([A-Za-z0-9_-]{22})/);
    if (m) return m[1];
  } catch (_) {}
  return null;
}

/* -------------------------------------------------------------- ticker UI -- */
function visibleRows() {
  /* quante righe da ~100px (msg medio) stanno nella colonna reale */
  const h = ticker.clientHeight || 500;
  return Math.max(2, Math.floor(h / 100));
}

function queueMessage(msg) {
  nodeQueue.push(msg);
  if (!flushTimer) {
    const wait = Math.max(0, BATCH_MS - (Date.now() - lastFlushAt));
    flushTimer = setTimeout(flushBatch, wait);
  }
}

function flushBatch() {
  flushTimer = null;
  lastFlushAt = Date.now();
  const batch = nodeQueue.splice(0, 4);      // al massimo 4 per raffica
  /* ordine di ARRIVO + prepend = il più recente resta in cima (i vecchi
     scorrono giù). Niente reverse: ribalterebbe l'ordine within-batch. */
  for (const msg of batch) renderMessage(msg, { fresh: true });
  trimNodes();
  renderCount();
  if (nodeQueue.length) flushTimer = setTimeout(flushBatch, BATCH_MS);
}

function renderMessage(m, { instant = false, fresh = true } = {}) {
  if (m.hidden) return;
  emptyEl.style.display = 'none';
  const node = document.createElement('div');
  node.className = 'lim-msg' + (fresh && !instant ? ' fresh' : '');
  node.dataset.id = m.id;
  if (instant) node.style.animation = 'none';

  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = m.name.toUpperCase();
  const txt = document.createElement('div');
  txt.className = 'txt';
  txt.textContent = m.msg;                    // SOLO textContent: mai innerHTML
  node.append(who, txt);
  ticker.prepend(node);                       // nuovi in cima

  if (!instant) {
    setTimeout(() => node.classList.remove('fresh'), 2600);
    /* fade progressivo di ciò che scorre giù */
    const nodes = $$('.lim-msg', ticker);
    nodes.forEach((n, i) => {
      if (i < visibleRows()) n.classList.remove('fading');
      else n.classList.add('fading');
    });
  }
}

function trimNodes() {
  const nodes = $$('.lim-msg', ticker);
  for (let i = MAX_NODES; i < nodes.length; i++) nodes[i].remove();
}

function renderCount() {
  const n = receiver.state.messages.filter((m) => !m.hidden).length;
  countEl.textContent = String(n);
}

function renderConn() {
  const st = receiver.statuses();
  const anyOnline = Object.values(st).some((s) => s === 'online');
  connDot.className = anyOnline ? 'on' : 'off';
  connDot.title = anyOnline
    ? 'Connesso ai relay: ' + Object.entries(st).filter(([, s]) => s === 'online').map(([id]) => id).join(', ')
    : 'Nessun relay raggiungibile — riprova automaticamente';
  const paused = receiver.isPaused();
  const pl = $('#limPaused');
  pl.classList.toggle('show', paused);
  if (paused) {
    pl.textContent = (receiver.pausedBy && receiver.pausedBy() === 'abuse')
      ? 'PAUSA AUTOMATICA: troppi messaggi rifiutati — la LIM riprende tra poco'
      : 'LIM IN PAUSA';
  }
}

/* --------------------------------------------------------- admin (nascosto) */
let adminClicks = 0, adminClickTimer = null;
countEl.addEventListener('click', () => {
  adminClicks++;
  clearTimeout(adminClickTimer);
  adminClickTimer = setTimeout(() => { adminClicks = 0; }, 1200);
  if (adminClicks >= 3) { adminClicks = 0; requestAdmin(); }
});

/* Pannello admin PROTETTO: la LIM è una lavagna TOUCH, tre click non devono
   bastare per pausare/svuotare. PIN 4-6 cifre (hash sha256 in config),
   blocco dopo maxAttempts tentativi, chiusura dopo idleMs di inattività,
   scorciatoia da tastiera Ctrl+Shift+A oltre al gesto. */
const ADMIN = cfg.admin || {};
let adminAttempts = 0;
let adminIdleTimer = null;
let adminIdleStop = null;

function adminLockedUntil() {
  try { return parseInt(sessionStorage.getItem('lim.adminLockUntil') || '0', 10); } catch (_) { return 0; }
}
function lockAdmin() {
  try { sessionStorage.setItem('lim.adminLockUntil', String(Date.now() + (ADMIN.lockMs || 600000))); } catch (_) {}
}
function sha256Hex(str) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode('lim-admin-v1' + str))
    .then((b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''));
}
function ensurePinDialog() {
  let dlg = $('#limPin');
  if (dlg) return dlg;
  dlg = document.createElement('div');
  dlg.id = 'limPin';
  dlg.className = 'lim-pin';
  const box = document.createElement('div');
  box.className = 'lim-pin-box';
  const h = document.createElement('div');
  h.className = 'lim-pin-title';
  h.textContent = 'PIN AMMINISTRAZIONE LIM';
  const inp = document.createElement('input');
  inp.id = 'limPinInput';
  inp.type = 'password';
  inp.inputMode = 'numeric';
  inp.maxLength = 6;
  inp.autocomplete = 'off';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'ENTRA';
  btn.addEventListener('click', submitPin);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitPin(); });
  const err = document.createElement('div');
  err.id = 'limPinErr';
  err.className = 'lim-pin-err';
  box.append(h, inp, btn, err);
  dlg.append(box);
  document.body.append(dlg);
  return dlg;
}
function showAdminNotice(text) {
  const adm = $('#limAdmin');
  adm.classList.add('open');
  let n = $('#admNotice');
  if (!n) {
    n = document.createElement('div');
    n.id = 'admNotice';
    n.style.cssText = 'font-family:var(--mono-font);font-size:11px;color:var(--gold);padding:6px';
    adm.prepend(n);
  }
  n.textContent = text;
  setTimeout(() => { n.textContent = ''; closeAdmin(); }, 4000);
}
function requestAdmin() {
  const adm = $('#limAdmin');
  if (adm.classList.contains('open')) { closeAdmin(); return; }
  if (Date.now() < adminLockedUntil()) {
    const mins = Math.max(1, Math.ceil((adminLockedUntil() - Date.now()) / 60000));
    showAdminNotice('Pannello bloccato dopo troppi tentativi: riprova tra ' + mins + ' min.');
    return;
  }
  if (!ADMIN.pinHash) {
    showAdminNotice('PIN non configurato: node scripts/set_admin_pin.mjs <PIN> e ripubblica il sito.');
    return;
  }
  const dlg = ensurePinDialog();
  dlg.classList.add('show');
  const inp = $('#limPinInput');
  inp.value = '';
  $('#limPinErr').textContent = '';
  setTimeout(() => inp.focus(), 50);
}
async function submitPin() {
  const val = ($('#limPinInput').value || '').trim();
  const hex = await sha256Hex(val);
  if (ADMIN.pinHash && hex === String(ADMIN.pinHash).toLowerCase()) {
    adminAttempts = 0;
    $('#limPin').classList.remove('show');
    openAdminPanel();
  } else {
    adminAttempts++;
    if (adminAttempts >= (ADMIN.maxAttempts || 5)) {
      lockAdmin();
      $('#limPin').classList.remove('show');
      showAdminNotice('Troppi tentativi errati: pannello bloccato per 10 minuti.');
    } else {
      $('#limPinErr').textContent = 'PIN errato (' + adminAttempts + '/' + (ADMIN.maxAttempts || 5) + ')';
    }
  }
}
function openAdminPanel() {
  const adm = $('#limAdmin');
  adm.classList.add('open');
  renderAdminList();
  renderAdminStats();
  fillAdminKey();
  const idleMs = ADMIN.idleMs || 60000;
  const reset = () => {
    if (adminIdleTimer) clearTimeout(adminIdleTimer);
    adminIdleTimer = setTimeout(closeAdmin, idleMs);
  };
  const onAct = () => reset();
  document.addEventListener('pointerdown', onAct);
  document.addEventListener('keydown', onAct);
  adminIdleStop = () => {
    document.removeEventListener('pointerdown', onAct);
    document.removeEventListener('keydown', onAct);
    if (adminIdleTimer) { clearTimeout(adminIdleTimer); adminIdleTimer = null; }
  };
  reset();
}
function closeAdmin() {
  const adm = $('#limAdmin');
  adm.classList.remove('open');
  $('#diagPanel').classList.remove('show');
  if (adminIdleStop) { adminIdleStop(); adminIdleStop = null; }
}
function toggleAdmin() { requestAdmin(); }

/* scorciatoia da tastiera oltre al triple-click */
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) { requestAdmin(); e.preventDefault(); }
});

function renderAdminList() {
  const list = $('#admList');
  list.innerHTML = '';
  const msgs = [...receiver.state.messages].reverse();   // più nuovi prima
  if (!msgs.length) {
    const p = document.createElement('div');
    p.style.cssText = 'font-family:var(--mono-font);font-size:12px;color:var(--muted);padding:6px';
    p.textContent = 'Nessun messaggio salvato.';
    list.append(p);
    return;
  }
  for (const m of msgs) {
    const item = document.createElement('div');
    item.className = 'adm-item' + (m.hidden ? ' hidden-msg' : '');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = m.name;
    const txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = m.msg;
    const acts = document.createElement('span');
    acts.className = 'acts';
    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.textContent = m.hidden ? 'mostra' : 'nascondi';
    hideBtn.addEventListener('click', () => {
      receiver.hideMessage(m.id);
      const node = ticker.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
      if (node) node.remove();
      renderAdminList(); renderCount();
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = '✕';
    delBtn.title = 'Elimina definitivamente';
    delBtn.addEventListener('click', () => {
      receiver.deleteMessage(m.id);
      const node = ticker.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
      if (node) node.remove();
      renderAdminList(); renderCount();
    });
    acts.append(hideBtn, delBtn);
    item.append(who, txt, acts);
    list.append(item);
  }
}

function renderAdminStats() {
  const s = receiver.state.stats;
  $('#admStats').textContent =
    `ricevuti ${s.received} · mostrati ${s.displayed} · scartati (crypto/freschi/forma) ` +
    `${s.badFormat + s.stale + s.badShape} · filtro ${s.filtered} · rate-limit ${s.ratelimited} · ` +
    `duplicati ${s.dup} · ack ${s.ackSent} (saltati ntfy ${s.ackSkipped || 0}) · hb ${s.hbSent}`;
  renderBudget();
}

/* BUDGET LOOP in tempo reale (1 loop = messaggio che completa il ciclo
   PC→LIM). Barre + avviso sotto il 25% + riserva emergenza ntfy.
   Modello completo: scripts/loop_budget.mjs + REPORT_LOOP_BUDGET.md. */
function renderBudget() {
  const box = $('#admBudget');
  if (!box || typeof receiver.budgetInfo !== 'function') return;
  const b = receiver.budgetInfo();
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rows = [];
  const perTr = Object.entries(b.loopsBy).map(([k, v]) => `${esc(k)}: ${v}`).join(' · ') || '—';
  rows.push(`<div class="budget-row"><b>Loop completati (LIM): ${b.loops}</b> — per trasporto: ${perTr}</div>`);
  if (b.ntfy) {
    const u = b.ntfy;
    const pct = Math.min(100, Math.round((u.dayCount / Math.max(1, u.cap)) * 100));
    const leftFrac = (u.cap - u.dayCount) / Math.max(1, u.cap);
    const leftLoops = Math.max(0, Math.floor(u.cap - u.dayCount - u.reserve));
    const cls = leftFrac < 0.25 ? 'crit' : (leftFrac < 0.5 ? 'warn' : '');
    rows.push(`<div class="budget-row">ntfy oggi: <b>${u.dayCount}/${u.cap}</b> msg
      <div class="budget-bar"><div class="budget-fill ${cls}" style="width:${pct}%"></div></div>
      loop restanti (cap−riserva): ~${leftLoops} · riserva emergenza: ${b.reserveLoops} loop — usabile solo con MQTT giù</div>`);
    if (leftFrac < 0.25) {
      rows.push('<div class="budget-warn">⚠ BUDGET NTFY SOTTO IL 25%: heartbeat allargato a 5 min; i trasporti principali (MQTT) non consumano quota ntfy</div>');
    }
  } else {
    rows.push('<div class="budget-row">ntfy: assente dal config</div>');
  }
  const gPct = Math.min(100, Math.round((b.recentAccepts / Math.max(1, b.globalPerMin)) * 100));
  rows.push(`<div class="budget-row">rate-limit interno: <b>${b.recentAccepts}/${b.globalPerMin}</b> accettati nell'ultimo minuto
    <div class="budget-bar"><div class="budget-fill ${gPct >= 90 ? 'crit' : gPct >= 70 ? 'warn' : ''}" style="width:${gPct}%"></div></div></div>`);
  rows.push(`<div class="budget-note">MQTT: quote dei broker pubblici NON documentate → limite vincolante = quelli interni (globalPerMin). 1 loop = publish→accettato→mostrato→ACK; su ntfy publish-only l\'esito è «inviato, conferma non disponibile» (ACK saltati: ${b.ackSkipped}).</div>`);
  box.innerHTML = rows.join('');
}

$('#admPause').addEventListener('click', () => {
  receiver.setPaused(!receiver.isPaused());
  $('#admPause').textContent = receiver.isPaused() ? 'RIPRENDI INVII' : 'PAUSA INVII';
  renderConn();
});
$('#admClear').addEventListener('click', () => {
  receiver.clearAll();
  $$('.lim-msg', ticker).forEach((n) => n.remove());
  emptyEl.style.display = '';
  renderCount(); renderAdminList();
});
$('#admClose').addEventListener('click', toggleAdmin);
$('#admDiag').addEventListener('click', () => runDiagnostics());

/* --------------------- chiave evento nel pannello admin (PIN) --------------
   Il team può così copiare la chiave / scaricare i .url anche se chiavetta,
   .url e link sono bloccati: nessun tool, nessun privilegio. */
function currentKey() { return readEventKeyFromUrl() || readEventKey() || ''; }
function fillAdminKey() {
  const v = $('#admKeyValue');
  if (!v) return;
  const k = currentKey();
  v.textContent = k || '(chiave assente: apri la LIM con il link #k=… e riprova)';
}
function downloadUrlFile(name, url) {
  /* [InternetShortcut] = file .url nativo Windows: niente admin, niente
     installazione — si copia su Desktop/USB e fa doppio click */
  const blob = new Blob(['[InternetShortcut]\r\nURL=' + url + '\r\n'], { type: 'application/internet-shortcut' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function dirUrl() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }
$('#admKeyCopy')?.addEventListener('click', async () => {
  const k = currentKey();
  if (!k) return;
  try {
    await navigator.clipboard.writeText(k);
    const b = $('#admKeyCopy'); b.textContent = 'COPIATA ✓'; setTimeout(() => { b.textContent = 'COPIA'; }, 1500);
  } catch (_) {
    /* clipboard bloccata (contesto non sicuro): la chiave è già selezionabile
       (user-select: all) → Ctrl+C manuale */
    const b = $('#admKeyCopy'); b.textContent = 'Seleziona e Ctrl+C'; setTimeout(() => { b.textContent = 'COPIA'; }, 2500);
  }
});
$('#admKeyUrlHub')?.addEventListener('click', () => {
  const k = currentKey();
  if (k) downloadUrlFile('apri-hub.url', `${dirUrl()}index.html#k=${k}`);
});
$('#admKeyUrlLim')?.addEventListener('click', () => {
  const k = currentKey();
  if (k) downloadUrlFile('apri-lim.url', `${dirUrl()}lim.html#k=${k}`);
});

/* ------------------------------------------------------------- video / USB -- */
function tryVideo() {
  videoEl.src = cfg.videoSrc;
  videoEl.addEventListener('error', () => {
    placeholderEl.classList.add('show');
    videoEl.style.display = 'none';
  }, { once: true });
  videoEl.play().catch(() => { /* autoplay bloccato: il placeholder resta visibile */ });
}
tryVideo();

function handleVideoFile(file) {
  if (!file || !/video\//.test(file.type)) return;
  const url = URL.createObjectURL(file);
  videoEl.src = url;
  videoEl.style.display = '';
  placeholderEl.classList.remove('show');
  videoEl.play().catch(() => {});
  $('#admVideo').value = '';
}
$('#admVideo').addEventListener('change', (e) => handleVideoFile(e.target.files[0]));
$('#limUsbPick').addEventListener('change', (e) => handleVideoFile(e.target.files[0]));

/* --------------------------------------------- diagnostica (admin, ~5 s) --- */
async function runDiagnostics() {
  const panel = $('#diagPanel');
  panel.classList.add('show');
  panel.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'font-family:var(--px-font);font-size:9px;color:var(--gold);margin-bottom:8px';
  head.textContent = 'TEST RELAY (~5 secondi)';
  panel.append(head);

  const rows = [];
  for (const spec of cfg.transports) {
    const row = document.createElement('div');
    row.className = 'diag-row';
    const light = document.createElement('span'); light.className = 'light';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = spec.label;
    const ms = document.createElement('span'); ms.className = 'ms'; ms.textContent = '…';
    row.append(light, nm, ms);
    panel.append(row);
    rows.push({ spec, row, light, ms });
  }

  const { createTransport } = await import('./lim-transport.js');
  const { deriveEvent, seal, open } = await import('./lim-crypto.js');
  const key = readKeyFromUrl();
  let derived = null;
  try { if (key) derived = await deriveEvent(key); } catch (_) {}

  const TIMEOUT = 5000;
  for (const r of rows) {
    const t0 = performance.now();
    let ok = false, note = '';
    try {
      const res = await Promise.race([
        (async () => {
          const transport = createTransport(r.spec, {
            topicId: derived ? derived.topicId : 'diag-no-key',
            cfg,
            onRaw: () => {},
            onStatus: () => {},
            subscribe: ['in'],   // la diagnostica verifica solo reachability: 1 ascolto, niente affollamento
          });
          /* attendiamo online (max 2.5 s) */
          const tConn = performance.now();
          while (transport.status() !== 'online' && performance.now() - tConn < 2500) {
            await new Promise((s) => setTimeout(s, 120));
          }
          if (transport.status() === 'online') {
            ok = true;
            note = Math.round(performance.now() - t0) + ' ms';
          } else note = 'non raggiungibile';
          transport.close();
        })(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT)),
      ]);
    } catch (_) { note = 'errore di rete'; }
    r.light.parentElement.className = 'diag-row ' + (ok ? 'ok' : 'bad');
    r.ms.textContent = note;
  }

  const tail = document.createElement('div');
  tail.style.cssText = 'font-family:var(--mono-font);font-size:11px;color:var(--muted);margin-top:8px;line-height:1.5';
  tail.textContent = ' verde = relay raggiungibile · rosso = no. Se TUTTO è rosso, la rete della scuola blocca i relay: procedi con il piano B (vedi SETUP_LIM.md).';
  panel.append(tail);
}

/* ------------------------------------------------- video placeholder: cicli */
const chapterCards = $$('#limPlaceholder .ch-card');
let chIdx = 0;
setInterval(() => {
  if (placeholderEl.classList.contains('show') === false && videoEl.style.display !== 'none') return;
  chapterCards.forEach((c, i) => c.classList.toggle('live', i === chIdx));
  chIdx = (chIdx + 1) % 3;
}, 2600);

/* ------------------------------------------------------------ wake lock ----
   Schermo acceso SOLO da pagina (i PC scuola sono account studente: niente
   impostazioni di alimentazione, niente installazioni):
     1. Wake Lock API (Chrome/Edge/Firefox recenti, secure context);
     2. fallback «NoSleep»: video muto in loop (assets/lim/nosleep.mp4, ~3 KB,
        vendorizzato nel repo — la chiavetta USB può essere bloccata): un
        video in riproduzione tiene lo schermo acceso senza toccare nulla di
        sistema. Il video LIM invece resta assets/lim/video.mp4 nel repo. */
let nosleepEl = null;
let visListenerAdded = false;
function nosleepFallback() {
  if (nosleepEl) return;
  nosleepEl = document.createElement('video');
  nosleepEl.src = 'assets/lim/nosleep.mp4';
  nosleepEl.muted = true;
  nosleepEl.loop = true;
  nosleepEl.setAttribute('playsinline', '');
  nosleepEl.setAttribute('aria-hidden', 'true');
  nosleepEl.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.append(nosleepEl);
  nosleepEl.play().catch(() => { /* autoplay bloccato: riprova alla 1ª interazione */ });
}
async function keepAwake() {
  if ('wakeLock' in navigator) {
    try {
      await navigator.wakeLock.request('screen');
      if (!visListenerAdded) {
        visListenerAdded = true;
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') keepAwake();
        });
      }
      return;                                   // Wake Lock ok: niente video
    } catch (_) { /* negato/non supportato → fallback video */ }
  }
  nosleepFallback();
}
keepAwake();
/* autoplay bloccato: al primo click/tasto il video NoSleep riparte */
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => {
  if (nosleepEl && nosleepEl.paused) nosleepEl.play().catch(() => {});
}, { once: true, passive: true }));

/* ----------------------------------------------------- cursore idle 3 s ---- */
let idleTimer = null;
function pokeCursor() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
}
['mousemove', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, pokeCursor, { passive: true }));
pokeCursor();

/* --------------------------------------------- ESC chiude admin; tripla click */
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#limAdmin').classList.contains('open')) toggleAdmin();
});

/* hook di test: SOLO con ?debug=1 */
if (window.limDebugEnabled && window.limDebugEnabled()) window.__LIM = {
  receiver,
  toggleAdmin,
  runDiagnostics,
  queueMessage,
};