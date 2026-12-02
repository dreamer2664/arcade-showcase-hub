# Changelog — Cartolina Casardi

## 4.0.0 — Revisione dell’audit

**Ideazione e creazione: CARLO RELLA.** Attribuzioni dei materiali separate e conservate.

### Prestazioni e architettura
- HTML completo sotto 5.000.000 byte; fotografie AVIF senza riduzione delle dimensioni, sfondi NES e sticker lossless, miniature 200 × 133 separate.
- Font WOFF2; EB Garamond istanziato al peso 400 effettivamente usato.
- Gruppi di dati compressi e decodificati asincronamente, parsing misurato per blocco, immagini grandi lette solo alla selezione, editor/sticker e crediti caricati quando servono.
- Progress reale di preparazione e variante online con asset dello stesso origin.

### Flusso e accessibilità
- Main alternati al livello principale, titoli dei passi focalizzati, skip link coerente con lo stato.
- Navigazione centralizzata: Avanti sempre visibile, motivazione dei blocchi, aggiornamento delle disponibilità anche dei passaggi già visitati.
- Auto-avanzamento disattivato di default e limitato, se scelto, alla prima scelta dello stile.
- Nome facoltativo fino a 24 caratteri; informativa sopra il campo, contatore, pseudonimo, avviso per contatti, consenso obbligatorio se compilato.
- Focus iniziale del modale su Chiudi, trap/Escape/ritorno del focus conservati; QR ingrandibile da tastiera.
- Testi leggibili, barra compatta dei passaggi a ≤1100 px, clearance della barra inferiore misurata, esempi dei due stili equilibrati.
- Risultato in tre gruppi, anteprima del PNG e ritorno esplicito alla composizione, reset con conferma e ripresa dal passo precedente.

### Trasferimento e privacy
- PNG reale tramite Web Share Level 2 e File System Access dove disponibili; annullamenti e fallback gestiti senza upload.
- Codice ricetta visibile, copia codice/link, mailto e ingresso testuale nel ricevitore. Nessuna promessa di trasferimento PNG offline tramite ricetta.
- QR M con quiet zone di quattro moduli, limiti prudenti e decodifica indipendente nei test.
- Protocollo e ricevitore v2 separati, con due avatar completi e scadenza facoltativa esplicitamente aggirabile, non una revoca sicura.
- v1 e vecchi QR preservati; Netlify v2 resta da pubblicare dal proprietario prima di esporre un secondo QR.

### Nuove funzioni
- Chiosco con timer visibile di inattività di 90 secondi e cancellazione della sessione.
- Galleria opt-in, limitata a quattro miniature ricomposte senza nome, solo in memoria e cancellate al reset.
- Stesso personaggio/nuovo luogo, stampa A5 con crediti, Sorprendimi coerente.
- Due persone personalizzabili separatamente con tutte le nove categorie; movimento e scala di gruppo, adattamento alla cornice in casi limite.
- Metadati PNG estesi: autore fotografico conservato, CARLO RELLA come credito distinto del progetto, luogo, data e copyright; pHYs a 300 dpi conservato.
- Favicon SVG, description/Open Graph/JSON-LD e canonical solo nella variante effettivamente destinata alla pubblicazione verificata.

### Correzioni emerse nel collaudo
- Spaziatura del companion nella coppia e adattamento del gruppo ai limiti della cornice.
- Eliminato il contrasto transitorio scuro-su-scuro del pulsante Avanti.
- Ripristinato il titolo corretto della persona dopo reset.
- Messaggi utili per Canvas 2D assente, PNG non codificabile, decode rifiutato e spazio insufficiente.

### Non-regressioni deliberate
- Renderer, creator LPC a nove categorie, companion, sticker ordinati e trasformati, targhetta e composizione originali conservati ed estesi, non sostituiti con una demo.
- Generazione e download restano azioni distinte: il test corretto clicca `#save`, non `#export`.
- Nessuna modifica al launcher Windows già funzionante, al precedente creatore, ai file v1 o alle Pages originali di openday.
- Nessuna dichiarazione di correzione universale del vecchio problema Android/Arena o di prova su hardware non disponibile.
