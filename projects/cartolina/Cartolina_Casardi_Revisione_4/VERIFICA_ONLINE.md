# Verifica della pubblicazione e collegamenti definitivi

**Cartolina Casardi · revisione 4.0.0**  
**Ideazione e creazione: CARLO RELLA.** Attribuzioni dei materiali conservate separatamente.

## Usa o scarica

- **Creatore online:** https://dreamer2664.github.io/cartolina-casardi-ricezione/studio-v4/
- **Ricevitore v2:** https://dreamer2664.github.io/cartolina-casardi-ricezione/v2/
- **[Pacchetto completo con HTML, sorgenti, guida, licenze e prove](https://raw.githubusercontent.com/dreamer2664/openday/4d459e73d3801817fb47a4e51e95dcf9c0ae6593/Cartolina_Casardi_Revisione_4_Completa.zip)** — 7,165,964 byte.
- **HTML autonomo:** `Cartolina_Casardi_Revisione_4.html`, presente anche singolarmente nel workspace — 4,852,063 byte.
- **[Pacchetto Netlify completo, v1 conservata e v2 aggiunta](https://raw.githubusercontent.com/dreamer2664/openday/4d459e73d3801817fb47a4e51e95dcf9c0ae6593/Netlify_Ricevitore_v1_e_v2_PRESERVATI.zip)** — 19,694,568 byte; **preparato ma non attivato**.
- **Sorgenti consultabili:** https://github.com/dreamer2664/openday/tree/4d459e73d3801817fb47a4e51e95dcf9c0ae6593/revisioni/cartolina-v4

L’HTML offline va scaricato e aperto in un browser aggiornato; le anteprime degli allegati possono bloccare download e API. Il PC crea anche senza rete. Per ricostruire dal QR sul telefono **serve Internet**. Il QR contiene scelte, non un file PNG; copia del codice e mailto non sono canali di trasporto PNG offline.

## Prova reale del sito

Verifica conclusa secondo l’orologio UTC del collaudo: `2026-11-30T18:22:09.278145+00:00`.

- **78 file dello studio/documentazione/manifest** scaricati anonimamente e confrontati con i file pubblicati.
- **6 percorsi reali**, foto e NES × Chromium, Firefox e WebKit, con 18 immagini della welcome e tutte le 12 miniature dello stile decodificate senza errori HTTP.
- **12 download PNG**: sei dal creatore pubblico e sei dai rispettivi ricevitori v2; 3000×2000 e **pixel identici all’interno dello stesso motore**. Non viene promessa identità tra motori diversi.
- Due avatar completi nel roundtrip pubblico; composizioni più complesse con drago, sticker e targhetta verificate separatamente nei report inclusi.
- **6 download aggiuntivi con il vecchio codice v1 originale**, tre motori × i due hosting già esistenti.
- I tre artefatti principali sono stati riscaricati dal commit immutabile `4d459e73d3801817fb47a4e51e95dcf9c0ae6593` **senza autenticazione**. SHA-256 e CRC ZIP corrispondono.
- Dallo ZIP completo estratto in una cartella nuova, Python standard ricostruisce **131 file byte-identici**, inclusa la variante web corretta. Non serve Python agli utilizzatori dell’app.
- La configurazione Pages di openday rimane workflow/main/docs; quella del ricevitore rimane legacy/main/root. Nessuna configurazione, dominio, account o pagamento aggiunto.

Il controllo di rete ha individuato e permesso di correggere percorsi delle miniature della sola variante web. La correzione non ha cambiato un byte dell’HTML autonomo o del ricevitore v2 congelato. La prima ricevuta negativa è conservata.

**Nota di affidabilità storica:** in un primo passaggio WebKit ha mostrato l’errore di font nel vecchio ricevitore Netlify v1. I font originali sono poi risultati HTTP 200 e byte-identici; una verifica isolata e il rerun completo hanno prodotto il PNG nei tre motori su entrambi gli hosting. La causa del singolo errore non è accertata. Non è stato modificato v1 per mascherarlo e non si promette infallibilità di rete o del browser.

## Cosa resta aperto

1. **Netlify v2:** il proprietario deve caricare il pacchetto completo nel progetto esistente `ricevitore.netlify.app`. Non è una richiesta di collaudo: dopo quell’unico upload si può verificare autonomamente il nuovo endpoint e abilitare il secondo QR. Fino ad allora il creatore mostra solo il QR GitHub v2 verificato. I vecchi QR dei due ricevitori v1 restano separati.
2. **Prestazioni:** web pronto in 1.856 ms nel profilo da 20 Mbps del campione finale, ma 5.414 ms nel profilo da 1,6384 Mbps, entrambi RTT 150 ms/CPU 4×. Non è una prova Lighthouse o su un telefono fisico; il limite di due secondi non è universale. Alcuni long task globali superano 100 ms.
3. **Memoria:** misura disponibile solo dell’heap JS durante l’export, non della RAM totale con immagini/canvas/GPU. Il limite totale di 150 MB resta non certificato.
4. **Hardware:** niente collaudo Windows nativo, fotocamera Android/iPhone, condivisione nativa o stampante fisica. Il vecchio problema Android/Arena non è dichiarato risolto.
5. **Qualità/privacy:** fotografie AVIF lossy con le dimensioni originali e ammorbidimento delle texture dichiarato; sfondi NES/sticker pixel-esatti. Scadenza applicata dal browser, aggirabile e non una revoca sicura. Nessun dato personale persistito dall’app; log/cronologia di hosting, browser e scanner non dipendono dall’app.

## Integrità

| File | SHA-256 |
|---|---|
| HTML | `b433f406cbcbebf3f11ca5474a4ff249318c4034e55e002fd290492b8ae73299` |
| ZIP completo | `90b380231129a30518f789ce6d18471714497bb23b08a61bbb72ca7348e9ffe1` |
| ZIP Netlify v1+v2 | `62e613c7eddc8e9736b873db37f64b48a21a5133e10c6942a25b8a3f54fe5e6c` |

Il rapporto tecnico dettagliato del pacchetto rimane valido; questo addendum registra le prove successive alla pubblicazione. Le ricevute post-pubblicazione stanno intenzionalmente fuori dall’archivio di cui certificano l’hash. Non occorre ripetere prove da parte dell’utente.
