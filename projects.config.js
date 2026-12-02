/* ============================================================================
   PROJECTS CONFIG — HUB OPEN DAY · LICEO CASARDI
   ----------------------------------------------------------------------------
   QUESTO È L'UNICO FILE DA TOCCARE PER AGGIORNARE L'HUB.
   Ogni progetto è un oggetto autonomo: sostituisci un file, cambia un campo,
   rilancia `node scripts/sync_hub.mjs` (oppure `npm run sync`) e l'hub è
   aggiornato: thumbnail rigenerate, avatar ricreati, integrità verificata.

   TIPI PROGETTO (`type`):
     · "html"        → file singolo in projects/html/      → aperto in <iframe>
     · "zip"         → progetto multi-file estratto da ZIP → aperto in <iframe>
                       (path = HTML interno del progetto, es. studio-v4/index.html)
     · "glb"         → modello 3D in projects/models/      → Viewer 3D dedicato
     · "placeholder" → station "In arrivo"                 → schermata anteprima

   COMANDO CHIAVE (documentato in PIPELINE_AGGIORNAMENTO.md):
     node scripts/sync_hub.mjs            → valida + avatar + smoke-test
     node scripts/sync_hub.mjs --all      → come sopra + rigenera TUTTE le thumbnail
     node scripts/sync_hub.mjs --thumbs eipass cartolina → solo quelle indicate
     node scripts/sync_hub.mjs --avatars  → genera icone autoriali da assets/avatars-src/
     node scripts/sync_hub.mjs --from-zip percorso.zip → re-estae "Crea la tua Cartolina"

   ┌─────────────────────────────────────────────────────────────────────────┐
   │  COME ATTIVARE UN PLACEHOLDER IN 5 SECONDI (es. "Roma vs IA")           │
   │  1. Copia il file in projects/html/roma-vs-ia.html                      │
   │  2. Qui sotto:  type: "placeholder"  →  type: "html"                    │
   │               path: null             →  path: "projects/html/roma-vs-ia.html" │
   │               thumbnail: null        →  thumbnail: "assets/thumbnails/roma-vs-ia.png" │
   │               art: ...               →  rimuovi la riga `art:`          │
   │               controls: []           →  incolla i comandi reali         │
   │  3. node scripts/sync_hub.mjs --thumbs roma-vs-ia                       │
   │     (la thumbnail viene catturata automaticamente dal gioco reale)      │
   │  Lo stesso schema vale per "Foto in Pixel / NES" → projects/pixelizer/  │
   └─────────────────────────────────────────────────────────────────────────┘
   ========================================================================== */

/* ============================================================================
   REGISTRO AUTORI (credit system)
   ----------------------------------------------------------------------------
   · `icon` è il PERCORSO PREVISTO dell'icona circolare (128×128, generata da
     sync_hub.mjs --avatars a partire dalle foto in assets/avatars-src/).
   · Finché la foto non esiste, l'hub NON chiede mai il file (zero 404):
     mostra un avatar placeholder circolare con l'iniziale, in tinta con
     l'accento dell'autore. L'hub legge l'elenco delle icone realmente
     disponibili da js/avatars.generated.js (rigenerato automaticamente).
   · supported formats in ingresso: .png .jpg .jpeg .webp — l'output è sempre
     assets/avatars/<id>.png quadrato 128×128 (l'UI lo ritaglia in cerchio).
   ========================================================================== */
export const AUTHORS = {
  carlo: {
    id: 'carlo',
    name: 'Carlo',
    accent: '#f1c675',                       // oro — coerente con la palette Hub
    icon: 'assets/avatars/carlo.png',        // percorso previsto (generato dalla pipeline)
    blurb: 'Ideazione e creazione dei giochi HTML, di "Crea la tua Cartolina" e del modello 3D.',
  },
  francesco: {
    id: 'francesco',
    name: 'Francesco',
    accent: '#82e4c4',                       // menta — secondo accento Hub
    icon: 'assets/avatars/francesco.png',    // percorso previsto (generato dalla pipeline)
    blurb: 'Autore di "Roma vs IA".',
  },
  // ── Per aggiungere un autore: copia un blocco, cambia id/name/accent. ─────
};

/* ============================================================================
   I 7 PROGETTI DELL'HUB
   Ordine = ordine di griglia nella vetrina. `featured` dà il nastro dorato.
   I `controls` elencati sono stati estratti dal codice sorgente reale di ogni
   gioco (listener keydown/keyup/pointerdown + tabelle di aiuto interne).
   ========================================================================== */
export const PROJECTS = [

  /* ── 1) OPERAZIONE EIPASS v3.0 — file caricato: AVVIA_GIOCO_PC_V3.html ──
     Titolo autentico da <title>: "OPERAZIONE EIPASS v3.0 — Il Casardi in 8 Bit
     (PC / Open Day)". Comandi reali dalla costante CONTROLS_HELP del sorgente. */
  {
    id: 'eipass',
    title: 'Operazione EIPASS v3.0',
    subtitle: 'Il Casardi in 8 Bit',
    tag: 'Arcade',
    description: 'Avventura 8-bit nella sede del Casardi: cinque eroi, mini-giochi e quiz sui 7 moduli EIPASS.',
    type: 'html',
    path: 'projects/html/avvia-gioco-pc-v3.html',
    thumbnail: 'assets/thumbnails/eipass.png',
    authorId: 'carlo',
    featured: true,
    controls: [
      { keys: ['FRECCE', 'A-D'],            action: 'Muoviti e schiva nell’arena del Boss' },
      { keys: ['SPAZIO', 'Z'],              action: 'Salto calibrato (breve o prolungato)' },
      { keys: ['X', 'K', 'SHIFT'],          action: 'Abilità dell’eroe (SU = mira alta)' },
      { keys: ['C', 'L'],                   action: 'Assist di squadra di un compagno' },
      { keys: ['E', 'INVIO'],               action: 'Parla, apri porte, usa postazioni' },
      { keys: ['1-5', 'Q'],                 action: 'Cambia eroe tra i membri sbloccati' },
      { keys: ['E (vicino)'],               action: 'Prende in campo il compagno accanto' },
      { keys: ['G'],                        action: 'Squadra al seguito: ON/OFF' },
      { keys: ['P', 'ESC'],                 action: 'Pausa e Dossier' },
      { keys: ['V'],                        action: 'Filtro CRT on/off' },
      { keys: ['M'],                        action: 'Audio muto' },
      { keys: ['F9'],                       action: 'Riavvio rapido per il prossimo visitatore' },
      { keys: ['Y'],                        action: 'Schermo intero (solo versione PC)' },
      { keys: ['F1', '?'],                  action: 'Apre o chiude la guida comandi' },
    ],
  },

  /* ── 2) CASARDI 8-BIT SCHOOL — file caricato: CASARDI-8-BIT-SCHOOL.html ──
     Titolo autentico da <title>: "CASARDI — 8-BIT SCHOOL · Open Day".
     Comandi reali dalla tabella di controllo interna (const ru=[...]) e dal
     pad touch del minigioco 8-Bit Hoops (SPAZIO=tiro, Q/E/C/Z/F/R/B). */
  {
    id: 'casardi-8bit-school',
    title: 'Casardi 8-Bit School',
    subtitle: 'La scuola in pixel 3D',
    tag: 'Esplorazione 3D',
    description: 'Visita la scuola in 3D pixel-art, scopri la mostra e i tre timbri, poi sfida il minigioco 8-Bit Hoops.',
    type: 'html',
    path: 'projects/html/casardi-8bit-school.html',
    thumbnail: 'assets/thumbnails/casardi-8bit-school.png',
    authorId: 'carlo',
    featured: false,
    controls: [
      { group: 'Esplorazione', keys: ['WASD', 'FRECCE'], action: 'Cammina' },
      { group: 'Esplorazione', keys: ['TRASCINA'],       action: 'Guarda intorno' },
      { group: 'Esplorazione', keys: ['E', 'CLICK'],     action: 'Interagisci con l’oggetto inquadrato' },
      { group: 'Esplorazione', keys: ['J L', 'I K'],     action: 'Ruota / inclina la visuale' },
      { group: 'Esplorazione', keys: ['SHIFT'],          action: 'Passo veloce' },
      { group: 'Esplorazione', keys: ['G'],              action: 'Apri o chiudi la mappa' },
      { group: 'Esplorazione', keys: ['T'],              action: 'Apri o chiudi il taccuino' },
      { group: 'Esplorazione', keys: ['P'],              action: 'Foto cartolina' },
      { group: 'Esplorazione', keys: ['ESC'],            action: 'Chiudi pannello / esci dalla scena espansa / pausa' },
      { group: '8-Bit Hoops (minigioco)', keys: ['SPAZIO'], action: 'Tiro' },
      { group: '8-Bit Hoops (minigioco)', keys: ['Q · SX', 'E · DX'], action: 'Azioni di gioco sinistra / destra' },
      { group: '8-Bit Hoops (minigioco)', keys: ['C'],   action: 'COMBO' },
      { group: '8-Bit Hoops (minigioco)', keys: ['Z'],   action: 'STEP' },
      { group: '8-Bit Hoops (minigioco)', keys: ['F'],   action: 'PASSA' },
      { group: '8-Bit Hoops (minigioco)', keys: ['R'],   action: 'LOB' },
      { group: '8-Bit Hoops (minigioco)', keys: ['B'],   action: 'BLOCCO' },
    ],
  },

  /* ── 3) L'ORACOLO DI DELFI — file caricato: Oracolo-di-Delfi (6).html ────
     Titolo autentico da <title>: "L'Oracolo di Delfi — HTML autonomo".
     Interazione reale: campo "Cosa vuoi chiedere" (placeholder "Dovrei
     provarci?"), invio con INVIO / "Consulta l'oracolo", toggle MUSICA/SUONI,
     volume, schermo intero, guida "Come si gioca". */
  {
    id: 'oracolo',
    title: 'L’Oracolo di Delfi',
    subtitle: 'Grecia antica · un tempo sospeso',
    tag: 'Interattivo',
    description: 'Scrivi una domanda alla Pizia e scopri il tuo responso in un santuario greco in pixel-art.',
    type: 'html',
    path: 'projects/html/oracolo-di-delfi.html',
    thumbnail: 'assets/thumbnails/oracolo.png',
    authorId: 'carlo',
    featured: false,
    controls: [
      { keys: ['SCRIVI'],   action: 'Digita una domanda breve, meglio se da sì o no' },
      { keys: ['INVIO'],    action: 'Consulta la Pizia e ricevi il responso' },
      { keys: ['CLICK'],    action: 'Usa i comandi: "Poni un’altra domanda", credits, guida' },
      { keys: ['ESC'],      action: 'Chiudi le finestre (guida, crediti)' },
      { keys: ['MUSICA'],   action: 'Attiva o silenzia il soundtrack "Vento sul Parnaso"' },
      { keys: ['SUONI'],    action: 'Attiva o silenzia gli effetti sonori' },
      { keys: ['VOLUME'],   action: 'Regola musica ed effetti' },
      { keys: ['⛶'],        action: 'Schermo intero' },
    ],
  },

  /* ── 4) CREA LA TUA CARTOLINA — ZIP multi-file (NO merge in un singolo HTML) ─
     Estratto in projects/cartolina/Cartolina_Casardi_Revisione_4/.
     Qui puntiamo alla versione WEB multi-file (studio-v4) che va servita da
     HTTP — esattamente il ruolo dell'Hub. La struttura originale dello ZIP è
     intatta (manutenzione/, studio-v4/, docs). Percorsi verificati: tutti
     relativi ("assets/..."), nessuna correzione necessaria.
     SeArriva uno ZIP nuovo: node scripts/sync_hub.mjs --from-zip <file.zip>. */
  {
    id: 'cartolina',
    title: 'Crea la tua Cartolina',
    subtitle: 'Cartolina Casardi · Crea il tuo ricordo',
    tag: 'Creativo',
    description: 'Crea il tuo ricordo dell’Open Day: stile, luogo, nove categorie, sticker e PNG da scaricare.',
    type: 'zip',
    path: 'projects/cartolina/Cartolina_Casardi_Revisione_4/studio-v4/index.html',
    thumbnail: 'assets/thumbnails/cartolina.png',
    authorId: 'carlo',
    featured: false,
    controls: [
      { keys: ['CLICK', 'TOCCO'], action: 'Scegli stile e luogo, poi personalizza le nove categorie' },
      { keys: ['AVANTI', 'INDIETRO'], action: 'Naviga tra i passaggi del creatore' },
      { keys: ['TRASCINA'],      action: 'Nell’anteprima sposta persone, companion, sticker e targhetta' },
      { keys: ['FRECCE'],        action: 'Sposta la selezione (MAIUSC + freccia = più veloce)' },
      { keys: ['GENERA PNG'],    action: 'Crea il ricordo 3000 × 2000 con metadati e 300 dpi' },
      { keys: ['SCARICA PNG'],   action: 'Salva l’immagine sul PC (passo distinto dal Genera)' },
      { keys: ['QR'],            action: 'Porta le scelte sul telefono col codice (serve Internet)' },
    ],
  },

  /* ── 5) LA SEDE CENTRALE IN 3D — modello casardi_sede_centrale_v7_light.glb ─
     Viewer 3D dedicato (Three.js + Draco). Auto-centratura a runtime: se il
     file viene sostituito con versioni future (scala/mesh diversi), l'hub si
     riadatta da solo. Titolo/descrizione ricavati dai nomi dei nodi SCENA:
     edificio SCUOLA (palestra, aule, portone, bandiera IT/UE) + contesto
     CONTESTO (piazzale, campo sportivo, pini, palma, strade). */
  {
    id: 'glb-viewer',
    title: 'La Sede Centrale in 3D',
    subtitle: 'casardi_sede_centrale_v7_light.glb',
    tag: '3D',
    description: 'Il modello 3D della sede centrale del Liceo Casardi: edificio, piazza, campo sportivo e contesto urbano da ruotare e zoomare.',
    type: 'glb',
    path: 'projects/models/casardi_sede_centrale_v7_light.glb',
    thumbnail: 'assets/thumbnails/glb-viewer.png',
    authorId: 'carlo',
    featured: false,
    controls: [
      { keys: ['TRASCINA'],                    action: 'Ruota il modello' },
      { keys: ['ROTELLA', 'PINCH'],            action: 'Zoom avanti e indietro' },
      { keys: ['CLICK DESTRO + TRASCINA'],     action: 'Sposta la vista (pan)' },
      { keys: ['⟳ AUTO-ROT.'],                 action: 'Pausa/riprendi la rotazione automatica (si mette in pausa da sola quando tocchi)' },
      { keys: ['⌖ RESET VISTA'],               action: 'Torna all’inquadratura iniziale' },
      { keys: ['☾ / ☀ SFONDO'],                action: 'Alterna sfondo scuro o chiaro' },
    ],
  },

  /* ── 6) ROMA VS IA — PLACEHOLDER (arriverà: projects/html/roma-vs-ia.html) ──
     Credito: FRANCESCO (assegnazione richiesta). Per attivarlo: vedi il box
     in cima a questo file — type→"html", path→il file, thumbnail, controls. */
  {
    id: 'roma-vs-ia',
    title: 'Roma vs IA',
    subtitle: 'Station in preparazione',
    tag: 'IN ARRIVO',
    description: 'La station di Francesco è in arrivo: tornerà presto pronta da giocare.',
    type: 'placeholder',
    path: null,
    thumbnail: null,
    art: 'assets/art/roma-vs-ia.svg',        // grafica tematica curata (sostituita dalla thumbnail reale all'attivazione)
    authorId: 'francesco',
    featured: false,
    teaser: 'Francesco sta preparando "Roma vs IA" per l’Open Day. Appena il file arriverà in projects/html/, questa card diventerà giocabile in cinque secondi.',
    controls: [],                             // i comandi reali si incolla qui all'attivazione
  },

  /* ── 7) FOTO IN PIXEL / NES — PLACEHOLDER (in sviluppo parallelo) ─────────
     authorId: null → la UI omette elegantemente il badge autore (nessun buco
     visivo, nessun credito inventato). Quando l'autore sarà known, basta
     impostare authorId: 'carlo' (o l'id di un nuovo autore in AUTHORS).
     Path previsto: projects/pixelizer/ (cartella pronta ad accogliere il
     progetto). Attivazione: come per "Roma vs IA", box in cima al file. */
  {
    id: 'pixelizer',
    title: 'Foto in Pixel / NES',
    subtitle: 'Station in preparazione',
    tag: 'IN ARRIVO',
    description: 'Una nuova station è in preparazione: torna presto per scoprire i pixel in arrivo.',
    type: 'placeholder',
    path: null,
    thumbnail: null,
    art: 'assets/art/pixelizer.svg',
    authorId: null,                           // ← campo predisposto: es. 'carlo' quando l'autore è assegnato
    featured: false,
    teaser: 'Questa station nasce in un laboratorio parallelo: il file arriverà in projects/pixelizer/ e diventerà giocabile in pochi secondi.',
    controls: [],
  },
];

/* Impostazioni generali Hub (usate da js/hub.js) */
export const HUB_SETTINGS = {
  school: 'Liceo Alfredo Casardi',
  city: 'Barletta',
  eventName: 'Open Day',
  shiftMinutes: 15,
  defaultViewport: '1920×1080 · F11 per lo schermo intero',
};