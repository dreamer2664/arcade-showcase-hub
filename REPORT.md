# REPORT FINALE — Hub Interattivo Open Day · Liceo Alfredo Casardi

Data: 2 dicembre 2026 · Ambiente: Debian 13, Chromium headless (Playwright, WebGL
SwiftShader), server HTTP locale (`scripts/static-server.mjs`, identico a
`server.ps1`/GitHub Pages per MIME e percorsi).

---

## 1 · Progetti scoperti automaticamente (audit FASE 1)

| # | File originale | Titolo autentico estratto | Genere | Crediti |
|---|----------------|---------------------------|--------|---------|
| 1 | `AVVIA_GIOCO_PC_V3.html` | **Operazione EIPASS v3.0** — *Il Casardi in 8 Bit* (da `<title>`) | Arcade | Carlo |
| 2 | `CASARDI-8-BIT-SCHOOL.html` | **Casardi 8-Bit School** — *La scuola in pixel 3D* (da `<title>` + wordmark) | Esplorazione 3D | Carlo |
| 3 | `Oracolo-di-Delfi (6).html` | **L'Oracolo di Delfi** (da `<title>` + schermata "Consulta l'oracolo") | Interattivo | Carlo |
| 4 | ZIP `Cartolina_Casardi_Revisione_4_Offline_e_Web.zip` | **Crea la tua Cartolina** — *Cartolina Casardi · Crea il tuo ricordo* (da `studio-v4/index.html` `<title>` + LEGGIMI) | Creativo | Carlo |
| 5 | `casardi_sede_centrale_v7_light.glb` | **La Sede Centrale in 3D** (da nomi dei nodi: `*_SCUOLA` + `*_CONTESTO`) | 3D | Carlo |
| 6 | — (placeholder) | **Roma vs IA** | In arrivo | Francesco |
| 7 | — (placeholder) | **Foto in Pixel / NES** | In arrivo | *configurabile* (`authorId: null`) |

### Comandi reali estratti dal codice (popolano il popover "Comandi")

- **EIPASS v3.0** — dalla costante `CONTROLS_HELP` del sorgente (14 righe):
  `FRECCE/A-D` muovi · `SPAZIO/Z` salto calibrato · `X/K/SHIFT` abilità (SU = mira alta) ·
  `C/L` assist · `E/INVIO` parla/porte/postazioni · `1-5/Q` cambia eroe ·
  `E vicino` chiama compagno · `G` squadra al seguito · `P/ESC` pausa+Dossier ·
  `V` filtro CRT · `M` muto · `F9` riavvio rapido · `Y` schermo intero · `F1/?` guida.
- **8-Bit School** — dalla tabella controlli interna (`ru=[...]`) + pad touch di 8-Bit Hoops:
  `WASD/FRECCE` cammina · `TRASCINA` guarda intorno · `E/CLICK` interagisci ·
  `J L / I K` ruota/inclina · `SHIFT` passo veloce · `G` mappa · `T` taccuino ·
  `P` foto cartolina · `ESC` chiudi/pausa; Hoops: `SPAZIO` tiro, `Q·SX` `E·DX`,
  `C` COMBO, `Z` STEP, `F` PASSA, `R` LOB, `B` BLOCCO.
- **Oracolo di Delfi** — dai listener reali (`keydown` Enter/Escape, `submit`, click)
  e UI: scrivi domanda breve (sì/no) → `INVIO` "Consulta la Pizia" · `CLICK` comandi ·
  `ESC` chiudi finestre · `MUSICA`/`SUONI`/volume · `⛶` schermo intero.
- **Cartolina** — dai LEGGIMI/DOM di `studio-v4`: click/tocco (stile, luogo, 9 categorie,
  "Siamo in due") · `AVANTI/INDIETRO` · `TRASCINA` in anteprima · `FRECCE` + `MAIUSC`
  (sposta veloce) · `GENERA PNG` (3000×2000, 300 dpi) · `SCARICA PNG` · QR per il telefono.
- **Viewer GLB** — comandi del viewer stesso: trascina/rotella/pan, auto-rotazione,
  reset vista, sfondo chiaro/scuro.

---

## 2 · Audit ZIP "Crea la tua Cartolina"

- Estratto **intatto** in `projects/cartolina/Cartolina_Casardi_Revisione_4/`
  (217 file: `studio-v4/` web multi-file, `manutenzione/` sorgenti+build, docs, manifest).
- **Percorsi**: verificati con grep su `index.html` + bundle — **tutti relativi**
  (`assets/fonts/…`, `fetch('assets/groups/…')`, zero `/assets/…` assoluti, zero CDN).
  **Nessun fix necessario**; la pipeline documenta comunque il fix (una riga di `sed`)
  per eventuali ZIP futuri con percorsi assoluti (vedi `PIPELINE_AGGIORNAMENTO.md` §2).
- L'Hub usa la **versione web multi-file** `studio-v4/index.html` (serve HTTP: è il
  ruolo dell'Hub); l'HTML autonomo da doppio click resta nel ZIP intatto.
- Interazioni verificate dentro l'Hub: boot catalogo (`#start`) → scelta stile
  (`.choice`) → `Avanti` abilitato → anteprima/trascina → Genera/Scarica PNG.

## 3 · Statistiche modello `.glb`

| Voce | Valore |
|------|--------|
| File | `casardi_sede_centrale_v7_light.glb` — 21 305 440 byte, header `glTF` v2 ✓ |
| Generatore | Khronos glTF Blender I/O v4.3.47 |
| Nodi / mesh | 82 / 82 primitive · **9 588 630 vertici** |
| Materiali | 59 PBR (nessuna texture: colori + `KHR_materials_clearcoat`) |
| Estensioni | `KHR_draco_mesh_compression` (decoder vendorizzato in `vendor/draco/gltf/`), `KHR_materials_clearcoat` |
| Animazioni / camere | 0 / 0 |
| Bounding box full | 1200 × 19.21 × 1200 (cm), centro (0, 9.25, 0) |
| Contenuto reale | ~170 × 18.9 × 157 (edificio + contesto) — il box full è dominato dal piano `Suolo_Urbano_Lontano` 1200×1200 |
| Auto-framing | box di fit = unione dei mesh **non "di terra"** (piatti con footprint ≥ 25% del box); i suoli enormi (≥ 4× il fit) sono nascosti dalla scena showcase; scala uniforme + base a y=0 + distanza camera per asse (fov+aspect) → **modello-agnostico**: un `.glb` sostituito con scala/mesh diversi si inquadra da solo |

## 4 · Pipeline di aggiornamento (FASE 2) — verifiche

- `projects.config.js`: registro `AUTHORS` (carlo/ora, francesco/menta) + 7 oggetti
  progetto completi (`id,title,tag,description,type,path,thumbnail,authorId,controls,featured`),
  commenti-guida per l'attivazione dei placeholder in 5 secondi.
- `scripts/sync_hub.mjs`: `--validate` (7/7 progetti ok), `--thumbs`, `--avatars`,
  `--smoke`, `--from-zip`; round-trip avatar testato (foto→icona 128×128→UI→ripristino).
- `scripts/capture_thumbnails.mjs`: 5/5 thumbnail reali rigenerate da browser headless.
- Avatar: finché `assets/avatars-src/` è vuoto → placeholder circolari con iniziale
  (accento oro/menta), **zero richieste 404**; con foto → icone 128×128 automatiche.

## 5 · Test (FASE 4) — metodologia ed esiti

Suite `scripts/test_hub.mjs` (Chromium headless reale, WebGL SwiftShader, HTTP
locale). Fasi: **A** home a 3 risoluzioni (7 card visibili, zero scrollbar);
**B** crediti/avatar (Carlo ×5, Francesco ×1, nessun badge su Pixel/NES, 6 avatar
placeholder, 0 img rotte); **C** tutti e 7 gli slot con click reale (screenshot,
popover comandi con tasti veri, ESC, Ricomincia, flusso Cartolina Start→stile→
Avanti, viewer GLB: pixel-check/modello visibile, auto-rotazione, reset, sfondo);
**D** focus tastiera nell'iframe + pagina padre che non scrolla; **E** pulizia
risorse (0 iframe/canvas residui); **F** 0 errori console / 0 eccezioni /
0 richieste fallite / 0 HTTP ≥ 400 su tutta la sessione; **G** pipeline
(`--validate`, round-trip avatar foto→icona 128×128→UI→ripristino).

Note operative headless: su GPU software ogni frame del modello da 9.5 M vertici
blocca il compositor per secondi → screenshot del viewer letti direttamente dal
canvas (`preserveDrawingBuffer`), click sulla toolbar eseguiti a rendering
congelato (`__VIEWER_API.freeze`). Nessuna di queste workaround tocca il codice
dell'Hub: sono solo accortezze del banco di prova.

_Esito del run finale (2 dic 2026, Chromium headless + SwiftShader, server HTTP locale):_

```
══════════════════════════════════════════════════════════════════
 RISULTATO: 50/50 check superati · screenshot in /home/user/qa-shots
══════════════════════════════════════════════════════════════════
```

Dettaglio per fase (tutte ✓, 0 ✗, 0 FATAL, exit code 0):

| Fase | Check | Esito |
|---|---|---|
| A-HOME | 7 card visibili a 1920×1080, 1366×768, 1280×720 — zero scrollbar | 7/7 ✓ |
| B-CREDITI | "di Carlo" ×5, "di Francesco" ×1, nessun badge su Pixel/NES, 6 avatar placeholder circolari, 0 img rotte | 8/8 ✓ |
| C-SLOT | EIPASS (iframe, popover con tasti reali FRECCE/SPAZIO/E/F1/F9, ESC, Ricomincia); 8-BIT SCHOOL (WASD/FRECCE + tasti Hoops); ORACOLO (INVIO/MUSICA); Cartolina (flusso reale Start→scelta stile→Avanti `aria-disabled=false`, popover GENERA PNG/TRASCINA); **GLB (canvas renderizza: diff 31.5% mai nero; auto-rotazione azimut Δ=0.083; toggle sfondo Δ=636 scuro→chiaro; dispose completo zero leak WebGL)**; placeholder Roma vs IA (badge + credito Francesco + popover "comandi in arrivo"); placeholder Pixel/NES (nessun badge autore) | 21/21 ✓ |
| D-FOCUS | tastiera entra nell'iframe al click; pagina padre non scrolla MAI (scrollY=0, overflow=0) | 2/2 ✓ |
| E-PULIZIA | 0 iframe residui, 0 viewer vivo, 0 canvas, stage chiuso | 1/1 ✓ |
| F-ERRORI | 0 errori console · 0 eccezioni JS · 0 richieste fallite (404/CORS/abort) · 0 risposte HTTP ≥ 400 — su TUTTA la sessione, padre e iframe inclusi | 4/4 ✓ |
| G-PIPELINE | `sync --validate` exit 0; foto test → icona 128×128 esatta; `avatars.generated.js` aggiornato; foto reale di Carlo sui 5 badge senza toccare la UI; ripristino stato pulito (placeholder torna, 0 img reali) | 6/6 ✓ |

Screenshot QA ispezionati visivamente (alta risoluzione, `/home/user/qa-shots/`):
home ×3 risoluzioni, i 3 giochi in palco, Cartolina in palco + interazione,
entrambi i teaser placeholder, viewer GLB (scuro, chiaro, pagina intera con
toolbar), popover Comandi EIPASS, home con avatar reali di prova.

## 6 · Deliverable

- `index.html` + `css/` + `js/` + `vendor/` (Three.js r169 + Draco + font locali):
  self-contained, pronto per GitHub Pages e per il laboratorio offline.
- `avvia_hub.bat` + `server.ps1`: doppio click su Windows → server locale :8765 + browser.
- `projects.config.js`, `scripts/sync_hub.mjs`, `PIPELINE_AGGIORNAMENTO.md`, `README.md`.
- Screenshot di verifica in `/home/user/qa-shots/`.