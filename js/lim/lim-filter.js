/* ============================================================================
   LIM · MODULO DI MODERAZIONE (condiviso tra hub e LIM — js/lim/lim-filter.js)
   ----------------------------------------------------------------------------
   Normalizza il testo SOLO per il matching (minuscole, accenti, leet 0/1/3/4/5/
   @/$/!|, separatori tra lettere, lettere ripetute 3+, zero-width/RTL/control)
   e applica un filtro IT+EN: insulti, volgarità, bestemmie, termini sessuali e
   discriminatori, link, email, numeri di telefono, @handle.

   Principi di sicurezza:
   · Il testo MOSTRATO è sempre l'originale: la normalizzazione esiste solo per
     decidere se accettare o rifiutare.
   · Matching su DUE passe: "light" (parole intatte) + "glued" (separatori
     rimossi) per prendere anche "c a z z o" / "f.r.o.c.i.o".
   · Falsi positivi sui nomi italiani comuni: vietati. Le radici ≥4 usano il
     substring ma ogni token in whitelist (GOOD) salva la parola; le voci
     delicate (fica, anal, penis, idio, fesso, spic, …) matchano SOLO come
     token intero. Lista GOOD verificata dai test unitari.
   · Bestemmie (importanti in Italia): i nomi sacri NON sono vietati di per sé
     (in una scuola si studia anche la religione) — vengono bloccati SOLO in
     adiacenza (≤3 token) a una radice volgare: è la firma della bestemmia.
   · Il rifiuto restituisce un CODICE neutro ('badword', 'blasphemy', 'link',
     'email', 'phone', 'handle', 'length-name', 'length-msg', 'empty'): la
     parola filtrata non viene MAI ripetuta all'utente.
   · Listene estendibili da lim.config.js → filter.extraBad / filter.extraGood.

   Modulo puro ESM: browser + Node (test unitari in scripts/test_lim.mjs).
   ========================================================================== */

/* ---- mappa leet (solo matching): 0/1/3/4/5/@/$ + ! | ---- */
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

/* ---- caratteri invisibili/di controllo: rimossi sempre ---- */
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F\uFEFF]/g;

/* ---- normalizzazione "light": per token e substring ---- */
export function normalize(input) {
  let s = String(input ?? '');
  s = s.replace(INVISIBLE, '');
  s = s.toLowerCase();
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');   // à→a è→e ù→u ç→c
  s = s.replace(/[01345@!$|]/g, (ch) => LEET[ch] ?? ch);    // leet: 0/1/3/4/5/@/$/!|
  s = s.replace(/(.)\1{2,}/g, '$1');                          // "caaaaazzo" → "cazzo" (solo matching)
  return s;
}

/* ---- passe di matching ---- */
function matchForms(raw) {
  const light = normalize(raw);
  const glued = light.replace(/[^a-z0-9]+/g, '');            // "c a z z o" → "cazzo"
  const tokens = light.split(/[^a-z0-9]+/).filter(Boolean);
  return { light, glued, tokens };
}

/* ============================================================================
   LISTE — già normalizzate al caricamento del modulo
   ========================================================================== */

/* Radici ≥4 lettere → match SUBSTRINGA su light e glued.
   Flessioni prese automaticamente: cazz → cazzo/cazzi/cazzata/incazzato …    */
const BAD_SUBSTR = [
  /* — volgarità e insulti italiani — */
  'cazz', 'merd', 'porc', 'putt', 'stron', 'vaff', 'fott',
  'idiota', 'idioz', 'imbecill', 'deficent', 'coglion', 'mignott', 'guaner',
  'bastard', 'balord', 'troia', 'troie', 'cornut', 'scem', 'seminar',
  'sborn', 'rompiballe', 'rompiscatole', 'rompicazzo',
  /* — sessuali — */
  'sesso', 'sessu', 'porno', 'pornograf', 'masturb', 'erotic', 'erotico',
  'erotism', 'vulva', 'pene', 'penile', 'anale', 'minch', 'trombare',
  'trombato', 'fical', 'ficata',
  /* — discriminatori / slurs — */
  'nigger', 'nigga', 'froc', 'spiccu', 'zingar', 'terron', 'marocch',
  /* — inglesi — */
  'fuck', 'shit', 'bitch', 'asshole', 'dickhead', 'bullshit', 'wanker',
  'twat', 'prick', 'cunt', 'whore', 'slut', 'retard', 'moron', 'idiot',
  'fucker', 'fucking', 'motherfuck',
];

/* Voci ≥3 che matchano SOLO come token intero (niente substring: salva
   radio, qualifica, analista, confesso, penisola, spicceria, deficit, …) */
const BAD_TOKEN_ONLY = [
  'idio', 'fica', 'anal', 'penis', 'sex', 'sexy', 'nude', 'kike', 'spic',
  'negro', 'negra', 'dick', 'tits', 'boob', 'pussy', 'dildo', 'orgy',
  'fesso',
];

/* Token di 3 lettere (solo token intero). Nota: 'xxx' non serve — le voci
   'porno'/'erotic'/'slut' coprono quel terreno, e la regola delle lettere
   ripetute (xxx→xx) lo renderebbe in ogni caso inefficace come token. */
const BAD_WORD_TOKENS = ['ass'];

/* Nomi sacri: bloccati SOLO in adiacenza ≤3 token a una radice volgare */
const SACRED = ['gesu', 'maria', 'dio', 'cristo', 'madonna', 'santissima'];

/* Whitelist: nomi italiani comuni, città (incluse quelle pugliesi del Casardi)
   e parole legittime che per sfortuna contengono una radice. */
const GOOD_TOKENS = [
  /* nomi */
  'marco', 'giulia', 'francesco', 'alessandro', 'assunta', 'caio', 'fabio',
  'rocco', 'antonio', 'rosa', 'maria', 'chiara', 'davide', 'simone', 'elena',
  'valentina', 'alessio', 'jessica', 'claudia', 'silvia', 'andrea', 'stefano',
  'manuela', 'federica', 'gioia', 'lorenzo', 'matteo', 'luca', 'giuseppe',
  'salvatore', 'vincenzo', 'antonella', 'giuseppa', 'carmela', 'pasquale',
  'nicola', 'michele', 'pietro', 'camilla', 'virginia', 'rebecca', 'samuele',
  'tommaso', 'emanuele', 'daniele', 'daniela', 'giacomo', 'giovanni',
  'alessia', 'riccardo', 'umberto', 'felice', 'filippo', 'filomena', 'noemi',
  'sara', 'martina', 'beatrice', 'mauro', 'damiano', 'gioele', 'paolo',
  'petra', 'scipio', 'torquato', 'gaspare', 'melchiorre', 'camilia',
  'osvaldo', 'cristian', 'christian', 'danila', 'sergej', 'alexei',
  /* città e luoghi (Barletta e provincia per prime) */
  'barletta', 'bisceglie', 'trani', 'andria', 'giovinazzo', 'monopoli',
  'polignano', 'putignano', 'frosinone', 'molfetta', 'cernusco', 'canosa',
  'roma', 'milano', 'napoli', 'torino', 'firenze', 'venezia', 'bologna',
  'genova', 'palermo', 'catania', 'bari', 'lecce', 'salento', 'murgia',
  'gravina', 'potenza', 'taranto', 'brindisi', 'foggia', 'andria',
  /* parole legittime che contengono radici */
  'radio', 'qualifica', 'analista', 'confesso', 'penisola', 'porcellana',
  'analogico', 'analogica', 'didascalia', 'specifiche', 'partecipazione',
  'intercettazione', 'colazione', 'collazione', 'muscolo', 'muscolare',
  'discolo', 'scolaro', 'scuola', 'merlo', 'fotocopia', 'fotografia',
  'fotone', 'tromba', 'trombe', 'trombett', 'marocchino', 'deficit',
  'penne', 'apennino', 'apennino',
];

/* ---- normalizza le liste (idempotente, safe) ---- */
const norm = (w) => normalize(String(w)).replace(/[^a-z0-9]+/g, '');
const BAD_SUBSTR_N = [...new Set(BAD_SUBSTR.map(norm).filter((w) => w.length >= 4))];
const BAD_TOKEN_N = [...new Set(BAD_TOKEN_ONLY.map(norm).filter((w) => w.length >= 3))];
const BAD_WORD_N = [...new Set(BAD_WORD_TOKENS.map(norm).filter((w) => w.length >= 3))];
const GOOD_N = [...new Set(GOOD_TOKENS.map(norm).filter(Boolean))];
const SACRED_N = [...new Set(SACRED.map(norm))];
const BAD_TOKEN_FINAL = BAD_TOKEN_N;

/* ---- pattern strutturali (sul testo ORIGINALE) ---- */
const RE_LINK = /(https?:\/\/|www\.|\b[a-z0-9][a-z0-9-]*\.(com|org|net|it|xyz|gg|me|io|ai|tv|shop|online|site|club|link|page|app|dev|edu|gov|co|uk|fr|de|es|eu|info|biz|name|pro|lol)\b)/i;
const RE_EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]{2,}/;
const RE_HANDLE = /(^|\s)@[A-Za-z0-9_.-]{2,}/;
const RE_DATELIKE = /\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/g;   // date: non sono telefoni

/* ---------------------------------------------------------------------------
   analyze({ name, msg }, opts) → { ok, reason, name, msg }
   opts: { limits: {nameMax, msgMax}, extraBad: [], extraGood: [] }
   reason (neutro): 'empty' | 'length-name' | 'length-msg' | 'link' | 'email' |
   'phone' | 'handle' | 'badword' | 'blasphemy'
   --------------------------------------------------------------------------- */
export function analyze(input, opts = {}) {
  const limits = { nameMax: 12, msgMax: 30, ...(opts.limits || {}) };
  const extraBadSubstr = (opts.extraBad || []).map(norm).filter((w) => w.length >= 4);
  const extraBadTokens = (opts.extraBad || []).map(norm).filter((w) => w.length >= 3 && w.length < 4);
  const extraGood = (opts.extraGood || []).map(norm).filter(Boolean);

  const rawName = String(input?.name ?? '').replace(INVISIBLE, '').trim();
  const rawMsg = String(input?.msg ?? '').replace(INVISIBLE, '').trim();

  /* — forma e lunghezze — */
  if (!rawName && !rawMsg) return { ok: false, reason: 'empty', name: '', msg: '' };
  if (!rawName) return { ok: false, reason: 'length-name', name: '', msg: rawMsg };
  if (rawName.length > limits.nameMax) return { ok: false, reason: 'length-name', name: rawName, msg: rawMsg };
  if (!rawMsg) return { ok: false, reason: 'empty', name: rawName, msg: '' };
  if (rawMsg.length > limits.msgMax) return { ok: false, reason: 'length-msg', name: rawName, msg: rawMsg };

  /* — struttura sul testo ORIGINALE (prima di qualsiasi normalizzazione).
       L'email va controllata PRIMA del link: "mario@gmail.com" tengono entrambi,
       ma "email" è il motivo più specifico e utile all'utente. — */
  for (const text of [rawName, rawMsg]) {
    if (RE_EMAIL.test(text)) return { ok: false, reason: 'email', name: rawName, msg: rawMsg };
    if (RE_LINK.test(text)) return { ok: false, reason: 'link', name: rawName, msg: rawMsg };
    if (RE_HANDLE.test(text)) return { ok: false, reason: 'handle', name: rawName, msg: rawMsg };
    const noDate = text.replace(RE_DATELIKE, ' ');
    const digits = noDate.replace(/\D/g, '');
    if (digits.length >= 9) return { ok: false, reason: 'phone', name: rawName, msg: rawMsg };
    if (/(?:\+39|\b3\d{2})[\d\s().-]{6,}/.test(text)) return { ok: false, reason: 'phone', name: rawName, msg: rawMsg };
  }

  /* — lessico su light + glued — */
  const fN = matchForms(rawName);
  const fM = matchForms(rawMsg);
  const light = fN.light + ' ' + fM.light;
  const glued = fN.glued + fM.glued;
  const allTokens = [...fM.tokens, ...fN.tokens];
  const good = new Set([...GOOD_N, ...extraGood]);

  const badSubstr = [...BAD_SUBSTR_N, ...extraBadSubstr];
  const badTokens = [...BAD_WORD_N, ...BAD_TOKEN_FINAL, ...extraBadTokens];

  const hits = [];
  for (const root of badSubstr) {
    if (light.includes(root) || glued.includes(root)) {
      /* whitelist: se tutti i token che contengono la radice sono GOOD, salva */
      const carriers = allTokens.filter((t) => t.includes(root));
      if (carriers.length === 0 || carriers.some((t) => !good.has(t))) hits.push(root);
    }
  }
  for (const t of badTokens) {
    if (allTokens.includes(t) && !good.has(t)) hits.push(t);
  }

  if (hits.length) {
    /* regola bestemmia: nome sacro a ≤3 token da una radice volgare */
    const sacredNear = allTokens.some((t, i) =>
      SACRED_N.includes(t) && hits.some((h) =>
        allTokens.some((u, j) => (u === h || u.includes(h) || h.includes(u)) && Math.abs(i - j) <= 3)
      )
    );
    return { ok: false, reason: sacredNear ? 'blasphemy' : 'badword', name: rawName, msg: rawMsg };
  }

  return { ok: true, reason: null, name: rawName, msg: rawMsg };
}

/* ---------------------------------------------------------------------------
   Testi neutri per l'utente: mai ripetere la parola filtrata.
   --------------------------------------------------------------------------- */
export const REASON_TEXT = {
  empty: 'Scrivi prima un nome e un messaggio.',
  'length-name': 'Nome troppo lungo: massimo 12 caratteri.',
  'length-msg': 'Messaggio troppo lungo: massimo 30 caratteri.',
  link: 'I link non possono passare: scrivi solo nome e messaggio.',
  email: 'Le email non possono passare: scrivi solo nome e messaggio.',
  phone: 'I numeri di telefono non possono passare: scrivi solo nome e messaggio.',
  handle: 'Gli @nickname non possono passare: scrivi solo nome e messaggio.',
  badword: 'Queste parole non possono passare il filtro. Riprova con altre parole.',
  blasphemy: 'Questo messaggio non può passare il filtro. Rispettiamo tutti.',
};

/* sanità config (per test e diagnostica) */
export const FILTER_STATS = Object.freeze({
  substrRoots: BAD_SUBSTR_N.length,
  tokenOnly: BAD_TOKEN_FINAL.length,
  wordTokens: BAD_WORD_N.length,
  good: GOOD_N.length,
  sacred: SACRED_N.length,
});