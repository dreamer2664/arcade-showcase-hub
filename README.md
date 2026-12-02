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

## Test

`node scripts/test_hub.mjs` — protocollo completo (3 risoluzioni, tutti gli
slot, crediti, viewer 3D, pipeline avatar) con screenshot in `qa-shots/`.