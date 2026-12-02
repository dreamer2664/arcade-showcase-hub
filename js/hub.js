/* ============================================================================
   HUB OPEN DAY · LICEO CASARDI — applicazione principale
   ----------------------------------------------------------------------------
   · Vetrina a card (7 station) generata da projects.config.js
   · Stage full-screen con barra superiore fissa: Torna / Crediti / Comandi /
     Ricomincia / Schermo Intero
   · iframe pulito per html/zip, viewer 3D dedicato per glb, anteprima curata
     per i placeholder
   · Focus tastiera sempre sull'iframe; distruzione completa allo stage close
     (about:blank + rimozione DOM) → zero audio fantasma, zero leak WebGL
   · Crediti con avatar: se js/avatars.generated.js contiene l'id, mostra la
     foto reale; altrimenti badge circolare placeholder (mai 404, mai buchi)
   · Deep-link: #/p/<id> apre la station (usato anche dai test automatici)
   ========================================================================== */

import { AUTHORS, PROJECTS, HUB_SETTINGS } from '../projects.config.js';

/* ---------------------------------------------------------------- stato -- */
const state = {
  view: 'home',            // 'home' | 'stage'
  projectId: null,
  iframe: null,            // iframe corrente
  iframeToken: 0,
  viewerApi: null,
  lastCardEl: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ------------------------------------------------------- avatar & crediti -- */
function avatarHTML(authorId, { large = false } = {}) {
  if (!authorId) return '';
  const a = AUTHORS[authorId];
  if (!a) return '';
  const real = (window.HUB_AVATARS || {})[authorId];
  const cls = `avatar ${large ? 'lg' : ''} ${real ? 'real' : 'ph'}`;
  const initial = a.name.trim().charAt(0).toUpperCase();
  const inner = real
    ? `<img src="${real}" alt="Foto di ${a.name}" width="${large ? 44 : 24}" height="${large ? 44 : 24}">`
    : initial;
  return `<span class="${cls}" style="--acc:${a.accent}" title="${a.name}">${inner}</span>`;
}

function authorChipHTML(authorId, { large = false } = {}) {
  if (!authorId) return '';                     // badge omesso con eleganza
  const a = AUTHORS[authorId];
  if (!a) return '';
  return `<span class="author-chip">${avatarHTML(authorId, { large })}<span class="who">di <b>${a.name}</b></span></span>`;
}

/* ------------------------------------------------------------- home grid -- */
function renderHome() {
  const grid = $('#cardGrid');
  grid.innerHTML = '';
  const ready = PROJECTS.filter((p) => p.type !== 'placeholder').length;
  const soon = PROJECTS.length - ready;
  $('#chipReady').innerHTML = `<b>${ready}</b> STAZIONI PRONTE`;
  $('#chipSoon').innerHTML = `<b>${soon}</b> IN ARRIVO`;
  $('#gridHint').textContent = `SCEGLI LA TUA STAZIONE · ${ready} PRONTE · ${soon} IN ARRIVO`;
  $('#footSchool').textContent = `${HUB_SETTINGS.school} · ${HUB_SETTINGS.city} — ${HUB_SETTINGS.eventName}`;

  for (const p of PROJECTS) {
    const isPh = p.type === 'placeholder';
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `card${isPh ? ' placeholder' : ''}`;
    card.dataset.id = p.id;
    card.setAttribute('aria-label', `${isPh ? 'Anteprima' : 'Apri'} ${p.title}${p.authorId ? ` — di ${AUTHORS[p.authorId].name}` : ''}`);

    const thumbSrc = isPh ? p.art : p.thumbnail;
    card.innerHTML = `
      <span class="card-thumb">
        <img src="${thumbSrc}" alt="" draggable="false">
        <span class="badge-tag${isPh ? ' soon' : ''}">${p.tag}</span>
        ${p.featured && !isPh ? '<span class="badge-featured">★ IN EVIDENZA</span>' : ''}
      </span>
      <span class="card-body">
        <span class="card-title">${p.title}</span>
        ${p.subtitle ? `<span class="card-sub">${p.subtitle}</span>` : ''}
        <span class="card-desc">${p.description}</span>
        <span class="card-foot">${authorChipHTML(p.authorId)}</span>
      </span>`;

    // se la thumbnail mancasse (mai dovuto: sync_hub valida), fallback curato
    const img = $('img', card);
    img.addEventListener('error', () => {
      const fb = document.createElement('span');
      fb.className = 'thumb-fallback';
      fb.textContent = isPh ? 'IN ARRIVO' : 'ANTEPRIMA NON DISPONIBILE';
      img.replaceWith(fb);
    }, { once: true });

    card.addEventListener('click', () => openProject(p.id, { pushHash: true }));
    grid.appendChild(card);
  }
}

/* ------------------------------------------------------------------ stage -- */
function topbarRefs() {
  return {
    back: $('#btnBack'), title: $('#stageTitle'), credit: $('#stageCredit'),
    cmd: $('#btnCmd'), cmdPopover: $('#cmdPopover'), cmdBody: $('#cmdBody'),
    restart: $('#btnRestart'), fs: $('#btnFs'),
  };
}

function ensureStage() {
  const stage = $('#stage');
  stage.classList.add('open');
  document.body.classList.add('stage-open');
  state.view = 'stage';
  return stage;
}

function clearStageBody(keep = null) {
  const body = $('#stageBody');
  if (state.loadIv) { clearInterval(state.loadIv); state.loadIv = null; }
  // distruzione iframe: about:blank + rimozione DOM → ferma audio/rAF/WebGL
  if (state.iframe) {
    const f = state.iframe;
    state.iframeToken++;
    try { f.src = 'about:blank'; } catch (_) {}
    f.remove();
    state.iframe = null;
  }
  if (state.viewerApi) {
    try { state.viewerApi.dispose(); } catch (_) {}
    state.viewerApi = null;
  }
  $$('#stageBody > *', body).forEach((el) => { if (el !== keep) el.remove(); });
}

function openProject(id, { pushHash = true } = {}) {
  const p = PROJECTS.find((x) => x.id === id);
  if (!p) return;
  state.projectId = id;
  state.lastCardEl = $(`.card[data-id="${id}"]`);
  const stage = ensureStage();
  const tb = topbarRefs();

  tb.title.textContent = p.title;
  tb.credit.innerHTML = authorChipHTML(p.authorId);
  tb.credit.style.display = p.authorId ? '' : 'none';
  closeCmdPopover();

  clearStageBody();

  if (p.type === 'placeholder') {
    renderPlaceholderStage(p);
  } else if (p.type === 'glb') {
    renderViewerStage(p);
  } else {
    renderIframeStage(p);
  }

  if (pushHash && location.hash !== `#/p/${id}`) {
    suppressHash = true;
    location.hash = `#/p/${id}`;
  }
  // focus: la tastiera controlla subito il progetto
  requestAnimationFrame(() => focusActiveProject());
}

function focusActiveProject() {
  if (state.iframe) {
    try { state.iframe.focus(); state.iframe.contentWindow && state.iframe.contentWindow.focus(); } catch (_) {}
  } else if (state.viewerApi) {
    try { $('#viewerWrap canvas')?.focus(); } catch (_) {}
  }
}

/* ---- iframe (html / zip) ---- */
function renderIframeStage(p) {
  const body = $('#stageBody');
  const loading = document.createElement('div');
  loading.className = 'stage-loading';
  loading.innerHTML = `<span class="lbl">CARICAMENTO STATION…</span><span class="pxbar"><span class="fill" id="stageBar"></span></span>`;
  body.appendChild(loading);
  // barra finta morbida: il load reale è veloce in locale
  let pct = 8;
  const bar = loading.querySelector('#stageBar');
  const iv = setInterval(() => { pct = Math.min(88, pct + 9 + Math.random() * 12); bar.style.width = pct + '%'; }, 180);
  state.loadIv = iv;   // tracciato per clearStageBody (niente intervalli orfani)

  const f = document.createElement('iframe');
  f.title = p.title;
  f.allow = 'fullscreen; autoplay; clipboard-write';
  f.setAttribute('allowfullscreen', '');
  f.tabIndex = -1;
  const token = ++state.iframeToken;
  state.iframe = f;

  f.addEventListener('load', () => {
    if (token !== state.iframeToken || state.iframe !== f) return; // teardown guard
    clearInterval(iv);
    bar.style.width = '100%';
    setTimeout(() => loading.classList.add('hidden'), 120);
    setTimeout(() => { loading.remove(); }, 600);
    focusActiveProject();
  });
  f.src = p.path;
  body.insertBefore(f, loading);
}

/* ---- viewer 3D (glb) ---- */
let viewerMountToken = 0;
async function renderViewerStage(p) {
  const body = $('#stageBody');
  const myToken = ++viewerMountToken;
  const wrap = document.createElement('div');
  wrap.className = 'viewer-wrap';
  wrap.id = 'viewerWrap';
  wrap.innerHTML = `
    <div class="viewer-loading" id="viewerLoading">
      <span class="lbl">CARICAMENTO MODELLO 3D…</span>
      <span class="pxbar"><span class="fill" id="viewerBar"></span></span>
      <span class="pct" id="viewerPct">avvio…</span>
    </div>
    <div class="viewer-error" id="viewerError">
      <span class="lbl" style="font-family:var(--px-font);font-size:10px;color:#ff9d9d">IMPOSSIBILE CARICARE IL MODELLO</span>
      <span class="msg" id="viewerErrMsg"></span>
      <button class="tb-btn primary" id="viewerRetry">↻ RIPROVA</button>
    </div>`;
  body.appendChild(wrap);

  const loadingEl = $('#viewerLoading', wrap);
  const barEl = $('#viewerBar', wrap);
  const pctEl = $('#viewerPct', wrap);
  const errEl = $('#viewerError', wrap);
  const errMsg = $('#viewerErrMsg', wrap);

  const fail = (msg) => {
    loadingEl.classList.add('hidden');
    errMsg.textContent = msg + ' — verifica che il file .glb esista in projects/models/ (vedi PIPELINE_AGGIORNAMENTO.md).';
    errEl.classList.add('show');
  };
  $('#viewerRetry', wrap).addEventListener('click', () => {
    errEl.classList.remove('show');
    loadingEl.classList.remove('hidden');
    bootViewer();
  });

  async function bootViewer() {
    try {
      const mod = await import('./glb-viewer.js');
      const api = await mod.mountViewer(wrap, {
        url: p.path,
        onProgress: (v) => {
          if (v >= 0) { barEl.style.width = v + '%'; pctEl.textContent = v + '%'; }
          else { barEl.style.width = '70%'; pctEl.textContent = 'decodifica…'; }
        },
        onError: fail,
      });
      // race-guard: stage chiuso/stazione cambiata/interni rimossi dal DOM
      if (myToken !== viewerMountToken || state.projectId !== p.id || !wrap.isConnected) { api.dispose(); return; }
      state.viewerApi = api;
      loadingEl.classList.add('hidden');
      buildViewerToolbar(wrap, api, p);
    } catch (err) {
      if (!errEl.classList.contains('show')) fail(err && err.message ? err.message : String(err));
    }
  }
  bootViewer();
}

function buildViewerToolbar(wrap, api, p) {
  const hint = document.createElement('div');
  hint.className = 'viewer-hint';
  hint.textContent = 'Trascina per ruotare · Rotella per lo zoom · Tasto destro per spostare';
  wrap.appendChild(hint);
  setTimeout(() => hint.classList.add('faded'), 5200);

  const stats = api.loadInfo || {};
  const st = document.createElement('div');
  st.className = 'viewer-stats';
  st.innerHTML = `${p.path.split('/').pop()}<br>${stats.meshes != null ? stats.meshes + ' mesh' : ''}${stats.materials != null ? ' · ' + stats.materials + ' materiali' : ''}${stats.animations ? ' · ' + stats.animations + ' animazioni' : ''}`;
  wrap.appendChild(st);

  const bar = document.createElement('div');
  bar.className = 'viewer-toolbar';
  const mk = (label, title, onClick, on = false) => {
    const b = document.createElement('button');
    b.className = 'vt-btn' + (on ? ' on' : '');
    b.type = 'button';
    b.title = title;
    b.innerHTML = label;
    b.addEventListener('click', () => onClick(b));
    return b;
  };
  const sep = () => { const s = document.createElement('span'); s.className = 'vt-sep'; return s; };

  const rotBtn = mk('⟳ AUTO-ROT.', 'Pausa/riprendi la rotazione automatica', (b) => {
    const on = !api.autoRotate;
    api.setAutoRotate(on);
    b.classList.toggle('on', on);
  }, true);

  const resetBtn = mk('⌖ RESET VISTA', 'Torna all\u2019inquadratura iniziale', () => api.resetView());

  const bgBtn = mk('☾ SFONDO', 'Alterna sfondo scuro/chiaro', (b) => {
    const dark = api.toggleBackground();
    b.innerHTML = dark ? '☾ SFONDO' : '☀ SFONDO';
  });

  bar.append(rotBtn, sep(), resetBtn, sep(), bgBtn);

  if (stats.animations) {
    let playing = true;
    const animBtn = mk('⏸ ANIMAZIONI', 'Play/Pause animazioni del modello', (b) => {
      playing = !playing;
      // il viewer espone l'azione via loadInfo; usiamo un hook leggero:
      const cv = wrap.querySelector('canvas');
      cv.dispatchEvent(new CustomEvent(playing ? 'viewer:play' : 'viewer:pause'));
      b.innerHTML = playing ? '⏸ ANIMAZIONI' : '▶ ANIMAZIONI';
    });
    bar.append(sep(), animBtn);
  }
  wrap.appendChild(bar);
}

/* ---- placeholder (station in arrivo) ---- */
function renderPlaceholderStage(p) {
  const body = $('#stageBody');
  const ph = document.createElement('div');
  ph.className = 'ph-stage';
  ph.innerHTML = `
    <div class="ph-panel">
      <div class="art"><img src="${p.art}" alt="Grafica della station ${p.title}"></div>
      <span class="soon">◆ STATION IN PREPARAZIONE ◆</span>
      <h2>${p.title}</h2>
      <div class="row">${authorChipHTML(p.authorId, { large: true })}</div>
      <p class="teaser">${p.teaser || p.description}</p>
      <button class="tb-btn primary" id="phBack">← TORNA ALL\u2019HUB</button>
    </div>`;
  body.appendChild(ph);
  $('#phBack', ph).addEventListener('click', closeStage);
  const img = ph.querySelector('.art img');
  img.addEventListener('error', () => { img.parentElement.innerHTML = '<div class="thumb-fallback" style="aspect-ratio:16/10">GRAFICA IN ARRIVO</div>'; }, { once: true });
}

/* ---- chiusura stage: distruzione completa ---- */
function closeStage() {
  clearStageBody();
  const stage = $('#stage');
  stage.classList.remove('open');
  document.body.classList.remove('stage-open');
  state.view = 'home';
  state.projectId = null;
  closeCmdPopover();
  if (location.hash) { suppressHash = true; location.hash = ''; }
  if (state.lastCardEl) state.lastCardEl.focus({ preventScroll: true });
}

/* ------------------------------------------------------- popover comandi -- */
function buildCmdPopover(p) {
  const body = $('#cmdBody');
  body.innerHTML = '';
  const list = (p.controls || []).filter(Boolean);
  if (!list.length) {
    body.innerHTML = `<p class="popover-note">Comandi in arrivo: questa station è in preparazione. Quando il gioco sarà attivo, qui troverai i tasti reali estratti dal suo codice.</p>`;
    return;
  }
  let lastGroup = null;
  for (const c of list) {
    if (c.group && c.group !== lastGroup) {
      lastGroup = c.group;
      const t = document.createElement('div');
      t.className = 'cmd-group-title';
      t.textContent = c.group.toUpperCase();
      body.appendChild(t);
    } else if (!c.group) lastGroup = null;
    const row = document.createElement('div');
    row.className = 'cmd-row';
    const keys = (Array.isArray(c.keys) ? c.keys : [c.keys])
      .map((k) => `<kbd>${String(k).replace(/</g, '&lt;')}</kbd>`).join('');
    row.innerHTML = `<span class="cmd-keys">${keys}</span><span class="cmd-action">${c.action}</span>`;
    body.appendChild(row);
  }
}
function toggleCmdPopover(force) {
  const pop = $('#cmdPopover');
  const open = force != null ? force : !pop.classList.contains('open');
  if (open) {
    const p = PROJECTS.find((x) => x.id === state.projectId);
    if (p) buildCmdPopover(p);
  }
  pop.classList.toggle('open', open);
  $('#btnCmd').setAttribute('aria-expanded', String(open));
}
function closeCmdPopover() { toggleCmdPopover(false); }

/* ------------------------------------------------------------------ toast -- */
let toastTimer = null;
function toast(msg, gold = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('gold', gold);
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
}

/* ------------------------------------------------------------- topbar actions */
function bindTopbar() {
  const tb = topbarRefs();
  tb.back.addEventListener('click', closeStage);

  tb.cmd.addEventListener('click', (e) => { e.stopPropagation(); toggleCmdPopover(); });
  $('.x', tb.cmdPopover).addEventListener('click', closeCmdPopover);
  document.addEventListener('mousedown', (e) => {
    const pop = tb.cmdPopover;
    if (!pop.classList.contains('open')) return;
    if (!pop.contains(e.target) && !tb.cmd.contains(e.target)) closeCmdPopover();
  });

  tb.restart.addEventListener('click', () => {
    const p = PROJECTS.find((x) => x.id === state.projectId);
    if (!p) return;
    if (p.type === 'placeholder') { toast('STATION IN ARRIVO ◆', true); return; }
    if (state.iframe) {
      try {
        state.iframe.contentWindow.location.reload();
      } catch (_) {
        const src = state.iframe.src;
        state.iframe.src = 'about:blank';
        requestAnimationFrame(() => { state.iframe.src = src; });
      }
      toast('RICOMINCIAMO ▶');
    } else if (state.viewerApi) {
      toast('MODELLO RIAVVIATO ▶');
      state.viewerApi.restart();
    }
  });

  tb.fs.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    tb.fs.innerHTML = on ? '<span class="ico">❐</span><span class="lbl">RIDUCI</span>' : '<span class="ico">⛶</span><span class="lbl">SCHERMO INTERO</span>';
  });
}
async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (_) {
    toast('USA F11 PER LO SCHERMO INTERO', true);
  }
}

/* ------------------------------------------------------------------- LIM ---
   Modulo "Scrivi sulla LIM" caricato ON DEMAND (import dinamico): l'hub resta
   identico e leggero. Il pannello si apre solo al click / deep-link #lim;
   le connessioni ai relay vivono dentro lim-hub.js e si aprono solo lì.   */
let limBootPromise = null;
function bootLim() {
  if (!limBootPromise) {
    limBootPromise = import('./lim/lim-hub.js')
      .then((m) => {
        m.initLimHub();                       // inject del bottone + pulizia #k=…
        // deep-link #lim (es. test automatici): apri il pannello
        if (location.hash === '#lim') m.openPanel();
        return m;
      })
      .catch((e) => { limBootPromise = null; return { error: e }; });
  }
  return limBootPromise;
}
window.__bootLim = bootLim;

/* ---------------------------------------------------------------- routing -- */
let suppressHash = false;
window.addEventListener('hashchange', () => {
  if (suppressHash) { suppressHash = false; return; }
  const m = location.hash.match(/^#\/p\/([\w-]+)$/);
  if (m) { openProject(m[1], { pushHash: false }); return; }
  // #lim è un deep-link del modulo LIM: lo gestisce lim-hub.js (hashchange),
  // l'hub qui non lo interpreta → non chiude lo stage e non fa nient'altro.
  if (state.view === 'stage') closeStage();
});

/* ------------------------------------------------------------- tastiera -- */
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('#cmdPopover').classList.contains('open')) { closeCmdPopover(); e.preventDefault(); }
    // nel palco, ESC appartiene al gioco/progetto: non force-quit
    return;
  }
  // la pagina padre non deve MAI scrollare con la tastiera
  if ([' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) {
    if (document.activeElement === document.body) e.preventDefault();
  }
});

/* ------------------------------------------------------------------ avvio -- */
function boot() {
  renderHome();
  bindTopbar();
  // click sul palco → ri-focalizza sempre il progetto attivo (delegato, una sola volta)
  $('#stageBody').addEventListener('mousedown', () => { if (state.view === 'stage') focusActiveProject(); });
  // deep-link iniziale (test automatici / segnalibri)
  const m = location.hash.match(/^#\/p\/([\w-]+)$/);
  if (m) openProject(m[1], { pushHash: false });
  // LIM: bottone + eventuale deep-link #lim (nessun caricamento di rete oltre ai moduli locali)
  bootLim();
  // API di test
  window.__HUB = {
    state,
    openProject: (id) => openProject(id, { pushHash: true }),
    closeStage,
    toggleCmd: (f) => toggleCmdPopover(f),
    PROJECTS, AUTHORS,
  };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();