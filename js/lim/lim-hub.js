/* ============================================================================
   LIM · MODULO HUB (js/lim/lim-hub.js)
   ----------------------------------------------------------------------------
   La scheda "SCRIVI SULLA LIM": bottone in header + pannello NES.

   · Il modulo si carica ON DEMAND: hub.js lo importa solo al primo click
     (l'hub resta funzionante offline come prima; test_hub non vede niente
     finché nessuno apre il pannello).
   · Le connessioni ai relay si aprono SOLO con il pannello aperto e si
     chiudono alla chiusura (requisito: nessuna connessione passiva).
   · Cooldown per PC (30 s) con countdown visibile; LIM non raggiungibile →
     invio bloccato con spiegazione chiara (mai un errore tecnico nudo).
   · Tutto via textContent; l'utente non vede mai il testo altrui, solo l'esito.
   · API di test: window.__LIM = { client, open(), close(), isOpen(), send() }
   ========================================================================== */

import { analyze } from './lim-filter.js';
import { createLimClient, readEventKey, readEventKeyFromUrl, getClientId, LS_LAST_SENT, LS_EVENT_KEY } from './lim-client.js';
import { createTransport } from './lim-transport.js';
import { deriveEvent, seal, open } from './lim-crypto.js';
/* config unica: lim.config.js è uno script classico → window.getConfig */
const getConfig = () => window.getConfig();

const cfg = getConfig();
const L = cfg.limits;

const state = {
  built: false,        // pannello mai costruito → zero DOM extra all'avvio
  open: false,
  client: null,
  cooldownTimer: null,
  cdIv: null,
  sending: false,
};

const $ = (sel, root = document) => root.querySelector(sel);

/* ---------------------------------------------------------------Cooldown -- */
function cooldownLeftMs() {
  try {
    const last = parseInt(localStorage.getItem(LS_LAST_SENT) || '0', 10);
    return Math.max(0, last + L.cooldownMs - Date.now());
  } catch (_) { return 0; }
}
function stampCooldown() {
  try { localStorage.setItem(LS_LAST_SENT, String(Date.now())); } catch (_) {}
}

/* ------------------------------------------------------------- UI helpers -- */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function renderStatus() {
  const s = $('#limStatus');
  const txt = $('#limStatusTxt');
  if (!s || !txt) return;                 // pannello non ancora costruito: niente da fare
  const c = state.client;
  s.classList.remove('online', 'offline', 'paused');
  const keyBoxEl = $('#limKeyBox');
  if (!c || !c.keyPresent) {
    txt.textContent = 'Chiave evento mancante: incollala nel campo qui sotto, oppure chiedi al team il link con #k=…';
    s.classList.add('offline');
    if (keyBoxEl) keyBoxEl.style.display = '';
    return;
  }
  if (keyBoxEl) keyBoxEl.style.display = 'none';
  if (c.isPaused()) {
    txt.textContent = 'La LIM è in pausa: gli invii riprenderanno tra poco.';
    s.classList.add('paused');
  } else if (c.limState() === 'online') {
    txt.textContent = 'LIM collegata — puoi scrivere!';
    s.classList.add('online');
  } else if (c.limState() === 'unknown') {
    txt.textContent = 'Trasporto ntfy attivo: invio SENZA conferma (quel relay non permette l\u2019ACK).';
    s.classList.add('paused');
  } else {
    txt.textContent = 'LIM non raggiungibile in questo momento… riprova fra qualche secondo.';
    s.classList.add('offline');
  }
  updateSendEnabled();
}

function canSendNow() {
  const c = state.client;
  return !!c && !!c.keyPresent && c.limState() !== 'offline' && !c.isPaused() && !state.sending && cooldownLeftMs() === 0;
}
function updateSendEnabled() {
  const btn = $('#limSend');
  if (!btn) return;
  btn.disabled = !canSendNow();
}

function startCountdown() {
  stopCountdown();
  const btn = $('#limSend');
  const tick = () => {
    const left = cooldownLeftMs();
    if (left <= 0) {
      stopCountdown();
      btn.textContent = 'SCRIVIAMO INSIEME ▶';
      updateSendEnabled();
      return;
    }
    const s = Math.ceil(left / 1000);
    btn.innerHTML = '';
    btn.append('ATTENDI ');
    const cd = el('span', 'cd', String(s) + ' s');
    btn.append(cd);
  };
  tick();
  state.cdIv = setInterval(tick, 500);
}
function stopCountdown() {
  if (state.cdIv) { clearInterval(state.cdIv); state.cdIv = null; }
}

function setResult(kind, text) {
  const r = $('#limResult');
  r.className = 'lim-result' + (kind ? ' ' + kind : '');
  r.textContent = text || '';
}

/* --------------------------------------------------------------- il pannello */
function build() {
  if (state.built) return;
  state.built = true;

  /* overlay */
  const overlay = el('div', 'lim-overlay');
  overlay.id = 'limOverlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Scrivi sulla LIM');

  const panel = el('div', 'lim-panel');

  const head = el('div', 'lim-head');
  head.append(el('h2', null, '◆ SCRIVI SULLA LIM'));
  const x = el('button', 'lim-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Chiudi');
  x.addEventListener('click', closePanel);
  head.append(x);
  panel.append(head);

  const status = el('div', 'lim-status');
  status.id = 'limStatus';
  status.append(el('span', 'dot'));
  const stTxt = el('span', null, '');
  stTxt.id = 'limStatusTxt';
  status.append(stTxt);
  panel.append(status);

  /* chiave evento MANUALE (admin-free): se #k= e localStorage sono vuoti
     (profilo browser azzerato, .url bloccati, chiavetta non lettingibile)
     il team può incollare la chiave qui: 22 caratteri, spazi e trattini
     lunghi (– —) vengono normalizzati. Nessun tool, nessun privilegio. */
  const keyBox = el('div', 'lim-keybox');
  keyBox.id = 'limKeyBox';
  keyBox.append(el('div', 'lim-keybox-title', '⚿ CHIAVE EVENTO MANCANTE'));
  keyBox.append(el('div', 'lim-keybox-help',
    'Chiedi al team il link con #k=… oppure incolla qui la chiave (22 caratteri). ' +
    'Spazi e trattini lunghi vengono ignorati. La chiave resta su questo PC (localStorage).'));
  const inKey = document.createElement('input');
  inKey.id = 'limKeyInput';
  inKey.type = 'text';
  inKey.autocomplete = 'off';
  inKey.spellcheck = false;
  inKey.placeholder = 'es. ESEMPIO000000000000000';  /* esempio FINTO 22 char — mai la chiave reale */
  inKey.addEventListener('keydown', (e) => { if (e.key === 'Enter') useManualKey(); });
  const goKey = el('button', 'lim-keybox-go', 'USA QUESTA CHIAVE');
  goKey.id = 'limKeyUse';
  goKey.type = 'button';
  goKey.addEventListener('click', useManualKey);
  const keyErr = el('div', 'lim-keybox-err');
  keyErr.id = 'limKeyErr';
  keyBox.append(inKey, goKey, keyErr);
  panel.append(keyBox);

  /* nome */
  const fName = el('div', 'lim-field');
  const labName = el('label');
  labName.htmlFor = 'limName';
  labName.append(el('span', null, 'NOME O NICKNAME'));
  const cName = el('span', 'count', `0/${L.nameMax}`);
  cName.id = 'limNameCount';
  labName.append(cName);
  const inName = document.createElement('input');
  inName.id = 'limName';
  inName.type = 'text';
  inName.maxLength = L.nameMax;
  inName.autocomplete = 'off';
  inName.spellcheck = false;
  inName.placeholder = 'es. Luna';
  fName.append(labName, inName);
  panel.append(fName);

  /* messaggio */
  const fMsg = el('div', 'lim-field');
  const labMsg = el('label');
  labMsg.htmlFor = 'limMsg';
  labMsg.append(el('span', null, 'MESSAGGIO BREVE'));
  const cMsg = el('span', 'count', `0/${L.msgMax}`);
  cMsg.id = 'limMsgCount';
  labMsg.append(cMsg);
  const ta = document.createElement('textarea');
  ta.id = 'limMsg';
  ta.maxLength = L.msgMax;
  ta.placeholder = 'es. Auguri ai diplomati!';
  fMsg.append(labMsg, ta);
  panel.append(fMsg);

  /* avviso privacy */
  panel.append(el('div', 'lim-warn',
    'Usa solo il tuo nome o nickname: niente cognomi, indirizzi, numeri di telefono o altri dati personali. Il messaggio finisce sulla LIM della scuola e viene controllato da un moderatore.'));

  /* invio */
  const btn = el('button', 'lim-send', 'SCRIVIAMO INSIEME ▶');
  btn.type = 'button';
  btn.id = 'limSend';
  btn.addEventListener('click', send);
  panel.append(btn);

  const netBtn = el('button', 'lim-nettest', 'TEST RETE');
  netBtn.type = 'button';
  netBtn.id = 'limNetTest';
  netBtn.title = 'Verifica ogni trasporto fino alla LIM (latenza + semaforo) prima dell evento';
  netBtn.addEventListener('click', runNetTest);
  panel.append(netBtn);
  const netPanel = el('div', 'lim-netpanel');
  netPanel.id = 'limNetPanel';
  panel.append(netPanel);

  const res = el('div', 'lim-result');
  res.id = 'limResult';
  panel.append(res);

  panel.append(el('div', 'lim-foot-note',
    'Un messaggio ogni 30 secondi · resta pulito, resta gentile ◆'));

  overlay.append(panel);
  document.body.append(overlay);

  /* interazioni */
  inName.addEventListener('input', () => { cName.textContent = `${inName.value.length}/${L.nameMax}`; cName.classList.remove('over'); });
  ta.addEventListener('input', () => { cMsg.textContent = `${ta.value.length}/${L.msgMax}`; cMsg.classList.toggle('over', ta.value.length >= L.msgMax); });
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closePanel(); });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePanel(); e.stopPropagation(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { send(); e.preventDefault(); }
    // trap di focus leggera nel pannello
    if (e.key === 'Tab') {
      const focusables = [...panel.querySelectorAll('button, input, textarea')].filter((n) => !n.disabled);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    }
  });
}

/* ---------------------------------------------------------------- apertura */
async function openPanel() {
  build();
  if (state.open) return;
  state.open = true;
  $('#limOverlay').classList.add('open');
  setResult('', '');
  /* WebCrypto serve per cifrare: manca su http non-localhost e su browser
     vecchi → errore chiaro invece di un fallimento muto */
  if (!(window.crypto && window.crypto.subtle)) {
    setResult('err', 'WebCrypto non disponibile in questo browser/contesto: usa Chrome o Edge recenti, su https:// o su localhost.');
    return;
  }

  await initClient();
  renderStatus();
  updateSendEnabled();
  if (cooldownLeftMs() > 0) startCountdown(); else updateSendEnabled();
  $('#limName')?.focus();
}

/* (ri)crea il client con la chiave disponibile: URL (#k=…) → localStorage
   (anche da inserimento manuale). Le connessioni si aprono solo qui. */
async function initClient() {
  if (state.client && state.client.keyPresent) return;
  if (state.client) { try { state.client.close(); } catch (_) {} state.client = null; }
  const key = readEventKeyFromUrl() || readEventKey();
  state.client = await createLimClient({
    cfg,
    keyB64: key || undefined,
    onHb: renderStatus,
    onStatus: renderStatus,
  });
  /* connessione immediata: lo stato "LIM collegata" dipende dal primo
     heartbeat, che arriva solo se il trasporto è aperto */
  try { await state.client.connect(); } catch (_) {}
}

/* normalizza una chiave incollata: spazi fuori, trattini lunghi → '-',
   esattamente 22 caratteri b64url [A-Za-z0-9_-] */
function normalizeKey(raw) {
  return String(raw || '')
    .replace(/[\u00a0\u2000-\u200b\ufeff]/g, '')          // spazi Unicode/BOM
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63]/g, '-')  // trattini lunghi → '-'
    .replace(/\s+/g, '')
    .trim();
}
const KEY_RE = /^[A-Za-z0-9_-]{22}$/;

async function useManualKey() {
  const raw = $('#limKeyInput')?.value || '';
  const key = normalizeKey(raw);
  const err = $('#limKeyErr');
  if (!KEY_RE.test(key)) {
    if (err) err.textContent = 'Chiave non valida: servono esattamente 22 caratteri (lettere, numeri, - e _). Controlla di aver copiato TUTTA la chiave.';
    return;
  }
  try { localStorage.setItem(LS_EVENT_KEY, key); } catch (_) {
    if (err) err.textContent = 'Questo browser non conserva la chiave (storage bloccato): ricopia il link completo con #k=… ad ogni apertura.';
    return;
  }
  if (err) err.textContent = '';
  const inp = $('#limKeyInput'); if (inp) inp.value = '';
  setResult('ok', 'Chiave evento salvata su questo PC. Ora puoi scrivere sulla LIM.');
  await initClient();
  renderStatus();
  updateSendEnabled();
}

function closePanel() {
  if (!state.open) return;
  state.open = false;
  $('#limOverlay')?.classList.remove('open');
  stopCountdown();
  if (state.client) { try { state.client.close(); } catch (_) {} state.client = null; }
  window.__LIM_OPEN = false;
}

/* ------------------------------------------------------------------- invio */
async function send() {
  if (state.sending) return;
  const name = ($('#limName')?.value || '').trim();
  const msg = ($('#limMsg')?.value || '').trim();
  const c = state.client;

  /* validazione lato client: la LIM ri-controlla comunque (è l'autorità) */
  const v = analyze({ name, msg }, {
    limits: { nameMax: L.nameMax, msgMax: L.msgMax },
    extraBad: cfg.filter?.extraBad, extraGood: cfg.filter?.extraGood,
  });
  if (!v.ok) { setResult('err', v.text); return; }

  if (!c || !c.keyPresent) { setResult('err', 'Chiave evento mancante: incollala nel campo "CHIAVE EVENTO" qui sopra, oppure chiedi il link con #k=… al team.'); return; }
  if (c.isPaused()) { setResult('err', 'La LIM è in pausa: riprova più tardi.'); return; }
  if (c.limState() === 'offline') { setResult('err', 'LIM non raggiungibile: la LIM deve essere accesa e collegata alla rete.'); return; }
  const left = cooldownLeftMs();
  if (left > 0) { setResult('err', `Ogni 30 secondi: attendi ancora ${Math.ceil(left / 1000)} s.`); startCountdown(); return; }

  state.sending = true;
  updateSendEnabled();
  setResult('spin', 'Invio in corso…');

  const res = await c.publishMessage({ name: v.name, msg: v.msg, clientId: getClientId() });
  state.sending = false;

  if (res.ok && res.confirmed === false) {
    stampCooldown();
    setResult('ok', 'Inviato al relay: conferma non disponibile (modalità ntfy). Se compare sulla LIM, è arrivato.');
    startCountdown();
    const ta = $('#limMsg'); if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input')); }
  } else if (res.ok) {
    stampCooldown();
    setResult('ok', '✨ Apparso sulla LIM! ✨');
    startCountdown();
    const ta = $('#limMsg'); if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input')); }
  } else if (res.reason === 'relay-saturated' || res.reason === 'relay-budget') {
    setResult('err', 'Il relay ntfy è saturo (limiti giornalieri per IP della scuola): riprova più tardi o su un altro trasporto.');
  } else if (res.reason === 'clock') {
    setResult('err', 'Orologio del PC sfasato oltre la finestra: ho corretto e ritentato una volta. Se il messaggio non compare, aggiorna l\u2019ora del PC.');
  } else if (res.reason === 'duplicate') {
    setResult('err', 'Testo già inviato poco fa: la LIM non ripete messaggi identici.');
  } else if (res.reason === 'no-transport') {
    setResult('err', 'Nessun trasporto raggiungibile: fai TEST RETE e avvisa chi di voi.');
  } else if (res.reason === 'filtered') {
    setResult('err', 'La LIM non ha potuto mostrare questo messaggio. Riprova in modo più semplice.');
  } else if (res.reason === 'ratelimit') {
    setResult('err', 'Troppi messaggi in poco tempo: la LIM è piena! Riprova fra un minuto.');
  } else if (res.reason === 'paused') {
    setResult('err', 'La LIM è in pausa per una momentanea sistemazione: riprova più tardi.');
  } else if (res.reason === 'no-ack') {
    setResult('err', 'Nessuna risposta dalla LIM. Riprova: se continua, avvisa chi di voi.');
  } else {
    setResult('err', 'Non è riuscito: ' + res.reason + '. Riprova.');
  }
  updateSendEnabled();
}

/* ------------------------------------------------------- TEST RETE (probe) -- */
/* Per OGNI trasporto del config: apertura temporanea in ascolto di 'probe',
   publish sigillato, attesa della risposta della LIM sullo STESSO trasporto
   (la LIM ascolta 'in'+'probe' su tutti). Semaforo + latenza per riga.
   I trasporti sono aperti UNO ALLA VOLTA: nessuna raffica di connessioni. */
async function runNetTest() {
  const panel = $('#limNetPanel');
  if (!panel) return;
  const key = readEventKeyFromUrl() || readEventKey();
  if (!key) { panel.textContent = 'Manca la chiave evento: niente test di rete.'; return; }
  panel.textContent = 'Test in corso…';
  let derived;
  try { derived = await deriveEvent(key); }
  catch (_) { panel.textContent = 'Chiave evento non valida.'; return; }
  panel.innerHTML = '';
  for (const spec of (cfg.transports || [])) {
    const row = el('div', 'lim-netrow');
    const light = el('span', 'light');
    const nm = el('span', 'nm', spec.label || spec.id);
    const ms = el('span', 'ms', '…');
    row.append(light, nm, ms);
    panel.append(row);
    let done = false;
    let resolveAck = null;
    const t = createTransport(spec, {
      topicId: derived.topicId,
      cfg,
      subscribe: ['probe'],
      onRaw: async (k, text) => {
        if (k !== 'probe' || done) return;
        try {
          const { envelope, payload } = await open(derived.aesKey, text);
          if (payload && payload.probe === 1) { done = true; if (resolveAck) resolveAck(envelope); }
        } catch (_) {}
      },
      onStatus: () => {},
    });
    try {
      if (spec.kind === 'mqtt') {
        const t0 = Date.now();
        while (t.status() === 'connecting' && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 100));
      }
      const env = await seal(derived.aesKey, { probe: 1, ts: Date.now(), n: 'nettest', m: '', cl: 'nettest' });
      const t0 = Date.now();
      const got = new Promise((res2) => { resolveAck = res2; setTimeout(() => res2(null), 4000); });
      await t.publish('probe', JSON.stringify(env));
      const ackEnv = await got;
      const lat = Date.now() - t0;
      if (ackEnv && ackEnv.id === env.id) {
        light.className = 'light ok';
        ms.textContent = lat + ' ms';
      } else {
        light.className = 'light bad';
        ms.textContent = t.status() === 'online' ? 'nessuna risposta LIM' : 'non raggiungibile';
      }
    } catch (_) {
      light.className = 'light bad';
      ms.textContent = 'errore di rete';
    }
    try { t.close(); } catch (_) {}
  }
  panel.append(el('div', 'lim-netnote',
    'verde = messaggio andato e tornato dalla LIM · rosso = trasporto inutilizzabile da questo PC.'));
}

/* ---------------------------------------------------------------- avvio ---- */
function injectLaunchButton() {
  const chips = document.querySelector('.header-chips');
  if (!chips) return;
  const btn = el('button', 'lim-launch', '◆ SCRIVI SULLA LIM');
  btn.type = 'button';
  btn.id = 'limLaunch';
  btn.title = 'Apri il pannello per scrivere un messaggio sulla LIM dell\u2019evento';
  btn.addEventListener('click', openPanel);
  chips.prepend(btn);
}

export async function initLimHub() {
  /* il bottone c'è SEMPRE (anche senza chiave): il click spiega il perché */
  injectLaunchButton();
  /* niente chiavi nell'URL dell'hub (#k=…): la salviamo e ripuliamo l'hash */
  const m = String(location.hash || '').match(/[#&]k=([A-Za-z0-9_-]{22})/);
  if (m) {
    try { localStorage.setItem('lim.eventKey', m[1]); } catch (_) {}
    history.replaceState(null, '', location.pathname + location.search);
    location.hash = '';           /* scatta un hashchange "vuoto": lo stage non è aperto, non fa nulla */
  }
}
export { openPanel };

/* API di test (usata dagli harness Playwright): SOLO con ?debug=1 */
if (window.limDebugEnabled && window.limDebugEnabled()) window.__LIM = {
  open: openPanel,
  close: closePanel,
  isOpen: () => state.open,
  send,
  get client() { return state.client; },
  hasKey: () => !!readEventKey(),
  cooldownLeftMs,
};