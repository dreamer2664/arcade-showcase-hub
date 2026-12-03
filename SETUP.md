# SETUP — Istruzioni complete (Hub Arcade + LIM)

Progetto: **Hub Interattivo Open Day — Liceo Alfredo Casardi, Barletta**
Repo: `https://github.com/dreamer2664/arcade-showcase-hub` (pubblico)
Sito già pubblicato: **https://dreamer2664.github.io/arcade-showcase-hub/**

Due applicazioni nella stessa repo:

| App | Pagina | Cosa fa |
|---|---|---|
| **Hub** (PC laboratorio) | `index.html` | Hub arcade a 7 station (giochi HTML, cartolina, viewer 3D) + scheda **«SCRIVI SULLA LIM»** |
| **LIM** (proiettore) | `lim.html` | Riceve i messaggi dei PC, cifrati e filtrati, e li mostra in fullscreen (Hall of Fame + video) |

---

## 1 · Usare il sito GIÀ PUBBLICATO (zero installazioni)

Il sito è online su GitHub Pages. Serve solo un browser.

- **Hub**: apri `https://dreamer2664.github.io/arcade-showcase-hub/index.html` → F11 per il fullscreen.
- **LIM**: apri il **link evento** (vedi §3) che finisce con `lim.html#k=<CHIAVE>` → F11.

> La LIM senza chiave mostra «In attesa della chiave evento»: è normale, la
> chiave si genera il giorno dell'evento e sta solo nel link.

## 2 · Installazione da zero (sviluppo / PC organizzatore)

Serve **Node.js 18+** (https://nodejs.org, LTS) e **Git** (su Windows: git-scm.com).

```bash
git clone https://github.com/dreamer2664/arcade-showcase-hub.git
cd arcade-showcase-hub
npm install                          # dipendenze di sviluppo (test) — una sola volta
npx playwright install chromium      # solo se vuoi eseguire i test — una sola volta
npm run dev                          # server locale su http://localhost:8765
```

Apri `http://localhost:8765/index.html` (hub) e `http://localhost:8765/lim.html`.

**Windows, senza Node** (solo per l'hub, dati locali): doppio click su
`avvia_hub.bat` → server locale + browser.

## 3 · Giorno dell'evento (procedura LIM, 3 passi)

Su **un PC con Node** (quello dell'organizzatore, anche portatile):

```bash
cd arcade-showcase-hub
node scripts/make_event_links.mjs --new-event     # chiave NUOVA per ogni evento
```

Lo script stampa i link (e li salva in `lim-link-LOCAL.txt`, gitignorato):

```
▶ PC LIM (proiettore):  …/lim.html#k=<CHIAVE>     → apri e premi F11
▶ PC LABORATORIO:       …/index.html#k=<CHIAVE>   → scheda «SCRIVI SULLA LIM»
```

1. **PC LIM**: apri il link LIM, F11. Aspetta il pallino verde dei relay.
2. **PC del laboratorio**: apri il link HUB (stessa chiave). La chiave resta in
   `localStorage`: ai visitatori successivi basta riaprire `index.html` senza chiave.
3. I visitatori scrivono nome (max 12 car.) + messaggio (max 30 car.) →
   «Scriviamo insieme ▶» → compare sulla LIM con l'ACK «✨ Apparso sulla LIM! ✨».

- **Chiave nuova per evento nuovo**: `--new-event`. Stesso evento su più sessioni:
  `--reuse-event` (o niente flag: riusa `event.key`).
- **NON committare e NON pubblicare** `event.key` / `lim-link-LOCAL.txt`: sono
  gitignorati e contengono la chiave.
- Pannello **admin LIM** (nascosto): tripla click sul contatore messaggi in basso
  a sinistra → diagnostica relay (Verde/Rosso per trasporto), pausa invii, svuota,
  scegli video da USB. `Esc` per chiudere.

## 4 · Test automatici

```bash
npm run test:lim:unit     # 114/114  — crypto, filtro, rate-limit, dedup, store
npm run test:lim          #  26/26   — integrazione Playwright con relay locali
npm run test:lim:soak     #  13/13   — 2000 messaggi × 2 trasporti, memoria
npm run test:lim:e2e      #  13/13   — 30 publisher + 30 browser concorrenti
npm run test:lim:fw       #  15/15   — firewall simulato + 443 reale (ntfy.sh)
npm test                  #  50/50   — regressione hub (fase 1, ~13 min)
node scripts/sync_hub.mjs --validate
```

I test LIM avviano/fermano da soli i relay locali (`:8084` MQTT, `:8788` ntfy).
Se una porta risulta occupata da un processo vecchio, chiudilo prima.
`test:lim:fw` usa internet (4 POST pubblici su ntfy.sh, traffico minimo).

## 5 · Firewall scolastico / piano B

| Scenario | Comportamento |
|---|---|
| MQTT bloccato, 443 libero | il sistema cede **da solo** a ntfy.sh (HTTPS 443) — testato |
| Solo 443 in uscita | ntfy.sh regge (~250 msg/giorno/IP condiviso dalla scuola) |
| Tutto bloccato | **piano B**: relay nella LAN della scuola (sotto) |

**Piano B — relay in LAN** (un PC della scuola fa da relay, zero internet):

```bash
node scripts/local-mqtt-relay.mjs 8084    # broker MQTT (aedes)  → ws://IP-SCUOLA:8084/mqtt
node scripts/local-ntfy-relay.mjs 8788    # mock ntfy-compatible → http://IP-SCUOLA:8788
```

Poi in `lim.config.js` → `transports`, metti in cima le URL LAN (es.
`ws://192.168.1.50:8084/mqtt` e `http://192.168.1.50:8788`) e pubblica la repo
ai PC del laboratorio. LIM e PC devono raggiungere il relay in LAN.

## 6 · Documentazione

| File | Contenuto |
|---|---|
| `README.md` | panoramica repo + avvio rapido |
| `SETUP.md` | **questo file** — setup completo |
| `SETUP_LIM.md` | guida operativa LIM approfondita (protocollo, firewall, sicurezza) |
| `REPORT_LIM.md` | report test: matrice, esiti, bug trovati e corretti |
| `HANDOFF_PER_CLAUDE.md` | handoff tecnico dettagliato per chi continua (AI/dev) |
| `PIPELINE_AGGIORNAMENTO.md` | come aggiornare giochi/ZIP/glb/avatar |

## 7 · Deploy (già fatto, per memoria)

GitHub Pages è già attivo con **Source: GitHub Actions** (abilitato via API il
2 dic 2026) e il workflow `.github/workflows/pages.yml` pubblica automaticamente
a ogni push su `main`. Verifica fatta: sito live, tutti gli asset LIM a HTTP 200,
`event.key` e `lim-link-LOCAL.txt` a HTTP 404 (mai pubblicati).