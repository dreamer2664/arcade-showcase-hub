# PIPELINE DI AGGIORNAMENTO — Hub Open Day Liceo Casardi

Obiettivo: **sostituire un gioco, attivare un placeholder o inserire le foto degli
autori in pochi secondi, senza mai rifare l'Hub.** L'unico file di controllo è
`projects.config.js`; lo script `scripts/sync_hub.mjs fa tutto il resto.

---

## 0) Struttura cartelle (prevedibile e fissa)

```
hub/
├── index.html                  ← shell dell'Hub (non si tocca per aggiornare i giochi)
├── projects.config.js          ← UNICO FILE DI CONTROLLO: autori + 7 progetti
├── css/hub.css · js/hub.js · js/glb-viewer.js · js/avatars.generated.js*
├── vendor/three + vendor/draco ← Three.js e decoder Draco locali (no CDN)
├── fonts/                      ← Press Start 2P + Space Mono (locali)
├── projects/
│   ├── html/                   ← i giochi standalone (ora + futuro roma-vs-ia.html)
│   ├── cartolina/              ← ZIP "Crea la tua Cartolina" estratto, INTATTO
│   ├── models/                 ← il .glb (drop-in: il viewer si auto-inquadra)
│   └── pixelizer/              ← cartella pronta per il 7° progetto
├── assets/
│   ├── thumbnails/             ← copertine reali generate dalla pipeline
│   ├── avatars/                ← icone circolari 128×128 degli autori (generate)
│   ├── avatars-src/            ← metti qui le FOTO REALI (carlo.jpg, francesco.png…)
│   └── art/                    ← grafica curata dei due placeholder "In arrivo"
├── scripts/                    ← sync_hub.mjs · capture_thumbnails.mjs · test_hub.mjs · static-server.mjs
├── avvia_hub.bat + server.ps1  ← doppio click su Windows: server locale + browser
└── PIPELINE_AGGIORNAMENTO.md   ← questo file
```
\* rigenerato automaticamente, non modificarlo a mano.

---

## 1) Sostituire un gioco HTML (versione migliorata)

1. Copia il nuovo file in `projects/html/` (stesso nome = fatto; nome nuovo = punto 2).
2. **Nome nuovo o file diverso?** Apri `projects.config.js` e cambia solo `path:`
   (e `title:`/`description:`/`controls:` se sono cambiati).
3. Rilancia:
   ```bash
   node scripts/sync_hub.mjs --thumbs <id>     # rigenera solo la thumbnail di quel gioco
   ```
4. Fatto. L'Hub usa sempre il file puntato in config: nessuna modifica al codice UI.

> Nota percorso: i giochi vengono serviti in `<iframe>` dalla stessa origine
> dell'Hub, quindi **tutti i loro asset devono essere relativi** (i 3 file attuali
> lo sono già: sono autonomi, zero CDN, zero 404 verificati).

## 2) Nuovo ZIP di "Crea la tua Cartolina"

```bash
node scripts/sync_hub.mjs --from-zip /percorso/Cartolina_Nuova.zip
```
Lo script: svuota `projects/cartolina/`, estrae il nuovo ZIP **intatto**,
individua l'entry-point web (`studio-v4/index.html`, fallback `index.html`),
riscrive automaticamente il `path` in `projects.config.js` e valida.
Se lo ZIP nuovo cambiasse struttura (cartella diversa da `studio-v4`), la
riscrittura fallback documentato a console: segui l'indicazione e rilancia
`node scripts/sync_hub.mjs --thumbs cartolina`.

> Se in una versione futura trovassi percorsi assoluti tipo `/assets/...` dentro
> `index.html`, trasformali in relativi (`assets/...`): lo script segnala i file
> mancanti ma i percorsi assoluti vanno corretti nel sorgente (il fix è di una
> riga di `sed`: `sed -i 's|"/assets|\"assets|g' index.html`).

## 3) Attivare "Roma vs IA" (placeholder → gioco reale, 5 secondi)

1. Copia il file in `projects/html/roma-vs-ia.html`.
2. In `projects.config.js`, nel blocco `roma-vs-ia` (commento guida in cima al file):
   ```js
   type: "placeholder",   →   type: "html",
   path: null,            →   path: "projects/html/roma-vs-ia.html",
   thumbnail: null,       →   thumbnail: "assets/thumbnails/roma-vs-ia.png",
   art: '...',            →   (rimuovi la riga)
   controls: [],          →   incolla i comandi reali (es. da keydown/keyup del codice)
   ```
3. ```bash
   node scripts/sync_hub.mjs --thumbs roma-vs-ia   # captura la thumbnail dal gioco vero
   node scripts/sync_hub.mjs                       # validazione + smoke-test finale
   ```
Idem per **"Foto in Pixel / NES"**: file in `projects/pixelizer/` (o
`projects/html/`), stesso switch, e quando l'autore è assegnato imposta
`authorId:` (es. `'carlo'`) invece di `null`.

## 4) Nuovo .glb (modello sostituito)

1. Sostituisci il file in `projects/models/` (stesso nome = drop-in perfetto)
   oppure aggiorna `path:` in config se il nome cambia (es. `_v8`).
2. **Niente altro da fare per la resa**: il viewer calcola bounding box, centro,
   scala e distanza camera **a runtime** ogni volta → anche se il nuovo modello
   cambia scala, mesh o proporzioni, resta centrato, dritto e inquadrato.
3. Se il nuovo .glb usa Draco (come l'attuale), il decoder è già vendorizzato in
   `vendor/draco/gltf/`. Se non lo usa, funziona comunque (il loader ignora il
   decoder non necessario).
4. Rigenera la thumbnail quando vuoi: `node scripts/sync_hub.mjs --thumbs glb-viewer`.

## 5) Foto reali di Carlo e Francesco → icone circolari

1. Copia le foto in `assets/avatars-src/` con il nome che inizia per id autore:
   `carlo.jpg` / `carlo.png` / `carlo.webp` · `francesco.jpg` …
   (formati accettati: png, jpg, jpeg, webp)
2. ```bash
   node scripts/sync_hub.mjs --avatars
   ```
   Lo script: ritaglio quadrato centrale → resize **128×128** →
   `assets/avatars/carlo.png` / `francesco.png` → aggiorna
   `js/avatars.generated.js`. L'hub mostra subito le foto vere nei badge di ogni
   card e nella barra superiore, **senza toccare una riga di UI**.
3. Fino ad allora (e se rimuovi la foto): badge placeholder circolare curato
   con iniziale e accento dell'autore — **mai immagini rotte, mai 404 in console**
   (l'hub legge solo il registro generato, non "sonda" file inesistenti).

## 6) Comando unico e smoke-test

```bash
node scripts/sync_hub.mjs        # valida config+file → avatar → thumbnail mancanti → smoke-test
node scripts/sync_hub.mjs --all  # come sopra ma rigenera TUTTE le thumbnail
npm run sync                     # alias
```
Lo smoke-test apre l'Hub in Chromium headless, visita **tutti e 7 gli slot**,
verifica 0 errori console / 0 eccezioni / 0 richieste fallite / 0 iframe residui.

## 7) Test completo (protocollo FASE 4)

```bash
node scripts/test_hub.mjs        # suite completa: 3 risoluzioni, crediti, 7 slot,
                                 # viewer GLB (pixel check, auto-rotazione, sfondo),
                                 # interazioni Cartolina, focus tastiera, round-trip avatar
```
Screenshot dell'ispezione visiva in `/home/user/qa-shots/`.

## 8) Pubblicazione

- **GitHub Pages**: carica la cartella `hub/` (escludi `node_modules`, `qa-shots`;
  vedi `.gitignore`). Tutto è relativo e locale (Three.js + Draco + font vendorizzati):
  l'Hub funziona anche **offline** sul PC di laboratorio.
- **PC di laboratorio (Windows)**: doppio click su `avvia_hub.bat` → server PowerShell
  locale su http://localhost:8765 (nessuna installazione) + browser aperto. F11 = schermo intero.