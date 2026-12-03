# Hub Open Day — Liceo Alfredo Casardi (Barletta)

Hub interattivo full-screen per l'Open Day: **7 station** (3 giochi HTML, la
Cartolina multi-file, il viewer 3D della sede centrale e 2 placeholder "In
arrivo") pensato per turni rapidissimi di **15 minuti** sui PC del laboratorio.

## Avvio rapido

- **Windows (PC di laboratorio):** doppio click su `avvia_hub.bat` → server
  locale + browser. Premi **F11** per lo schermo intero.
- **Sviluppo / GitHub Pages:** qual qualsiasi server statico sulla root,
  es. `npm run dev` (porta 8765) o pubblica la cartella su Pages.

## Aggiornare i progetti (giochi, .glb, ZIP, foto autori)

Tutto passa da **`projects.config.js`** (unico file di controllo) e da
**`node scripts/sync_hub.mjs`**. Guida completa in
**[`PIPELINE_AGGIORNAMENTO.md`](PIPELINE_AGGIORNAMENTO.md)**.

## Crediti

- Giochi HTML (`Operazione EIPASS v3.0`, `Casardi 8-Bit School`, `L'Oracolo di Delfi`),
  `Crea la tua Cartolina` e modello 3D: **Carlo**
- `Roma vs IA` (in arrivo): **Francesco**
- `Foto in Pixel / NES` (in arrivo): autore da configurare in `projects.config.js`

## «Scrivi sulla LIM» (nuovo)

I visitatori scrivono un messaggio dai PC del laboratorio e questo appare —
cifrato end-to-end (AES-GCM) e filtrato — sulla LIM dell'aula in fullscreen.
Trasporti con failover automatico (3 broker MQTT pubblici + ntfy.sh su 443),
consegna con ACK, chiave evento monouso. Guida operativa completa in
**[`SETUP_LIM.md`](SETUP_LIM.md)**; report dei test in **`REPORT_LIM.md`**.

## Test

- `node scripts/test_hub.mjs` — protocollo hub completo (3 risoluzioni, tutti gli
  slot, crediti, viewer 3D, pipeline avatar) con screenshot in `qa-shots/`.
- LIM: `npm run test:lim:unit` (114) · `test:lim` (26) · `test:lim:soak` (13) ·
  `test:lim:e2e` (13) · `test:lim:fw` (15) — dettaglio in `REPORT_LIM.md`.