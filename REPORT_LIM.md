# REPORT_LIM — «Scrivi sulla LIM» · report finale

Data: 2 dicembre 2026 · Branch `feature/lim-messages` · Tutti i test riproducibili
da `/home/user/hub` (vedi §6). Screenshot in `/home/user/qa-shots/`.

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
| Unit | `npm run test:lim:unit` | **114/114** | ~2 s | crypto round-trip+tamper, filtro IT/EN, rate-limit, dedup, store cap, heartbeat, envelope malformati |
| Integrazione | `npm run test:lim` | **26/26** | ~48 s | relay locali, invio→ACK, failover MQTT↔ntfy, dedup cross-trasporto, filtro/pausa/rate-limit live, XSS, persistenza chiave, diagnostica, reconnect |
| Soak | `npm run test:lim:soak` | **13/13** | ~19 s | 2000 msg × 2 trasporti in 5.4 s: zero perdite, dedup esatto (dup=2000), DOM ≤40, store ≤100, seen ≤500, **heap piana 15.4 MB**, kill/restart relay → reconnect automatico |
| E2E 30 PC | `npm run test:lim:e2e` | **13/13** | ~22 s | fase 1: 30 publisher MQTT concorrenti (60 msg simultanei); fase 2: 30 contesti Chromium reali (3 onde ×10) con ACK; 120 msg totali: zero perdite/dup, ordine per-PC, zero pageerror |
| Firewall/443 | `npm run test:lim:fw` | **15/15** | ~14 s | fase A: MQTT su porta bloccata → failover automatico a ntfy, diagnostica Rosso/Verde; fase B: **ntfy.sh pubblico (443) da due origini diverse** (`localhost:8765` ↔ `127.0.0.1:8766`), 3/3 messaggi, latenza media **213 ms**, heartbeat LIM→PC osservato via SSE; fase C: grep percorso messaggio senza localhost/IP-LAN |
| Hub (regressione) | `npm test` | **50/50** | ~13 min | fase 1 invariata (slot, viewer 3D, pipeline): nessuna regressione |
| Pipeline | `node scripts/sync_hub.mjs --validate` | exit 0 | ~1 s | `projects.config.js` valido |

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
  i link generati stanno in `lim-link-LOCAL.txt`, gitignorato).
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
npm run test:lim:e2e && npm run test:lim:fw      # fw usa internet (4 POST a ntfy.sh)
npm test                                          # regressione hub (13 min)
```

I test LIM avviano/fermano da soli i relay locali (`:8084`, `:8788`); prima di una
nuova esecuzione uccidere eventuali relay residui su quelle porte.

## 7 · Unico passo manuale residuo

Pubblicare su GitHub Pages: **Settings → Pages → Source: «GitHub Actions»**
(il workflow `pages.yml` è già nel repo; il deploy parte al primo push su `main`
o a mano da Actions). La chiave evento si genera il giorno dell'evento con
`node scripts/make_event_links.mjs` — mai committare `event.key`.