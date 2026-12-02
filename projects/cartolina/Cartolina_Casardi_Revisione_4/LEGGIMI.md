# Cartolina Casardi — Revisione 4

**Ideazione e creazione: CARLO RELLA.** Questo credito è distinto dagli autori e dalle licenze di fotografie, parti Universal LPC, font, logo e altri materiali, tutti conservati.

## Per usare l’app

1. Apri **Cartolina_Casardi_Revisione_4.html** in un browser aggiornato. È il creatore completo, non una demo. Non occorrono installazione, server, Python, connessione sul PC o la stessa Wi-Fi del telefono.
2. Scegli stile e luogo, poi premi **Avanti**. Il nome è facoltativo: se lo scrivi, leggi e conferma la nota privacy. Puoi scegliere uno pseudonimo o continuare senza nome.
3. Personalizza le nove categorie. **Siamo in due** aggiunge una seconda persona, con tutte le stesse possibilità. Il companion può essere anche **Nessuno**.
4. In Anteprima trascina persone e companion come gruppo, scegli dimensione, sticker e targhetta. Mouse, touch e frecce della tastiera hanno i propri comandi; Maiusc + freccia sposta più velocemente.
5. Premi **Genera PNG**, poi **Scarica PNG**. Il file è 3000 × 2000 con metadati e 300 dpi. Generare non equivale a scaricare: il pulsante di download è distinto.

Su Windows puoi anche usare `APRI_CARTOLINA.cmd`, che apre soltanto l’HTML. Non è un nuovo EXE e non cambia il programma Windows precedente, già funzionante. Il comando non è stato eseguito su Windows nativo.

## Portarla sul telefono

Il QR contiene **le scelte, non il PNG**. Sul telefono **serve Internet** per aprire il ricevitore e scaricare le risorse del luogo; il PC può poi essere spento. Non servono account del visitatore o Wi-Fi condivisa.

- Nuovo ricevitore: https://dreamer2664.github.io/cartolina-casardi-ricezione/v2/
- Creatore online: https://dreamer2664.github.io/cartolina-casardi-ricezione/studio-v4/
- Senza QR: copia il codice o il link. Il ricevitore permette di incollare la ricetta. Anche questo percorso richiede Internet: **copiare una ricetta non trasferisce un’immagine offline**.
- **Invia il link per email** apre il programma di posta. L’app non spedisce email e non allega automaticamente un PNG.

**La nuova riserva Netlify v2 non è ancora pubblicata.** Non viene mostrato un secondo QR incompatibile. I due vecchi ricevitori v1 e i QR precedenti restano funzionanti e separati. Il pacchetto Netlify preparato conserva tutti i file v1 e aggiunge v2; serve soltanto l’upload nel progetto Netlify esistente da parte del proprietario. Non creare un altro sito e non attivare piani a pagamento.

## Il PNG vero, anche senza dipendere dai ricevitori

- **Scarica PNG** salva il file sul dispositivo che sta usando l’app.
- **Salva con nome…** compare quando il browser offre File System Access: scegli il percorso e conferma il salvataggio. Cancellazione, permessi negati e spazio insufficiente hanno messaggi distinti o fallback.
- **Condividi il file PNG…** compare solo quando il sistema dichiara di poter condividere proprio il File PNG. Il canale scelto può richiedere Internet. AirDrop, Bluetooth, cavo e chiavetta dipendono dai dispositivi: l’app non li crea né ne garantisce la disponibilità.
- **Apri immagine** e la pressione prolungata restano alternative, soprattutto su telefono.

L’app non effettua upload del PNG sui propri server. Scaricare sul PC non è, da solo, trasferire sul telefono.

## Funzioni aggiunte

- **Coppia:** due avatar completi. Si personalizzano separatamente e si compongono insieme. Nei casi più grandi, il gruppo si adatta alla cornice con passi di pixel interi.
- **Sorprendimi:** abbinamento di stile, luogo e look compatibile, senza aggiungere dati personali. Le scelte restano modificabili.
- **Stesso personaggio, nuovo luogo:** mantiene entrambe le persone, companion, nome e composizione.
- **Galleria:** opt-in, massimo quattro miniature realmente ricomposte **senza nome**, esclusivamente in memoria. Togliere la spunta, Ricomincia o chiudere la pagina le elimina. Nessuna galleria pubblica.
- **Stampa A5:** dopo la generazione, pulsante dedicato per cartolina e crediti sintetici. I crediti completi accompagnano il PNG e il TXT. L’output PDF A5 orizzontale è stato controllato; una stampante fisica non è stata provata.
- **Riprendi:** il marchio torna alla welcome senza cancellare; Inizia diventa Riprendi dal punto corrispondente. Nessun ripristino dopo la chiusura: non viene usato storage.
- **Ricomincia:** chiede conferma e cancella anche QR, file e galleria della sessione. Non revoca link già consegnati.

## Scadenza: un limite del browser, non una protezione sicura

Puoi scegliere nessuna scadenza, un’ora, un giorno o un anno, anche accanto al QR già generato. Il ricevitore rifiuta i link oltre il termine secondo il proprio orologio. **Non è cifratura, revoca o controllo di accesso sicuro:** orologio e codice modificati possono aggirare il controllo, e i PNG già salvati rimangono disponibili. Non usarlo per proteggere informazioni riservate.

## Chiosco

Aggiungi `?kiosk=1` all’indirizzo dell’HTML aperto nel browser, oppure usa:

https://dreamer2664.github.io/cartolina-casardi-ricezione/studio-v4/?kiosk=1

Alla prima apertura entra nello studio. Il timer visibile conta 90 secondi di inattività; allo scadere cancella il lavoro privato e torna alla welcome. Tocchi, mouse, tastiera e scorrimento riavviano il conto. La galleria rimane comunque opt-in e viene cancellata al reset. Il test del timer usa un orologio simulato, senza scorciatoie nel codice dell’app.

## Qualità, compatibilità e limiti

- Unico HTML di circa **4,85 MB**, anziché 24,9 MB. Tutte le risorse necessarie alla creazione offline sono incorporate; la variante web usa risorse locali allo stesso sito, caricate progressivamente.
- Fotografie: **stesse dimensioni** della precedente edizione, ricompressione **AVIF lossy**. Non si promette identità dei pixel fotografici. La foto storica del Casardi rimane 707 × 491, non diventa uno scatto nativo a 3000 pixel.
- Sfondi NES: WebP **lossless**, pixel originali 600 × 400 verificati uno per uno. L’export li ingrandisce senza smoothing.
- Font incorporati WOFF2; occorre un browser aggiornato con AVIF, WebP e DecompressionStream. Le versioni storiche rimangono disponibili per esigenze di compatibilità.
- Test effettuati con Chromium, Firefox e WebKit su Linux, anche offline `file://`. Non equivalgono a Windows nativo, Safari su iPhone, Android fisico, fotocamere o condivisione di sistema reali.
- Il problema storico Android/Arena **non è dichiarato risolto**. Le prove di trascinamento/reselezione effettuate qui sono software, non un collaudo del tuo telefono.
- Nei browser integrati o nelle anteprime degli allegati alcune API e download possono essere limitati: scarica l’HTML completo e aprilo nel browser.
- Nessuno storage, analytics, backend o database. Cronologia del browser/scanner e log normali dell’hosting non sono controllati dall’app.

## Per manutentori

Il pacchetto contiene i sorgenti modulari e una sola copia degli asset compressi in `manutenzione/assets`. Per rigenerare HTML, variante web e ricevitore:

```sh
cd manutenzione
python build.py --assets assets --output risultato
```

Per questa build da asset già preparati basta Python 3 standard. Solo la ricompressione da fonti richiede Pillow con AVIF e fonttools/WOFF2. I test richiedono Playwright, i suoi tre browser, zxing-cpp, NumPy, Pillow, pypdf e axe-core per il solo collaudo: **nessuna di queste dipendenze è richiesta all’app nel browser**.

`version.json` è la fonte di APP_VERSION; `CHANGELOG.md` descrive le modifiche. I riferimenti, le licenze complete, i report e le limitazioni sono inclusi. Non inviare payload v2 a `/v1/` e non sovrascrivere le risorse di un ricevitore già congelato. Le chiavi GitHub/Netlify non fanno parte del pacchetto.
