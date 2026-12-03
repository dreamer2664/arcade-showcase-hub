# HANDOFF PER CLAUDE — cosa ho programmato e come

> Documento di passaggio di consegne tecnico, scritto il 2 dicembre 2026
> dall'agente Arena.ai che ha costruito il progetto, per **Claude** (o qualsiasi
> altro developer/AI che continuerà la manutenzione). Se stai leggendo questo
> file, il progetto è reale, i test passano e il sito è online: ecco tutto il
> contesto per non ripartire da zero.

---

## 0 · Identità del progetto in una riga

**Hub Interattivo Open Day — Liceo Alfredo Casardi (Barletta)**: repo pubblica
`github.com/dreamer2664/arcade-showcase-hub`, sito live su
`https://dreamer2664.github.io/arcade-showcase-hub/`. Due applicazioni statiche
(zero backend, zero CDN a runtime, tutto relative-path):

1. **Hub** (`index.html`) — hub arcade a 7 station per l'open day (giochi HTML,
   cartolina, viewer 3D `.glb`, placeholder) + scheda **«SCRIVI SULLA LIM»**.
2. **LIM** (`lim.html`) — pagina fullscreen per il proiettore della classe:
   riceve i messaggi dei PC (cifrati end-to-end), li modera e li mostra.

Fase 1 (hub, consegnata e testata 50/50) → report `REPORT.md`.
Fase 2 (LIM, consegnata e testata 181/181) → report `REPORT_LIM.md`.
Questo file copre **soprattutto la Fase 2 (LIM)**, perché è la parte nuova.

Stato git: branch `main` = merge della **PR #1** (`b50246f`). Chain dei commit
LIM: `1e6e277` → `221ac85` → `fc16d80` → `452e6dc` → `20c1ccf` → `ac88ccc` →
`0005618` → `576f6f1` → `48dfb82` → `549f19a`.

---

## 1 · Architettura LIM — vista d'insieme

```
 PC laboratorio (index.html)                Internet 443/8084/8883            PC LIM (lim.html)
┌───────────────────────────────┐        ┌──────────────────────────┐        ┌───────────────────────────────┐
│ js/lim/lim-hub.js   (scheda)  │        │ MQTT: broker.emqx.io     │        │ js/lim/lim-receiver.js        │
│  · UI nome+msg, cooldown 30 s │ AES-   │      broker.hivemq.com   │ AES-   │  · AUTORITÀ: dedup, filtro,   │
│  · lim-client.js   (ACK+      │─GCM──▶ │      test.mosquitto.org  │─GCM──▶ │    rate-limit, store, ACK,    │
│    failover, heartbeat)       │        │ ntfy: HTTPS 443 (SSE+    │        │    heartbeat)                 │
│ js/lim/lim-filter.js (stessa  │        │    poll) — fallback      │        │ js/lim/lim-page.js  (UI+admin)│
│    lib del filtro, lato LIM)  │        └──────────────────────────┘        │ css/lim.css, lim.html         │
└───────────────────────────────┘                                            └───────────────────────────────┘
```

Regole d'oro del design (non violarle senza motivo):

- **La LIM è l'autorità**: il filtro e i rate-limit sono applicati dal
  receiver (`lim-receiver.js`), non dall'hub. L'hub pre-filtra solo per UX.
- **Consegna con ACK**: un invio è riuscito solo quando la LIM ha confermato
  (`{ok:true}`); altrimenti failover sul trasporto successivo, poi errore onesto.
- **La chiave evento non tocca mai la rete se non come fragment `#k=…`** dei link
  (il browser non invia il fragment ai server) e vive in `localStorage`.
- **Nessuna dipendenza runtime esterna**: mqtt.js è vendorizzato in
  `vendor/mqtt/mqtt.esm.js` (5.17.0, MIT); font e three.js sono vendorizzati;
  il sito funziona anche offline in LAN.
- **Tutto via `textContent`** (mai `innerHTML` con testo utente): XSS impossibile.

---

## 2 · I file, uno per uno

### `js/lim/lim-crypto.js` — crittografia evento (modulo puro ESM, browser+Node)

- `randomEventKey()`: 16 byte CSPRNG → base64url **22 caratteri** (il regex che
  la legge dall'URL esige ESATTAMENTE 22: `[A-Za-z0-9_-]{22}` — un key di test
  di 21 char si scarta in silenzio: trappola già incontrata).
- `deriveEvent(keyB64)` → `{topicId, aesKey, keyBytes}`:
  **HKDF-SHA256 implementato a mano** con HMAC-SHA256 di WebCrypto (RFC 5869;
  `crypto.subtle.deriveKey('HKDF')` non esiste ovunque), salt fisso
  `'lim-event-v1'`:
  - `topicId` = HKDF(info `'lim-topic-v1'`) → 8 byte → **16 cifre esadecimali**.
    I topic dei relay diventano pseudo-casuali per evento: chi non ha la chiave
    non sa nemmeno CHE topic guardare (i relay pubblici sono leggibili da tutti).
  - `aesKey` = HKDF(info `'lim-aes-v1'`) → 32 byte → **AES-GCM 256**.
- Envelope in transito: `{ v:1, id:<uuid>, ts:<ms epoch>, c:<base64url(nonce||ct)> }`.
  Il payload **cifrato** è `{cl, n, m, ts}` — il timestamp sta DENTRO il cifrato,
  non è manomipolabile. `seal(aesKey, payload)` / `open(aesKey, env)` con errori
  tipizzati `.code`: `bad-format` / `bad-key` / `bad-json`.
- `open()` valida struttura PRIMA di decifrare; GCM garantisce integrità:
  bit manomessi → `bad-key`, scartato in silenzio.

### `js/lim/lim-filter.js` — moderazione IT+EN (condivisa hub/LIM, puro ESM)

- Normalizza **solo per il matching**: minuscole, accenti, leet
  (0/1/3/4/5/@/$/!|), separatori tra lettere, lettere repeat 3+, zero-width/RTL.
  Il testo **mostrato è sempre l'originale**.
- Doppio passe: `light` (parole intatte) + `glued` (separatori rimossi) per
  prendere anche «c a z z o» / «f.r.o.c.i.o».
- Falsi positivi sui nomi italiani = vietato: radici ≥4 in substring ma ogni
  token in whitelist GOOD salva la parola; voci delicate (fica, anal, penis,
  idio, fesso, spic…) matchano SOLO come token intero. Lista GOOD testata.
- **Bestemmie**: i nomi sacri non sono vietati di per sé (a scuola si studia
  anche religione); bloccati SOLO in adiacenza (≤3 token) a una radice volgare.
- Rifiuti con **codici neutri** (`badword`, `blasphemy`, `link`, `email`,
  `phone`, `handle`, `length-name`, `length-msg`, `empty`): la parola mai
  ripetuta all'utente. Estensioni da config: `filter.extraBad/extraGood`.

### `js/lim/lim-transport.js` — layer trasporti intercambiabili

Interfaccia unica: `createTransport(spec, ctx)` → `{id, kind, label, status(),
publish(key, text), close()}` con `status ∈ connecting|online|offline` e
`key ∈ in|ack|hb|probe`.

- **Topic** (`topicNames(cfg, topicId)`): mqtt `limmsg/<topicId>/{in,ack,hb,probe}`
  (QoS 0 — la garanzia vera è l'ACK application-level); ntfy
  `lim-<topicId>-{in,ack,hb,probe}` (NOTA: ntfy usa i trattini, non le slash).
- **MQTT**: mqtt.js vendorizzato; opzioni `protocolVersion:4, keepalive:25,
  connectTimeout:10000, reconnectPeriod:3000 (riconnessione nativa),
  queueQoS0:true, clean:true`.
- **Subscribe SELETTIVO** (`ctx.subscribe`): LIM ascolta solo `['in']`, hub solo
  `['ack','hb']`, diagnostica `['in']`. Motivo: il browser ha ~6 connessioni per
  origine; 4 trasporti × 4 topic = 16 EventSource → quelli oltre il tetto fallivano in silenzio.
  (Bug trovato dai test, fix `ac88ccc`.)
- **ntfy**: `POST /<topic>` per pubblicare; ricezione via SSE `/<topic>/sse`;
  se l'SSE cade → polling `/json?since=` ogni `pollFallbackMs:3000`, give-up
  dopo `sseGiveUpMs:8000`. «Online» anche con solo polling.
- **Difese anti-trasporto-morto** (fix `48dfb82`, vedi §6 bug #1): publish
  MQTT rifiutato SUBITO se `!client.connected` (mqtt.js da disconnectato accoda
  e non chiama mai il callback), più timeout difensivo 5 s su ogni publish.

### `js/lim/lim-client.js` — lato PC (invio con ACK e failover)

`publishMessage({name, msg, clientId})`:
1. sigilla `{cl,n,m,ts}`; 2. pubblica su `in` del primo trasporto non-offline;
3. attende ACK (`ackMs:3000`) sull'`ack` (in ascolto su TUTTI i trasporti: la
   LIM acka sul trasporto da cui ha ricevuto); 4. senza ACK → failover sul
   successivo; 5. esiti: `{ok:true, via}` · `{ok:false, why}` (rifiuto TERMINALE:
   filtered/ratelimit/paused/duplicate — stessa LIM, stesse regole, non ritentare)
   · `{ok:false, reason:'no-ack'}` (guasto vero).

- `limOnline()`: vero se ultimo heartbeat < `heartbeatStaleMs` (25 s). L'hub
  BLOCCA l'invio se false (requisito esplicito del committente).
- Chiave: parametro esplicito > URL `#k=` > `localStorage` (`lim.eventKey`).
- `getClientId()`: id stabile per PC in `localStorage` (`lim.clientId`) — è la
  chiave del rate-limit per-cliente.

### `js/lim/lim-receiver.js` — lato LIM (l'autorità)

Pipeline per ogni envelope su `in` (ascolto su TUTTI i trasporti insieme):
1. **decifra** (ciò che non decifra sparisce in silenzio);
2. **freschezza**: scarta `ts` più vecchio di `maxAgeMs:120000`, tollera skew
   futuro `clockSkewMs:60000`;
3. **forma**: `{cl,n,m,ts}` corretti, `nameMax:12`, `msgMax:30`;
4. **dedup** per `id`: Set `seen` (cap `seenMax:500`, elimina i più vecchi oltre
   il cap) + Set `inFlight` attorno al path di accettazione (race: due copie
   simultanee mqtt+ntfy dello stesso id — bug trovato dal soak, fix `0005618`).
   Un id già visto NON si mostra ma viene **RI-ACKato** (l'ACK può essersi
   perso: il retry dell'hub non deve trasformarsi in failover inutile);
5. **filtro** (stesso modulo dell'hub);
6. **rate-limit**: `perClientMs:20000` per clientId, `globalPerMin:60`, pausa
   operatore;
7. **accetta**: store localStorage (ultimi `storeMax:100`), ACK `{ok:true}` sul
   trasporto di provenienza. Rafica: inserimento a gruppi `queueMs:700`.

Heartbeat: ogni `heartbeatMs:10000` pubblica `{ts, paused}` cifrato **in
parallelo su tutti i trasporti** (`Promise.allSettled` — se sequenziale, un
trasporto morto blocca il beat sugli altri: parte del bug #1).

Stats contati (visibili in admin): received, badFormat, stale, dup, badShape,
filtered, ratelimited, paused, displayed, ackSent, hbSent.

### `js/lim/lim-hub.js` — scheda «SCRIVI SULLA LIM» nell'hub

- Caricata **ON DEMAND**: `hub.js` la importa al primo click → l'hub resta
  identico offline come prima e `test_hub` non la vede finché il pannello è chiuso.
- Connessioni ai relay aperte SOLO con pannello aperto, chiuse alla chiusura
  (requisito: nessuna connessione passiva).
- Cooldown per PC 30 s con countdown (`lim.lastSent` in localStorage); LIM
  offline → invio bloccato con spiegazione gentile; tutto `textContent`.
- Chiave: letta da `#k=` → salvata in localStorage → **hash dell'URL pulito**
  (la chiave non deve restare nella barra degli indirizzi né nello storico visibile).
- API test: `window.__LIM = {open, close, isOpen, send, client, hasKey, cooldownLeftMs}`.

### `js/lim/lim-page.js` + `lim.html` + `css/lim.css` — il proiettore

- Layout ~75% video / 25% **Hall of Fame** (nuovi in cima, righe visibili
  calcolate dall'altezza reale, DOM capped a ~40 nodi messaggio).
- Se `assets/lim/video.mp4` manca → **placeholder pixel-art** dei 3 capitoli
  (PROGETTI 8 s / COME L'ABBIAMO FATTO 6 s / TEAM 5 s) + scelta video da USB
  nel pannello admin. (Il video reale NON esiste ancora: è un TODO, §9.)
- Pannello **admin nascosto**: tripla click su `#limCount` → diagnostica relay
  (ping reale a ogni trasporto, ~5 s, Verde/Rosso), pausa, svuota, nascondi
  messaggio singolo, scegli video. `Esc` chiude. Wake Lock + cursore che svanisce.
- Hook test: `window.__LIM_RECEIVER`, `window.__LIM = {receiver, toggleAdmin,
  runDiagnostics, queueMessage}`.

### `lim.config.js` — config UNICA (script CLASSICO, non ESM!)

Espone `window.LIM_CONFIG` + `window.getConfig()`. **Deve restare uno script
classico** caricato con `<script src>` prima dei module: i moduli ESM NON lo
importano (leggono `window.getConfig()`). Contiene: video+capitoli, `limits`
(tutti i numeri citati sopra), `transports` (ordine = failover: EMQX → HiveMQ →
Mosquitto → ntfy), `ntfy` (poll), `topics.prefix`, `filter.extra*`.
`getConfig()` fonde `window.LIM_CONFIG_OVERRIDE` (merge parziale per
limits/ntfy/topics/filter, sostituzione per transports) — è il gancio dei test.

### Script e tooling

- `scripts/make_event_links.mjs`: genera `event.key` (gitignorato) +
  `lim-link-LOCAL.txt` (gitignorato) con i 4 link evento; `--new-event` /
  `--reuse-event`.
- `scripts/local-mqtt-relay.mjs`: broker **aedes 1.2.0** + `websocket-stream`
  v5.5.2 (NOTA: `createWebSocketStream` NON esiste in websocket-stream 5.x —
  `import {createServer} from 'websocket-stream'`; e `aedes.handle(ws)` con `ws`
  crudo lancia `ERR_INVALID_ARG_TYPE`). Porta 8084.
- `scripts/local-ntfy-relay.mjs`: mock ntfy-compatible (POST + SSE + cache).
  Porta **8788** (8787 è occupata dal traffico della sandbox). Il topic è
  `parts[0]` dell'URL (con `parts[1]` ogni POST dava 404 — bug già incontrato).
- `scripts/_node_shim.mjs`: shim minimo `navigator` per importare il bundle mqtt
  in Node; nei test Node il client mqtt va creato con
  `forceNativeWebSocket: true` (il bundle, senza, lancia «ws does not work in
  the browser» anche con `globalThis.WebSocket = ws`).
- `scripts/static-server.mjs`: `startServer(port, root)` usato da dev e test.

---

## 3 · Protocollo in una pagina (riassunto operativo)

1. Organizzatore: `make_event_links.mjs --new-event` → chiave 22 char.
2. LIM apre `lim.html#k=…` → `deriveEvent` → topicId+aesKey → ascolta `in` su
   tutti i trasporti → heartbeat ogni 10 s su tutti.
3. PC apre `index.html#k=…` → chiave in localStorage, hash pulito → scheda LIM.
4. Invio: seal → `in` del primo trasporto sano → attende `ack` 3 s → failover →
   esito all'utente.
5. LIM: pipeline §2-receiver → mostra + store + ACK.
6. Fine evento: la chiave muore con l'evento (topic pseudo-casuali + GCM);
   per il prossimo evento `--new-event`.

Limiti ntfy.sh MISURATI dagli header (2 dic 2026): 60 richieste/5 min/IP e
**250 messaggi/giorno/IP** → a scuola (un solo IP condiviso) ntfy è il fallback
finale, non il trasporto principale. Relay pubblici verificati live quel giorno:
EMQX connect 319 ms / eco 497 ms; HiveMQ 713/1148; Mosquitto 566/997.

---

## 4 · Test: come sono fatti e come eseguirli

Tutti da `/home/user/hub` (playwright risolve SOLO da lì; browser in
`~/.cache/ms-playwright`, non persistito tra sandbox diverse →
`npx playwright install chromium` se serve).

| Comando | Check | Copre in sintesi |
|---|---|---|
| `npm run test:lim:unit` | 114 | crypto round-trip+tamper, HKDF, filtro IT/EN/leet/blasfemia, rate-limit, dedup, store cap, envelope malformati |
| `npm run test:lim` | 26 | relay locali, invio→ACK, failover, dedup cross-trasporto, filtro/pausa/rate-limit live, XSS, persistenza chiave, diagnostica, reconnect |
| `npm run test:lim:soak` | 13 | 2000 msg × 2 trasporti (~5.4 s), zero perdite, dup=2000 esatti, DOM≤40, store≤100, seen≤500, heap 15.4 MB piana, kill/restart relay → reconnect |
| `npm run test:lim:e2e` | 13 | fase 1: 30 publisher Node concorrenti (60 msg simultanei); fase 2: 30 contesti Chromium in 3 onde ×10 con ACK; 120 msg zero perdite/dup, ordine per-PC |
| `npm run test:lim:fw` | 15 | fase A firewall simulato (mqtt su porta rifiutata → failover ntfy, diagnostica Rosso/Verde); fase B **443 reale**: ntfy.sh pubblico tra `localhost:8765` e `127.0.0.1:8766` (3 msg, latenza media 213 ms, heartbeat LIM→PC via SSE); fase C grep: nessun localhost/IP-LAN nel percorso messaggio |
| `npm test` | 50 | regressione hub fase 1 (non tocca LIM: 0 riferimenti) |

Meccanica dei test: `LIM_CONFIG_OVERRIDE` via `page.addInitScript` (relay
locali, limiti accelerati: `perClientMs:0`, `cooldownMs:100`, heartbeat rapidi);
relay spawnati e uccisi dal test stesso; **prima di ogni run uccidi i relay
residui**: `ps aux | grep -E "local-mqtt|local-ntfy" | grep -v grep | awk '{print $2}' | xargs -r kill`
(MAI `pkill -f`: uccide anche la shell del tool). Timeout consigliati:
test_lim 240 s, soak 280 s, e2e 240 s, fw 280 s, test_hub **850 s**.

---

## 5 · Decisioni di design e PERCHÉ (non cambiarle al vento)

1. **AES-GCM + HKDF invece di solo XOR/hash**: integrità criptografica gratis,
   chiavi separate per topic e cifratura dalla stessa chiave evento.
2. **HKDF a mano**: `deriveKey('HKDF')` non è uniforme sui browser scolastici
   possibili; HMAC-SHA256 di WebCrypto sì.
3. **mqtt.js vendorizzato**: nessuna CDN a runtime (rete scolastica instabile +
   requisito offline); MIT, 5.17.0.
4. **ntfy.sh come ultimo trasporto**: 443 puro passa da quasi ogni firewall, ma
   i limiti (250 msg/giorno/IP) lo rendono inadatto come principale.
5. **ACK application-level invece di QoS>0**: QoS 2 sui broker pubblici non garantisce nulla end-to-end;
   l'ACK cifrato della LIM è l'unica prova onesta.
6. **LIM autorità, hub solo UX**: un client manomesso non può far apparire
   nulla sulla LIM.
7. **Subscribe selettivo**: tetto ~6 connessioni browser per origine.
8. **Chiave nel fragment**: il browser non la manda ai server; localStorage per
   le sessioni successive; hash pulito dopo il primo uso.
9. **Config classica + override**: un solo file di configurazione per tutte le
   pagine; i test sostituiscono trasporti/limiti senza toccare il codice.
10. **Test con relay locali + uno reale (ntfy.sh)**: i locali rendono i test
    deterministici e offline; quello reale verifica il path 443 vero.

---

## 6 · Bug trovati dai test e corretti (storia per chi mantiene)

1. **Heartbeat appeso su trasporto morto** (`48dfb82`): con MQTT bloccato dal
   firewall, mqtt.js da disconnectato ACCODA i publish (`queueQoS0`) e non
   chiama il callback → il beat SEQUENZiale della LIM restava bloccato sul
   broker morto e non arrivava mai a ntfy → LIM «offline» proprio nello
   scenario che il failover doveva salvare. Trovato da `test_lim:fw` fase A.
   Fix: reject immediato se `!client.connected` + timeout 5 s per publish +
   beat in parallelo (`Promise.allSettled`).
2. **Race di dedup** (`0005618`): due copie simultanee dello stesso id
   (mqtt+ntfy) potevano superare entrambe il check `seen` → doppio display.
   Fix: Set `inFlight` attorno al path di accettazione (try/finally).
3. **Crescita illimitata di `seen`** su evento lungo → cap `seenMax` con
   eliminazione dei più vecchi (solo sul path di accettazione).
4. **Tetto 6 connessioni browser** (`ac88ccc`): LIM ascoltava 4 trasporti ×
   4 topic → EventSource in silenzio oltre il tetto. Fix: subscribe selettivo.
5. **Tooling**: aedes 1.x + `ws` crudo incompatibile (serve websocket-stream);
   bundle mqtt in Node richiede `forceNativeWebSocket:true`; topic del mock ntfy
   = `parts[0]`; chiave di test di 21 char scartata in silenzio dal regex 22.

---

## 7 · Trappole note (già incontrate: non ricaderci)

- `pkill -f <pattern>` uccide la shell del tool Arena: usa `ps | grep | xargs kill`.
- Relay residui su 8084/8788 rispondono al posto dei nuovi: kill prima di ogni run.
- Porta 8787 occupata da traffico sandbox → ntfy mock su 8788.
- `xxd` e ffmpeg non esistono in sandbox; `require('aedes/package.json')` →
  `ERR_PACKAGE_PATH_NOT_EXPORTED`.
- `edit_file` fallisce su righe con Unicode invisibile: per quei file usa
  `write_file` o replace in python.
- Sandbox: ~2 GB RAM, no swap → 30 renderer Chromium simultanei OOM: gli E2E
  usano 3 onde da 10 + publisher Node per la concorrenza vera.
- `~/.cache/ms-playwright` e `node_modules` NON sono persistiti tra sandbox:
  reinstallare se spariscono.
- I token GitHub usati in questo progetto erano solo inline (mai salvati):
  l'utente DOVEVA ruotarli; se Claude riceve un token, trattalo allo stesso modo.

---

## 8 · Stato attuale (consegna, dicembre 2026)

- `main` = PR #1 mergiata; Pages **attivo via API** (`build_type: workflow`),
  workflow «Deploy Hub a GitHub Pages» ESEGUITO CON SUCCESSO; sito verificato:
  tutti gli asset LIM → 200, `event.key`/`lim-link-LOCAL.txt` → 404.
- Branch **`fix/lim-review-p1`**: review completa (P1→P2→P3) implementata e
  testata — riepilogo in §8-bis qui sotto; commit `69beb77`…`8ecab67` + docs.
- Chiave evento corrente in `event.key` (rigenerata alla consegna, gitignorata);
  link in `lim-link-LOCAL.txt` + scorciatoie desktop `apri-hub.url`/`apri-lim.url`
  (gitignorate). `avvia_hub.bat` legge `event.key` se è accanto allo script:
  la chiavetta dell'organizzatore porta il link GIÀ con `#k=…`.
- Test: 123 unit + 26 LIM + 13 soak + 13 e2e + 15 fw + **7 budget (nuova)**
  + 50 hub = **247**, tutti verdi all'ultimo run completo.
- Screenshot consegna: `qa-shots/app-hub-home.png`, `app-hub-lim-panel.png`,
  `app-lim.png` (rigenerabili con `node scripts/_shots_app.mjs`).

## 8-bis · Cosa è cambiato nella review (P1 → P2 → P3)

**P1 — blocca-prima-della-lezione**

1. **Budget ntfy (lim-transport.js + config)**: i limiti REALI di ntfy.sh per IP
   (verificati: bucket 60 req + refill 1/5 s, 250 msg/giorno, 30 SSE/IP) sono
   applicati client-side: `dailyMsgCap` 250, `hbReserve` 40, 429+`Retry-After`
   → `exhaustedUntil` + errore `.code='rate-limited'`, cap superato →
   `.code='budget-exhausted'` (l'hub mostra `relay-saturated`/`relay-budget`).
   L'hub è **publish-only** su ntfy (zero SSE); la LIM ascolta `hb` via SSE con
   backoff 1→30 s e ripiega su polling budget-calcolato (`sseGiveUpMs` 8 s).
   Il mock `scripts/local-ntfy-relay.mjs` ora applica gli stessi tetti
   (`NTFY_MOCK_LIMITS=1`, `NTFY_MOCK_DAILY`, `NTFY_MOCK_SUBS`, `NTFY_MOCK_SSE_DROP`).
2. **Clock offset (lim-client + lim-receiver)**: l'heartbeat della LIM porta il
   suo `ts`; il client stima `clockOffset` e firma i messaggi con
   `ts = Date.now() + offset`. Un ACK `{ok:false, why:'clock', limTs}` corregge
   l'offset e ritenta UNA volta. Finestre receiver ±(maxAgeMs+clockSkewMs)=±5 min;
   ts fuori finestra → scarto + ACK clock (il PC può correggersi da solo).
3. **Chiave evento**: `avvia_hub.bat` legge `event.key` accanto allo script e
   apre `index.html#k=…` (PC con profilo resettato: la chiave arriva dal file,
   non dal localStorage); `make_event_links.mjs` genera anche `apri-hub.url` /
   `apri-lim.url` (trascinabili sul desktop). Regex chiave: ESATTAMENTE 22 char
   b64url — una chiave più corta viene ignorata in silenzio (trappola nota).
4. **WebCrypto guard**: hub e LIM verificano `crypto.subtle` e mostrano un
   errore chiaro (Chrome/Edge recenti, https o localhost) invece di fallire in
   silenzio; `crypto.subtle` richiede secure context — su http LAN i browser
   moderni lo negano: la docs lo dice.

**P2 — qualità/correttezza**

5. **AAD `{v,id,ts}` sull'header** dell'envelope (lim-crypto): manomettere `ts`
   senza la chiave → `open()` fallisce `bad-key` (prima il ts era dentro il
   ciphertext GCM ma l'header no; ora è tutto vincolato).
6. **HKDF multi-blocco verificato** coi vettori RFC 5869 A.1/A.2/A.3 (unit
   §9): PRK OK per tutti e tre i vettori, OKM 42 byte (2 blocchi) esatta,
   salt vuoto → 32 zero (WebCrypto rifiuta chiave HMAC zero-lunghezza).
   `deriveEvent` usa HKDF-SHA256 fatto a mano su HMAC nativo: `subtle.deriveKey`
   con `name:'HKDF'` NON è supportato dai browser (verificato) — non è una
   scelta estetica, è l'unica via portable.
7. **Un trasporto attivo per hub** (failover pigro): il client apre un solo
   trasporto alla volta, avanza solo dopo publish fallito o assenza ACK entro
   `ackMs`; `connect()` all'apertura del pannello (senza connessione non c'è
   heartbeat da vedere). Esiti onesti: `{ok:true, confirmed:true}` (MQTT+ACK),
   `{ok:true, confirmed:false}` (ntfy: inviato, non verificabile), reason
   `no-key|closed|no-transport|relay-saturated|relay-budget|clock|duplicate|…`.
   `limState()` → `online|offline|unknown` (ntfy attivo, heartbeat mai visto).
8. **Receiver = autorità**: dedup/in-flight, shape (nameMax/msgMax), pausa,
   filtro `analyze()`, rate-limit per-cliente + globale 60 s (20/min),
   soppressione testi identici (ACK `why:'duplicate'`), abuse: 8 reject in 30 s
   → pausa automatica 60 s (`pausedBy='abuse'`, banner dedicato). Probe
   `TEST RETE` dell'hub con latenza per-trasporto (risposta sullo STESSO
   trasporto, con `limTs` della LIM).
9. **Pannello admin PROTETTO** (lavagna touch): PIN 4-6 cifre (hash sha256
   `lim-admin-v1`+PIN in `lim.config.js`, `scripts/set_admin_pin.mjs` scrive
   solo l'hash), lock 10 min dopo 5 tentativi, chiusura dopo 60 s idle,
   scorciatoia Ctrl+Shift+A oltre al triple-click. **PIN di default 2468:
   cambiarlo prima dell'uso reale** (`node scripts/set_admin_pin.mjs <PIN>` +
   push, il sito è statico).
10. **Hook di test solo con `?debug=1`** (`window.limDebugEnabled()`): in
    produzione `window.__LIM`/`window.__LIM_RECEIVER` non esistono. I test
    aprono gli URL con `?debug=1`.

**P3 — igiene**

11. `lim.config.js`: limiti nuovi (finestre ±5 min, globale 20/min,
    `abuseRejects/WindowMs/PauseMs`, `ntfyHbMinMs` 60 s, `connectWaitMs` 4 s,
    blocco `admin`, `ntfy.*` budget), commenti porte WSS corretti,
    override `LIM_CONFIG_OVERRIDE`/`window.limDebugEnabled` onorati SOLO con
    `?debug=1`.
12. Suite nuova **`test:lim:budget`** (7 check): mock con limiti veri, 429+
    Retry-After, cap client `relay-budget` senza toccare il relay, SSE rotto →
    mai `offline` per questo, invio comunque possibile, heartbeat solo-ntfy
    parte (≥60 s, canSpend). Unit +9 (clock ±, RFC 5869, ts vincolato AAD).
13. `npm test` (hub 50/50) invariato; tutte le suite esistenti adattate
    (debug=1, PIN, esiti onesti) e verdi.

## 8-ter · Admin-free + budget in LOOP (branch `feature/admin-free`, dic 2026)

Due workstream successive alla review P1→P3. Contesto vincolante: i PC scuola
usano un **account studente senza password admin** → niente UAC/firewall/
registri/installazioni anywhere.

**A) VERSIONE ADMIN-FREE**

1. **Percorso primario zero-install**: GitHub Pages + browser già presente.
   Launcher (.bat/.url) e server locale = comodità opzionali; se bloccati dalla
   policy, `avvia_hub.bat`/`server.ps1` mostrano un messaggio che rimanda a Pages.
2. **Bind SOLO 127.0.0.1** ovunque: `static-server.mjs`, `local-mqtt-relay.mjs`,
   `local-ntfy-relay.mjs` (prima 0.0.0.0 → su Windows listen() senza host apre
   tutte le interfacce e fa comparire il prompt firewall che chiede admin).
   `server.ps1` usa prefissi `http://localhost:PORTA/` (mai `+`/`*`: richiedono
   admin) e ora accetta `HUB_PORT` da env. **Piano B LAN con relay locali:
   DICHIARATO NON supportato in admin-free** (aprire il firewall = admin);
   gli script restano per i test automatici.
3. **`scripts/audit_admin_free.mjs`** (`npm run audit:admin-free`): fallisce se
   nel repo compaiono pattern vietati (netsh/urlacl/RunAs/HKLM/reg/schtasks/
   sc/certutil/msiexec/wmic/dism/choco/winget/scoop/docker/wsl/setx/
   SetEnvironmentVariable/Program Files/Set-ExecutionPolicy fuori da -Scope
   Process/file:///0.0.0.0/listen() senza host/prefissi HttpListener +/*, flag
   browser speciali). Commenti rimossi prima del check; `tools/` (gitignorato)
   escluso; harness Playwright allow-listata per --no-sandbox/--disable-dev-shm.
   Controlli runtime: `ss -ltn` su static-server e relay (solo loopback);
   server.ps1 se pwsh presente (altrimenti «non testabile» + checklist).
4. **Chiave evento senza tool**: campo «⚿ CHIAVE EVENTO» nel pannello hub
   (normalizza spazi + trattini lunghi → '-', valida 22 char b64url, salva in
   localStorage, ricrea il client); chiave in GRANDE nel pannello admin LIM
   (protetto PIN) con COPIA e download `.url` HUB/LIM (Blob, niente admin);
   `make_event_links.mjs` genera anche `apri-hub.url`/`apri-lim.url`.
   Profilo azzerato → mai blocco muto: stato chiaro + campo (testato E2E).
5. **Schermo acceso solo da pagina**: Wake Lock API + fallback NoSleep
   (`assets/lim/nosleep.mp4`, 3.3 KB, H.264+AAC silenziosa, vendorizzato col
   ffmpeg di imageio-ffmpeg). Video LIM: `assets/lim/video.mp4` nel repo
   (placeholder pixel-art se assente).
6. **Service Worker** (`sw.js` + `js/sw-reg.js`): registrazione SOLO su https
   (Pages) → non interferisce con i test su http. Network-first per le HTML
   (deploy sempre fresco), stale-while-revalidate per gli asset, chiavi di
   cache SOLO pathname (la chiave #k= non può essere cacheata), relay esterni
   mai intercettati. Valutazione rischio: basso. Testato offline-reload E2E.
7. **`SETUP_SENZA_ADMIN.md`**: procedure LIM/PC ≤10 righe, tabella «cosa fare
   se è bloccato» (Pages/WebSocket/USB/.bat/orologio/Wi-Fi/profilo azzerato),
   checklist manuale 10 minuti con account studente.
8. **`scripts/test_admin_free.mjs`** (`npm run test:admin`, 15/15): Chromium
   `launch()` NUDO (zero flag), profilo pulito per scenario, chiave da #k= /
   da campo manuale / dopo azzeramento storage a metà evento, PIN+chiave+.url,
   SW offline+cleanup, server.ps1 loopback se pwsh. Porta dedicata 8767.

**B) BUDGET IN LOOP** (1 LOOP = messaggio che completa il ciclo PC→LIM con ACK;
rifiutati/duplicati/senza-ACK = overhead)

1. **Modelli**: `scripts/loop_budget.mjs` (`npm run loop:budget [--T ore] [--json] [--md]`)
   — Q_R/c_R/f_R per risorsa (ntfy: header `ratelimit-policy` MISURATI 2 dic
   `requests;q=60;w=300` + `messages;q=250;w=86400`, docs: 30 SSE, 200 MB/24h,
   4096 B; MQTT pubblici: quote anonymous NON DOCUMENTATE → limite interno;
   interni: globalPerMin 20/min, perClientMs 30 s; Pages: solo controllo).
   L_max = floor((Q − f·T)/c), burst = B/c, sostenuti = ρ/c; NEGATIVO →
   «design bug» dichiarato (T=8h con hb 60 s → −230). Scenari + colli di
   bottiglia + domanda D (30 PC, 8 visitatori/PC/h, 1 o 3 loop/visitante) +
   safety 0.5. Parametri in `lim.config.js → budget{}`.
2. **Risultati chiave (T=4h)**: transport sani → 4800 loop (pianificati 2400,
   collo di bottiglia = interno globalPerMin); solo ntfy hb 60 s → 10 (⚠
   l'heartbeat mangia la quota); solo ntfy hb adattivo 300 s → 202 (pianificati
   101 = 0.11× della domanda base: ntfy è rete di sicurezza, non canale da
   open day); mode B (hub ascolta ack su ntfy) con 30 hub → SSE 32/30 SFORA
   (design bug: ≤28 PC). **Validazione ±2% sul mock con limiti reali:
   250/250, 125/125, 60/60 — esatti** (`npm run test:loop`, 12/12).
3. **Nel codice** (`budget(1)`): receiver → `stats.loops/loopsBy/ackSkipped` +
   `budgetInfo()`; **ACK saltato su ntfy publish-only**
   (`ntfy.skipAckWhenPublishOnly: true` → 1 msg/loop invece di 2, capacità
   raddoppiata); **heartbeat ntfy adattivo** (oltre il 50% della quota il gap
   va a 5 min); transport ntfy → `usage()`; pannello admin LIM → sezione BUDGET
   in tempo reale (loop totali/per trasporto, barra ntfy msg oggi vs cap−riserva,
   rate-limit interno, avviso <25%, riserva emergenza 30 loop strutturale:
   MQTT non consuma quota ntfy se non è giù). Mock: `NTFY_MOCK_REFILL_MS`.
4. **`REPORT_LOOP_BUDGET.md`**: modello completo, fonti, tabelle, margini,
   validazione, «non testabile qui».

**Matrice test aggiornata**: unit 123 + lim 26 + soak 13 + e2e 13 + fw 15 +
budget-ntfy 7 + **admin-free 15** + **loop-budget 12** + hub 50 = **274 check**
+ audit admin-free (pass) — tutti verdi.

**Non testabile senza Windows reale** (→ checklist SETUP_SENZA_ADMIN.md §5):
prompt UAC/firewall effettivi, policy .bat/.ps1 della scuola, bind di
server.ps1 (pwsh assente nel sandbox), Wake Lock su browser reali della LIM,
comportamento dell'IP condiviso durante l'evento.

## 9 · TODO / possibili prossimi passi

1. **Video LIM reale**: aggiungere `assets/lim/video.mp4` (il placeholder pixel-art
   funziona già; il pannello admin permette anche USB senza toccare il config).
2. **Prova piano B in LAN** con i relay locali su un vero PC della scuola.
3. **Monitoraggio relay pubblici**: se EMQX/HiveMQ degradano, l'ordine in
   `lim.config.js` è l'unico cambio necessario.
4. ~~Commento stale `diagnostics.html`~~ → corretto in `fix/lim-review-p1`
   (la diagnostica vive nel pannello admin di `lim.html`, protetto da PIN).
5. Eventuali export/report messaggi per la segreteria: NO per design (privacy) —
   lo store localStorage è capped e locale.

---

## 10 · Convenzioni del repo (rispettale)

- Commenti e UI in **italiano**; stile: header `/* ==== */` nei moduli con
  protocollo e scelte spiegate (questo file è la versione estesa).
- Commit: prefisso `lim:` / `hub:` / `vendor:` / `docs:`, messaggio in italiano
  con esiti test (es. «26/26»).
- **Mai committare**: `event.key`, `lim-link-LOCAL.txt`, screenshot QA
  (`qa-shots/` gitignorato), `tools/` (debug).
- Path relativi sempre (il sito vive in una subpath di Pages).
- Nessuna CDN runtime; nuove dipendenze solo vendorizzate o dev-only.

---

*Se Claude riceve un messaggio su questo progetto: questo file + `SETUP_LIM.md`
+ `REPORT_LIM.md` + i commenti header dei moduli contengono tutto il contesto.
La repo è pubblica e il sito è live: la manutenzione normale è
clone → `npm install` → test → push su `main` (deploy automatico).*