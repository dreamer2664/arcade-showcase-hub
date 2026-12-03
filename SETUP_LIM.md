# SETUP_LIM — «Scrivi sulla LIM» · guida completa

Funzione **LIM** (Large Interactive Monitor): i PC del laboratorio permettono ai
visitatori di scrivere un messaggio che appare, cifrato e filtrato, sulla LIM
dell'aula (proiettore/fullscreen). Zero accounts, zero installazioni sui PC,
chiave evento monouso per ogni evento.

```
 PC laboratorio (index.html)          Internet (443)              PC LIM (lim.html)
┌────────────────────────┐      ┌──────────────────────┐      ┌────────────────────┐
│ scheda "SCRIVI SULLA   │ AES- │ MQTT  wss :8084/8083 │      │ riceve, filtra,    │
│ LIM" → invio           │─GCM─▶│ ntfy  HTTPS :443     │─AES─▶│ ACK, mostra a      │
│ ACK "✨ apparso! ✨"    │◀─────│ (failover automatico)│◀─────│ ticker + heartbeat │
└────────────────────────┘      └──────────────────────┘      └────────────────────┘
```

- **Cifratura end-to-end AES-GCM 256** derivata dalla chiave evento (mai in
  chiaro sui relay, mai nei topic, mai nei log): chi non ha la chiave non vede
  né i messaggi né il contenido.
- **Trasporti intercambiabili con failover**: 3 broker MQTT pubblici (EMQX,
  HiveMQ, Mosquitto — tutti su WebSocket **sicuro 443/8084/8884**) + **ntfy.sh
  su HTTPS 443** come ultima spiaggia. Se la scuola blocca una porta, il
  sistema cede da solo al trasporto successivo (verificato dai test).
- **Filtraggio lato LIM** (l'autorità): lista negativa/positiva, lunghezza,
  rate-limit per PC (30 s), pause dall'admin, dedup esatto.
- **Consegna con ACK**: l'hub ritenta su un altro trasporto finché la LIM non
  conferma; senza conferma l'utente vede un errore onesto, mai un falso «inviato».

---

## 1 · Deploy (one-click, GitHub Pages)

Il repository è già pronto: il workflow **`.github/workflows/pages.yml`**
pubblica l'intero sito (hub + `lim.html` + config + vendor mqtt) come statico.

1. Sul repo GitHub → **Settings → Pages → Source: «GitHub Actions»**.
2. Push su `main` (o Actions → «Deploy to Pages» → *Run workflow*): in ~1 minuto
   il sito è su `https://dreamer2664.github.io/arcade-showcase-hub/`.
3. Verifica: apri `…/index.html` (hub) e `…/lim.html` (deve dire
   «In attesa della chiave evento»).

> Nessuna chiave nei link del sito pubblico: la chiave evento si genera **il
> giorno dell'evento** (§2) e viaggia solo nel fragment `#k=…` dei link
> stampati dal genatore — il browser non lo invia a nessun server.

## 2 · Giorno dell'evento (3 comandi)

Sul **PC dell'organizzatore** (con la repo clonata, oppure copia la cartella):

```bash
npm install                      # solo la prima volta (playwright serve per i test, non per l'evento)
node scripts/make_event_links.mjs   # genera event.key (gitignorato) + lim-link-LOCAL.txt
```

Lo script stampa i link pronti da copiare (esempio):

```
▶ PC LIM (proiettore):   https://dreamer2664.github.io/arcade-showcase-hub/lim.html#k=<CHIAVE>
▶ PC LABORATORIO:        https://dreamer2664.github.io/arcade-showcase-hub/index.html#k=<CHIAVE>
```

- **PC LIM**: apri il link, **F11** (fullscreen). La LIM è pronta: riceve e mostra.
- **Ogni PC del laboratorio**: apri il link HUB (stessa chiave) → scheda
  **«SCRIVI SULLA LIM»** → nome + messaggio → «Scriviamo insieme ▶».
  La chiave resta in `localStorage` del PC: ai visitatori successivi basterà
  riaprire `index.html` senza chiave.
- **Chiave nuova per evento nuovo**: `node scripts/make_event_links.mjs --new-event`
  (il vecchio topic muore con la vecchia chiave; `--reuse-event` riusa la chiave
  corrente per più sessioni dello stesso evento).

> **Senza server locale / senza Node sul PC LIM?** Va benissimo GitHub Pages:
> `lim.html` e `index.html` sono 100% statici. Il server locale serve solo per
> prove offline (§4).

### Pannello admin LIM (nascosto)

Tripla click sul contatore messaggi in basso a sinistra → pannello admin:
**DIAGNOSTICA RELAY** (ping a ogni trasporto, ~5 s), **PAUSA** (blocca ricezione
con messaggio gentile ai PC), statistiche. `Esc` chiude.

## 3 · Firewall scolastico: cosa succede e piano B

| Scenario | Risultato |
|---|---|
| MQTT bloccato, ntfy.sh libero | invio cede da solo a ntfy (443) — **testato** |
| solo 443 in uscita | ntfy.sh regge (POST + SSE su 443); ~250 msg/giorno condividendo un solo IP scuola |
| TUTTO bloccato | la LIM resta «offline»: i PC vedono il blocco e riprovano da soli; **piano B**: relay nella LAN (§4) |

La **diagnostica** (admin → DIAGNOSTICA RELAY) mostra Verde/Rosso per ogni
trasporto: se tutto è Rosso, la rete blocca i relay → usa il piano B.

### Piano B — relay nella LAN della scuola (zero internet)

Due script già nel repo, pensati per girare su un PC della scuola (Node 18+):

```bash
node scripts/local-mqtt-relay.mjs 8084    # broker MQTT (aedes) su ws://IP-SCUOLA:8084/mqtt
node scripts/local-ntfy-relay.mjs 8788    # mock ntfy-compatible (POST + SSE) su http://IP-SCUOLA:8788
```

Poi in `lim.config.js` (sezione `transports`) metti in cima i relay LAN con
l'IP del PC-relay, ad es. `ws://192.168.1.50:8084/mqtt` e `http://192.168.1.50:8788`,
e pubblica la repo (anche solo via `python3 -m http.server`) ai PC del laboratorio.
I PC LIM e i PC laboratorio devono raggiungerlo in LAN. *(I test automatici usano
già questi relay per simulare il firewall.)*

## 4 · Sviluppo e test (dal PC sviluppatore)

```bash
npm run dev               # server statico su http://localhost:8765 (hub + LIM)

npm run test:lim:unit     # 114 check unitari: crypto, filtro, rate-limit, dedup, store
npm run test:lim          # 26 test integrazione Playwright: relay locali, ACK, failover,
                          #   rate-limit, filtro, pausa, admin, diagnostica, reconnect
npm run test:lim:soak     # 13 check: 2000 msg × 2 trasporti, memoria piana, kill/restart relay
npm run test:lim:e2e      # 13 check: 30 publisher concorrenti + 30 contesti browser reali
npm run test:lim:fw       # 15 check: firewall simulato + 443 REALE (ntfy.sh) + 2 origini
                          #   (usa internet: 4 POST pubblici, traffico leggerissimo)
npm test                  # 50 test hub (fase 1: slot, viewer, pipeline)
node scripts/sync_hub.mjs --validate
```

Prerequisiti dei test Playwright: `npx playwright install chromium` (una volta).
I test LIM avviano/fermano da soli i relay locali su :8084/:8788; se una porta è
occupata da un processo vecchio, uccidilo prima (`test:lim:fw` usa :8765/:8766/:8788).

## 5 · Struttura dei file LIM

```
lim.html                  pagina LIM (fullscreen, ticker, admin)
css/lim.css               stile LIM
js/lim/lim-crypto.js      derive chiave→(topicId, AES-GCM), seal/open envelope
js/lim/lim-filter.js      filtro contenuti (negativo/positivo/lunghezza)
js/lim/lim-transport.js   adapter MQTT + ntfy con stato/failover
js/lim/lim-client.js      lato PC: invio con ACK, heartbeat, limOnline()
js/lim/lim-receiver.js    lato LIM: ricezione, dedup, rate-limit, store, ACK, heartbeat
js/lim/lim-hub.js         scheda "SCRIVI SULLA LIM" dentro index.html
js/lim/lim-page.js        bootstrap lim.html + pannello admin + diagnostica
lim.config.js             config unica (trasporti, limiti, filtro) — script classico
vendor/mqtt/              bundle mqtt.js per il browser (nessun CDN a runtime)
scripts/local-mqtt-relay.mjs / local-ntfy-relay.mjs   relay LAN per test/piano B
scripts/make_event_links.mjs                         genatore chiave+link evento
event.key, lim-link-LOCAL.txt                         gitignorati (chiavi evento)
```

## 6 · Sicurezza (in breve)

- Chiave evento 128 bit CSPRNG; da essa derivati separati per topic e cifratura.
- Envelope `{v, id, ts, c}` con `c = nonce || AES-GCM ciphertext`: integrità
  garantita (GCM), replay rilevato dal dedup `id`, clock fuori finestra scartato.
- La chiave non compare mai in topic, URL inviati ai server, log o storage remoto;
  il fragment `#k=…` non lascia il browser.
- Rate-limit per PC (30 s) e globale; store LIM capped (100 messaggi mostrati,
  500 id dedup, heap piana su soak 2000 msg).
- I relay pubblici vedono solo ciphertext su topic pseudo-casuali per evento.