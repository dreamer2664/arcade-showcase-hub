# REPORT_LOOP_BUDGET — limiti del sistema LIM espressi in LOOP

Data: 3 dicembre 2026 · Branch `feature/admin-free` · Modello rigenerabile:
`node scripts/loop_budget.mjs [--T ore] [--json]` · Validazione:
`npm run test:loop` (12/12, mock con limiti reali, coincidenza ±2% — misurata
**esatta**: 250/250, 125/125, 60/60).

---

## 1 · Definizione

**1 LOOP** = un messaggio che completa il ciclo PC → LIM: l'hub pubblica, la
LIM lo accetta (decifra, valida, filtra, rate-limit), lo mostra e rimanda
l'ACK `ok:true`, e l'hub lo riceve.

Messaggi **rifiutati, duplicati o senza ACK NON sono loop**: consumano risorse
e sono overhead (la LIM li conta in `state.stats`: filtered, dup, ratelimited…).

Sul trasporto ntfy l'hub è *publish-only* (non ascolta l'ACK): li l'esito onesto
è «inviato, conferma non disponibile». Da qui **due modi**:

- **mode A** (design attuale): la LIM **salta** l'ACK su ntfy
  (`ntfy.skipAckWhenPublishOnly`) → **c = 1 messaggio per loop** (inoltro l'ACK
  brucerebbe quota a nulla);
- **mode B** (ipotesi, non implementata): l'hub ascolta `ack` su ntfy →
  c = 2 messaggi per loop **e +1 SSE per ogni pagina hub**.

## 2 · Risorse, quote, costi (fonti verificate)

| Risorsa | Q (quota) | Finestra | c_R per loop (mode A) | Fonte |
|---|---|---|---|---|
| ntfy — messaggi | 250 / IP / giorno | 86400 s (reset midnight UTC) | 1 msg | header `ratelimit-policy "messages";q=250;w=86400` **misurato 2 dic 2026** (in `lim.config.js`) + docs |
| ntfy — richieste | 60 a bucket, ρ = 12/min (= 1/5 s) | 300 s | 1 req | header `"requests";q=60;w=300` (misurato) + server.yml (`burst 60`, `replenish 5s`) |
| ntfy — SSE | 30 concorrenti / IP | — | 0 (mode A) / 1 per hub (mode B) | docs ufficiali |
| ntfy — banda | 200 MB / 24 h | 86400 s | ~420 B | docs (ntfy.sh) |
| ntfy — msg max | 4096 B | — | envelope ~340 B ≪ 4096 ✓ | docs |
| MQTT pubblici (EMQX/HiveMQ/Mosquitto) | **NON DOCUMENTATO** (quote anonymous) | — | 2 publish QoS0 su connessione già aperta | docs ufficiali (assenza quota pubblicata); latenze misurate 2 dic: connect 319–713 ms, eco 497–1148 ms |
| interno — globalPerMin | 20 accettati/min | 60 s | 1 | `lim.config.js` (receiver = autorità) |
| interno — perClientMs | 1 ogni 30 s per PC | 30 s | 1 | `lim.config.js` |
| interno — seenMax/storeMax | 500 id / 100 msg | — | — (tetti di **memoria**, non quote) | `lim.config.js` |
| GitHub Pages | ~100 GB/mese (soft) | mese | ~1.7 MB per PC (1 volta/giorno) | docs Pages — **solo controllo** |

Nota metodo: gli header `RateLimit-Policy` di ntfy.sh **non** arrivano su 200/404
(verificato con curl il 3 dic): la fonte primaria è la misura del 2 dicembre
(tramite 429) già annotata in `lim.config.js`, coerente con docs + server.yml.
Sui broker pubblici **nessuno stress**: nessuna misura oltre connessioni ed eco
singole già annotate.

## 3 · Overhead fisso f_R (per T ore di evento)

| f | Formula | Valore (T=4 h) |
|---|---|---|
| heartbeat LIM su ntfy (solo con MQTT giù) | 3600·T/gap · c.msg | gap 60 s → **240 msg**; gap adattivo 300 s → **48 msg** |
| heartbeat su MQTT | 360/h (heartbeatMs 10 s) | quota sconteggiata (broker non documentato): f = 0 loop |
| keepalive MQTT | 1 ogni 25 s | idem: f = 0 loop |
| probe (TEST RETE) | on-demand | irrilevante |

**Protezione nel codice** (non solo modello): oltre il 50% della quota giornaliera
ntfy il receiver allarga il gap dell'heartbeat a 5 min (`lim-receiver.js`), e il
budget client-side del transport reserva `hbReserve` 40 messaggi.

## 4 · Loop disponibili (T = 4 h, safety 0.5)

L_max(R) = floor((Q_R − f_R·T)/c_R) · L_burst = B/c_R · L_sostenuti = ρ/c_R

| Scenario | Via | L_max (loop) | Collo di bottiglia | Pianificati (×0.5) |
|---|---|---|---|---|
| Tutti i trasporti sani | MQTT (ntfy solo riserva) | **4800** | interno globalPerMin (20/min) | **2400** |
| Solo ntfy (MQTT bloccato), hb 60 s | ntfy publish-only | **10** ⚠ | messaggi/giorno | 5 |
| Solo ntfy, hb adattivo 300 s | ntfy publish-only | **202** | messaggi/giorno | **101** |
| Solo MQTT | MQTT diretto | **4800** | interno globalPerMin (20/min) | **2400** |

Dettagli ntfy (mode A): burst istantaneo L_burst = **60 loop**; sostenuti
12/min = 2880 in 4 h (non vincolanti); banda 200 MB ≈ 476k loop (non vincolante);
SSE mode A = 2 (in+probe della LIM) ≤ 30 ✓. **Mode B con 30 hub: SSE 32/30 →
SFORA (design bug)**: il mode B regge solo con ≤ 28 PC hub, e allora L_max =
77 loop (f=96, c=2).

Caso limite dichiarato (punto 3 del requisito): **T = 8 h con hb 60 s →
L_max = −230: NEGATIVO = bug di design** — a 1 heartbeat/min la quota ntfy
regge ~3,5 h di evento. Con l'heartbeat adattivo a 300 s: 154 loop (positivo).
Il codice già implementa l'adattamento; il modello lo documenta.

## 5 · Domanda attesa e margini

Parametri (config `budget{}`): 30 PC · turni 15 min · T come parametro ·
assumption **8 visitatori/PC/ora** · 1 loop/visitatore (base), 3 (stress) ·
safety **0.5** (IP scuola condiviso, relay pubblici senza garanzie: non
pianificare oltre il 50% della quota).

T = 4 h → 960 visitatori: **D_base = 960 loop**, **D_stress = 2880 loop**.

| Scenario | Margine base | Margine stress |
|---|---|---|
| MQTT (trasporti sani) | **2.5×** | 0.83× |
| Solo ntfy, hb 60 s | 0.01× | ~0× |
| Solo ntfy, hb 300 s | **0.11×** | 0.04× |

T = 8 h → D_base = 1920, D_stress = 5760: MQTT 5× base / 1.7× stress (pianificati
4800); ntfy hb 300 s 0.08× base.

## 6 · Lettura onesta dei risultati

1. **Con MQTT sano il sistema regge tutto**: 2400 loop pianificati vs 960 base
   (2.5×). Lo stress (2880) supera il pianificato (0.83×): se l'evento è davvero
   stress, alzare `globalPerMin` (interno, nostro) — i broker pubblici non hanno
   quote documentate ma le latenze misurate sono comode.
2. **ntfy.sh da solo NON è un canale per 30 PC**: ~101 loop pianificati in 4 h
   (0.11× della domanda base). È la **rete di sicurezza del 443** per eventi
   piccoli o per qualche ora di fallback, non il canale primario di un open day.
3. **Il collo di bottiglia operativo è interno** (globalPerMin 20/min), non i
   relay: è una scelta (la LIM è l'autorità) ed è alzata/abbassabile in config.
4. **La riserva di emergenza** (`budget.emergencyReserveLoops: 30`) su ntfy è
   strutturalmente protetta: i trasporti principali (MQTT) non consumano quota
   ntfy se non quando sono tutti giù — e allora ntfy *è* l'emergenza. Il
   pannello admin LIM mostra in tempo reale loop totali/per trasporto, barra
   ntfy (msg oggi vs cap−riserva), rate-limit interno, avviso sotto il 25%.

## 7 · Validazione (punto 7 del requisito)

`npm run test:loop` — mock `local-ntfy-relay.mjs` con limiti reali
(`NTFY_MOCK_LIMITS=1`, `NTFY_MOCK_DAILY`, `NTFY_MOCK_REFILL_MS`):

| Test | Misurato | Modello | Esito |
|---|---|---|---|
| loop mode A prima del 429 (DAILY=250) | **250** | 250 | ±2% ✓ (esatto) |
| loop mode B prima del 429 (DAILY=250) | **125** | 125 | ±2% ✓ (esatto) |
| loop burst prima del 429 (refill reale 1/5 s) | **60** | 60 | ±2% ✓ (esatto) |
| hb 60 s T=4h → daily | 10 | 10 | ✓ |
| hb 300 s T=4h → daily | 202 | 202 | ✓ |
| T=8h hb 60s → daily | −230 | design bug dichiarato | ✓ |
| mode B 30 hub → SSE | 32/30 | design bug dichiarato | ✓ |

## 8 · Non testabile qui (richiede Windows/evento reale)

- Limiti **reali** di ntfy.sh e dei broker pubblici nel momento dell'evento
  (il modello usa misure del 2 dic + docs; i relay pubblici possono cambiare).
- Comportamento dell'IP condiviso della scuola: se altri servizi usano lo
  stesso IP, la quota ntfy è condivisa **ancora di più** (il safety 0.5 copre
  solo in parte).
- UAC/firewall/policy dei PC (vedi SETUP_SENZA_ADMIN.md §checklist).