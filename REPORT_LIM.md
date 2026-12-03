# REPORT_LIM — «Scrivi sulla LIM» · report finale

Data: 2 dicembre 2026 · Branch `feature/lim-messages` + review `fix/lim-review-p1`
· Tutti i test riproducibili da `/home/user/hub` (vedi §6). Screenshot in
`/home/user/qa-shots/`.

---

## 1 · Cosa è stato costruito

| Componente | File | Funzione |
|---|---|---|
| Crittografia evento | `js/lim/lim-crypto.js` | chiave 128 bit CSPRNG → HKDF → (topicId 16 char, AES-GCM 256); envelope `{v,id,ts,c}` sigillato/aperto |
| Moderazione | `js/lim/lim-filter.js` | filtro IT+EN (negativo/positivo, omaggi), whitelist nomi italiani, lunghezze — applicato dalla LIM (autorità) |
| Trasporti | `js/lim/lim-transport.js` | adapter MQTT (mqtt.js 5.17 vendorizzato, WebSocket sicuro) + ntfy (HTTPS/SSE+polling); stato `connecting/online/offline`, subscribe selettivo (tetto 6 connessioni browser) |
| Client PC | `js/lim/lim-client.js` | invio con **ACK e failover** tra trasporti, heartbeat LIM → `limOnline()`, blocco invio se LIM offline |
| Receiver LIM | `js/lim/lim-receiver.js` | ricezione, **dedup esatto** (race-safe), rate-limit per PC (30 s) e globale, finestra anti-replay, store capped, ACK, heartbeat, pausa admin |
| Pagina LIM | `lim.html` + `js/lim/lim-page.js` + `css/lim.css` | fullscreen proiettore: ticker, hall of fame, overlay chiave, wake lock, admin nascosto (triple click) con **diagnostica relay Verde/Rosso** |
| Scheda hub | `js/lim/lim-hub.js` | «SCRIVI SULLA LIM» in `index.html`: on-demand, cooldown per PC, stato connessione, messaggi gentili |
| Config unica | `lim.config.js` | trasporti (EMQX/HiveMQ/Mosquitto wss + ntfy.sh 443), limiti, filtro — script classico, override per test |
| Link evento | `scripts/make_event_links.mjs` | genera `event.key` (gitignorato) + 4 link con `#k=…` (fragment: non passa dai server) |
| Relay LAN | `scripts/local-mqtt-relay.mjs`, `local-ntfy-relay.mjs` | aedes 1.2 + websocket-stream / mock ntfy-compatible: test automatici + piano B firewall |
| Deploy | `.github/workflows/pages.yml` | one-click GitHub Actions → Pages (statico, zero backend) |

## 2 · Matrice test (stato finale: tutto verde)

| Suite | Comando | Esito | Durata | Cosa copre |
|---|---|---|---|---|
| Unit | `npm run test:lim:unit` | **123/123** | ~2 s | crypto round-trip+tamper, filtro IT/EN, rate-limit, dedup, store cap, heartbeat, envelope malformati, **vettori RFC 5869 A.1/A.2/A.3**, **clock-offset ± (ACK `{why:clock,limTs}`)**, ts vincolato all'header AAD |
| Integrazione | `npm run test:lim` | **26/26** | ~48 s | relay locali, invio→ACK, failover MQTT↔ntfy, dedup cross-trasporto, filtro/pausa/rate-limit live, XSS, persistenza chiave, diagnostica, reconnect |
| Soak | `npm run test:lim:soak` | **13/13** | ~19 s | 2000 msg × 2 trasporti in 5.4 s: zero perdite, dedup esatto (dup=2000), DOM ≤40, store ≤100, seen ≤500, **heap piana 15.4 MB**, kill/restart relay → reconnect automatico |
| E2E 30 PC | `npm run test:lim:e2e` | **13/13** | ~22 s | fase 1: 30 publisher MQTT concorrenti (60 msg simultanei); fase 2: 30 contesti Chromium reali (3 onde ×10) con ACK; 120 msg totali: zero perdite/dup, ordine per-PC, zero pageerror |
| Firewall/443 | `npm run test:lim:fw` | **15/15** | ~14 s | fase A: MQTT su porta bloccata → failover automatico a ntfy, diagnostica Rosso/Verde; fase B: **ntfy.sh pubblico (443) da due origini diverse** (`localhost:8765` ↔ `127.0.0.1:8766`), 3/3 messaggi, latenza media **213 ms**, heartbeat LIM→PC osservato via SSE; fase C: grep percorso messaggio senza localhost/IP-LAN |
| **Budget ntfy** (nuovo) | `npm run test:lim:budget` | **7/7** | ~9 s | mock con i limiti REALI di ntfy.sh (bucket+refill, 250/giorno, 30 SSE, SSE-drop): 429+`Retry-After` → `relay-saturated` senza retry infiniti; cap client → `relay-budget` prima di toccare il relay; SSE rotto → mai `offline`, invio comunque possibile; heartbeat solo-ntfy con budget ≥60 s |
| **Admin-free** (branch `feature/admin-free`) | `npm run test:admin` | **15/15** | ~35 s | Chromium `launch()` NUDO (zero flag speciali), profilo pulito per scenario: chiave da `#k=`, da campo manuale (spazi+trattino lungo normalizzati), dopo azzeramento storage a metà evento; PIN+chiave grande+`.url` nel pannello LIM; Service Worker offline-reload+cleanup; server.ps1 loopback se pwsh (altrimenti dichiarato non testabile) |
| **Audit admin-free** | `npm run audit:admin-free` | **pass** | ~3 s | fail su pattern vietati (netsh/RunAs/HKLM/schtasks/certutil/0.0.0.0/listen() senza host/prefissi HttpListener +/*, flag browser, file://…); runtime `ss -ltn`: static-server e relay SOLO 127.0.0.1 |
| **Loop budget** | `npm run test:loop` | **12/12** | ~3 s | validazione ±2% del modello in LOOP sul mock con limiti reali (mode A 250/250, mode B 125/125, burst 60/60 — esatti) + asserzioni modello (hb 60 vs 300 s, caso negativo dichiarato, mode B SSE 32/30) |
| Hub (regressione) | `npm test` | **50/50** | ~13 min | fase 1 invariata (slot, viewer 3D, pipeline): nessuna regressione |
| Pipeline | `node scripts/sync_hub.mjs --validate` | exit 0 | ~1 s | `projects.config.js` valido |

## 2-bis · La review (P1→P2→P3) in una tabella

| Punto | Problema | Fix | Verifica |
|---|---|---|---|
| P1-1 | ntfy.sh ha tetti REALI per IP (60 req/bucket+1/5s, 250 msg/giorno, 30 SSE — verificati su server.yml/docs): un evento grande li saturava e il relay smetteva di rispondere senza preavviso | Budget client-side (`dailyMsgCap`/`hbReserve`/429+`Retry-After`→`exhaustedUntil`), hub publish-only su ntfy, polling budget-calcolato, mock con limiti veri | `test:lim:budget` 7/7 |
| P1-2 | Orologi dei PC scolastici sfasati: messaggi scartati come «vecchi» o accettati col ts sbagliato | `clockOffset` stimato dall'heartbeat LIM, firma `ts+offset`, ACK `{why:clock,limTs}` → correzione+retry unico, finestre ±5 min | unit §8 (4 check) + receiver live |
| P1-3 | PC con profilo resettato: la chiave evento (localStorage) spariva | `avvia_hub.bat` legge `event.key` accanto allo script → link con `#k=…`; `apri-hub.url`/`apri-lim.url` sul desktop | test lim 26/26 (chiave da URL) |
| P1-4 | WebCrypto assente (http non-localhost, browser vecchi) → fallimenti muti | guard `crypto.subtle` in hub+LIM con messaggio chiaro; docs: secure context obbligatorio | fw fase C (grep), test lim |
| P2-5 | `ts` dell'envelope non vincolato: un manomesso passava l'header | AAD = `{v,id,ts}` dell'header: manomissione → `bad-key` | unit §6/§9 |
| P2-6 | HKDF non verificato contro standard | vettori RFC 5869 A.1/A.2/A.3 (PRK×3, OKM 42 byte, salt vuoto→32 zero) | unit §9 (5 check) |
| P2-7 | Hub apriva TUTTI i trasporti insieme (connessioni verso i relay pubblici) | UN trasporto attivo, failover pigro su publish fallito/assenza ACK, `connect()` all'apertura | test lim + fw |
| P2-8 | «HKDF nativo non supportato» dato per scontato | Verificato: `subtle.deriveKey` `{name:'HKDF'`} resta non supportato dai browser → HKDF a mano su HMAC nativo è la via portable (scelta motivata, non estetica) | nota docs |
| P2-9 | Pannello admin su lavagna touch: 3 click e chiunque pausa/svuota | PIN (hash sha256, `set_admin_pin.mjs`), lock 10 min/5 tentativi, idle 60 s, Ctrl+Shift+A | test lim+fw (PIN 2468) |
| P2-10 | `window.__LIM`/`__LIM_RECEIVER` esposti in produzione | hook solo con `?debug=1` | tutti i test usano `?debug=1` |
| P3-11 | Config: finestre/stili obsoleti, commenti porte sbagliati | limiti nuovi (±5 min, globale 20/min, abuse 8/30s→60s, `ntfyHbMinMs`, `connectWaitMs`), blocco `admin`, commenti corretti, override solo `?debug=1` | config smoke |
| P3-12 | Nessun test dei limiti | suite `test:lim:budget` + unit clock | — |

## 3 · Bug trovati dai test e corretti (il valore dei test)

1. **Heartbeat appeso su trasporto morto** (trovato dal test firewall): mqtt.js
   in stato DISCONNECTED *accoda* i publish (`queueQoS0`) e non chiama mai il
   callback → il beat sequenziale della LIM restava bloccato sul broker MQTT
   bloccato dal firewall e **non arrivava mai a ntfy**: la LIM sembrava offline
   proprio nello scenario che il failover doveva salvare. Fix triplo
   (`48dfb82`): publish rifiutato subito se `!client.connected`, timeout
   difensivo 5 s su ogni publish MQTT, beat in **parallelo** (`Promise.allSettled`).
2. **Race di dedup** (trovato dal soak): due copie simultanee dello stesso id
   (stesso msg via MQTT+ntfy) potevano superare entrambe il controllo `seen`
   → fix con Set `inFlight` attorno al path di accettazione (`0005618`).
3. **Crescita illimitata di `seen`** su sessioni lunghe → cap: oltre `seenMax`
   (500) il receiver elimina gli id più vecchi (`0005618`).
4. **Tetto connessioni browser** (~6 per origine): la LIM ascoltava tutti e 4 i
   topic → con 4 trasporti il 5° EventSource falliva in silenzio. Fix:
   subscribe **selettivo** (LIM solo `in`, hub solo `ack`+`hb`) (`ac88ccc`).
5. Tooling: aedes 1.x non accetta `ws` crudo (serve `websocket-stream`);
   il bundle mqtt.js vendorizzato in Node richiede `forceNativeWebSocket: true`
   (nei browser invariato); indice topic del mock ntfy (`parts[0]`).
6. **SSE che moriva in silenzio** (trovato dai test budget/fw): `onRaw` del
   client è async (apre la busta con WebCrypto) e un reject non gestito dentro
   l'`onmessage` dell'EventSource uccideva il trasporto senza errori visibili
   → `Promise.resolve(onRaw(...)).catch(...)` esplicito nel transport ntfy.
7. **Heartbeat invisibile all'hub via ntfy**: la LIM pubblica `hb` solo via
   MQTT (ntfy era publish-only) → con firewall l'hub non vedeva mai la LIM.
   Ora l'hub ascolta `hb` via SSE ntfy (un solo topic, budget-guardato) e la
   LIM pubblica l'heartbeat su ntfy solo se l'MQTT è giù, ≥60 s e `canSpend`.
   Stato onesto intermedio: `limState()` = `unknown` (invio possibile, non
   confermato) invece di «offline» falso o «online» non verificato.

## 4 · Evidence numeriche chiave

- **Concorrenza**: 30 publisher simultanei + 30 browser reali → 120/120 messaggi
  mostrati, 0 duplicati, 0 out-of-order per PC, 0 errori JS.
- **Throughput**: 4000 envelope (2000×2) in ~5.4 s ≈ 740 msg/s sul relay locale.
- **Latenza reale via 443** (ntfy.sh pubblico, origine A → origine B):
  213 ms medio (3 campioni: 211/221/208 ms).
- **Memoria**: heap JS stabile a 15.4 MB dopo 2000 msg × 2; DOM ticker ≤ 40 nodi.
- **Resilienza**: relay ntfy ucciso → LIM offline → riavviato → back online da solo.
- **Firewall simulato**: MQTT irraggiungibile → invio cedato a ntfy in automatico
  con ACK; diagnostica admin: MQTT Rosso, ntfy Verde.

## 5 · Sicurezza

- Chiave evento mai in chiaro sui relay, nei topic, negli URL inviati ai server
  (fragment `#k=`), nei log o nel codice committato (`event.key` gitignorato;
  i link generati stanno in `lim-link-LOCAL.txt` + `apri-*.url`, gitignorati).
- Envelope con **AAD `{v,id,ts}`**: il timestamp è vincolato alla firma —
  manomettere l'header senza la chiave → `bad-key` (verificato dai test).
- Pannello admin LIM con **PIN** (hash sha256 in config, mai in chiaro),
  lock dopo 5 tentativi, chiusura idle: la lavagna touch non è un pulsante
  pubblico per pausa/svuotamento. PIN di default `2468` → **cambiarlo prima
  dell'uso reale** (`node scripts/set_admin_pin.mjs <PIN>` + push).
- AES-GCM: integrità garantita; envelope manomessi/chave sbagliata → scartati
  in silenzio (test unit: tamper → `bad-key`).
- Anti-replay: dedup per `id` + finestra temporale `ts`; rate-limit per PC e globale.
- Nessuna CDN a runtime: mqtt.js è vendorizzato (`vendor/mqtt/`), il sito funziona
  anche in localStorage-only su Pages.
- Il percorso messaggio non contiene localhost/IP-LAN (verificato da grep nei test).

## 6 · Riproduzione

```bash
cd hub
npx playwright install chromium        # una sola volta
npm run test:lim:unit && npm run test:lim && npm run test:lim:soak
npm run test:lim:budget                # limiti ntfy (relay locali, ~9 s)
npm run test:lim:e2e && npm run test:lim:fw      # fw usa internet (4 POST a ntfy.sh)
npm test                                          # regressione hub (13 min)
```

Totale: **123+26+13+13+15+7+15+12+50 = 274 check** + audit admin-free, tutti verdi.

> Branch `feature/admin-free` (da `fix/lim-review-p1`): in più la versione
> **admin-free** (account studente, zero privilegi — vedi `SETUP_SENZA_ADMIN.md`)
> e il **budget in LOOP** (vedi `REPORT_LOOP_BUDGET.md` + `scripts/loop_budget.mjs`).

I test LIM avviano/fermano da soli i relay locali (`:8084`, `:8788`); prima di una
nuova esecuzione uccidere eventuali relay residui su quelle porte.

## 7 · Unico passo manuale residuo

Pubblicare su GitHub Pages: **Settings → Pages → Source: «GitHub Actions»**
(il workflow `pages.yml` è già nel repo; il deploy parte al primo push su `main`
o a mano da Actions). La chiave evento si genera il giorno dell'evento con
`node scripts/make_event_links.mjs` — mai committare `event.key`.