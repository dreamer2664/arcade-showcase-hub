# Revisione Cartolina Casardi — rapporto di consegna

**Ideazione e creazione: CARLO RELLA.** Credito del progetto distinto dalle attribuzioni dei materiali.

## Risultato e stato operativo

Il creatore completo è stato revisionato, non riscritto in forma ridotta: dodici luoghi, due stili, tutte le nove categorie LPC, animali, trascinamento, scala, sticker ordinati/trasformati e targhetta rimangono. Le funzionalità suggerite sono implementate, compresa la coppia.

- HTML completo: **4,852,063 byte**, contro 24.887.621: **−80.5%**, sotto 5 MB decimali.
- Variante web: HTML iniziale **299,136 byte**, asset separati e caricamento progressivo.
- Protocollo v2: `dc06af79`. Ricevitore HTTPS reale: https://dreamer2664.github.io/cartolina-casardi-ricezione/v2/
- **Netlify v2 non ancora pubblicata**: serve soltanto l’upload del pacchetto completo nel progetto esistente, da parte del proprietario. Non viene mostrato un QR falso verso v1. I due vecchi ricevitori e i QR v1 sono preservati.
- Non sono stati attivati pagamenti, tunnel, backend, database o nuovi servizi.

## Audit: risposte puntuali

| Rilievo | Intervento / verifica |
|---|---|
| C1, N3 | Inventario e hash; foto AVIF con dimensioni conservate; NES lossless; miniature 200×133; gruppi compressi e parsing asincrono/on-demand; progress reale; variante web. Il vecchio NES era già PNG indicizzato: non era un JPEG da “riparare”. |
| C2–C3, N1–N2 | Requisito Internet esplicito; PNG vero via download/share/picker se disponibili; codice e link copiabili, mailto, ingresso testuale sul ricevitore. Nessun upload. Copiare la ricetta non equivale a trasferire il PNG offline. |
| C4 | Welcome e studio sono main alternativi al livello principale; un solo main visibile per stato. |
| C5–C6 | updateNav centralizzata, Avanti visibile anche nel passo finale, motivi live dei blocchi, aria dei passaggi aggiornata, focus sui titoli. Nessun auto-avanzamento di default; opt-in solo alla prima scelta dello stile. |
| C7 | QR M invece di Q, quiet zone esplicita di quattro moduli, codice visibile, ingrandimento accessibile e decodifiche indipendenti. Più bassa correzione non significa garanzia con ogni fotocamera. |
| C8 | 24 caratteri massimi, nota privacy sopra il campo, consenso se compilato, avviso contatti, pseudonimo e salta senza nome. Nessuna falsa euristica sui cognomi. |
| C9 | APP_VERSION generata da version.json e CHANGELOG. |
| C10 | Focus iniziale su Chiudi; trap, Escape e ripristino del focus conservati e provati. |
| C11 | Favicon SVG del marchio, non placeholder trasparente. |
| C12 | Testi visibili almeno 12 px anche nei 66 stati di riflusso; privacy 13 px con contrasto misurato 13,64:1. Quattro viewport ordinari, più due layout ridotti a densità doppia. |
| C13 | Il presunto errore non era accertato: Genera crea il file, Scarica PNG lo scarica. Test eseguiti cliccando davvero #save, senza introdurre un download automatico indesiderato. |
| C14 | Tolte le affermazioni contraddittorie su Netlify; stato specifico della nuova revisione e timestamp della verifica HTTPS effettiva nella ricevuta. |
| Estetica / UX | Esempi foto/NES di uguale scala; quattro scenari in evidenza; pannello attivo enfatizzato; passaggi compatti ≤1100 px; griglia visibile; risultato in tre blocchi con anteprima PNG; cornice QR integrata; reset confermato; ripresa; privacy in punti; clearance navbar controllata. |
| K4–K7 | Nove categorie in entrambi gli stili, Nessuno esplicito, affordance e cicli di trascinamento/reselezione, progresso di composizione/codifica, errori utili di Canvas/decode/toBlob. |
| N4 | Chiosco ?kiosk=1, ingresso iniziale nello studio, timer visibile di 90 s e cancellazione del lavoro al reset automatico. Test con orologio simulato, non una pausa “a occhio”. |
| N5 | Nessuna scadenza / ora / giorno / anno codificati nel nuovo protocollo e applicati dal ricevitore reale. Limite del browser dichiarato aggirabile, non revoca sicura. |
| N6 | Galleria opt-in, quattro miniature, nessun nome nel disegno; confronto con ricomposizione senza nome; solo memoria, revoca URL al reset. |
| N7 | Nuovo luogo conservando persone, companion, nome e composizione. |
| N8 | Stampa A5 con crediti sintetici; PDF reale a una pagina controllato. Nessuna stampante fisica dichiarata provata. |
| N9 | pHYs 300 dpi e iTXt: autore fotografico, fonti/licenze/copyright, luogo, data, progetto e CARLO RELLA come credito separato. |
| N10 | Due avatar completi personalizzabili separatamente, composti insieme con companion, ombre, sticker e targhetta. Casi limite adattati alla cornice senza smoothing. |
| N11 | Sorprendimi usa look compatibili del catalogo, luoghi e stili validi; resta modificabile. |
| SEO | Description, Open Graph, JSON-LD WebApplication/ImageObject, favicon; canonical e immagine pubblica solo per la variante online destinata all’URL realmente pubblicato. Nessun canonical fittizio nell’HTML offline. |

## Qualità degli asset e licenze

Le fotografie mantengono le dimensioni della precedente edizione, ma la ricompressione AVIF è **lossy**: non viene dichiarata identità dei pixel fotografici. La fotografia storica del Casardi resta 707×491. Ho ispezionato confronti a pieno fotogramma e crop centrali 1:1 per tutte le dodici fotografie: l’inquadratura e le dimensioni sono conservate, ma le microtexture di pietra, vegetazione e gradinate sono visibilmente più morbide. È un compromesso lossy dichiarato, non qualità fotografica archivistica senza perdita. I dodici sfondi NES 600×400 e i sedici asset sticker mantengono i pixel originali verificati con confronto RGBA. Le miniature sono asset distinti, non sorgenti usate per l’HD. Font WOFF2 con glifi conservati; Garamond statico al peso 400 effettivamente usato.

Autori fotografici, crediti per parte Universal LPC e licenze dei font/materiali sono preservati. CARLO RELLA non sostituisce l’autore della fotografia nel campo Author. I riferimenti originali rimangono nel repository storico; gli hash della nuova compressione sono inclusi.

## Collaudo realmente eseguito

- **24 combinazioni luogo × stile**, tutte generabili; 32 andata/ritorno locali su Chromium/Firefox/WebKit, **64 download #save** e confronto dei pixel a 3000×2000 nello stesso motore.
- **54 verifiche delle categorie**, nove × due stili × tre motori, con selezioni effettive.
- **44 stati axe, zero violazioni**, e zero overflow nei viewport 390×844, 768×1024, 1440×900, 1920×1080.
- **66 stati aggiuntivi di riflusso** nei tre motori a 720×450 e 320×480 CSS px con densità 2×: nessun overflow, un solo main, testo visibile ≥12 px, PNG e QR utilizzabili. È una simulazione layout/raster equivalente allo zoom 200%, **non** un collaudo del comando zoom nativo del browser o di hardware.
- **35 QR ordinari/massimi** decodificati indipendentemente da ZXing; ulteriori **6 zoom** nei tre motori, a 390 e 1440, più sei ingrandimenti nei layout di riflusso. Stato massimo provato: ricetta di 226 caratteri, URL principale di 288.
- **15.552 configurazioni geometriche**, non 15.552 export HD: due persone, animali, corpi, luoghi, stili e tre taglie; nessuna fuori cornice.
- **9 errori iniettati**: toBlob nullo, Canvas 2D assente, decode rifiutato nei tre motori, senza mostrare un PNG incompleto.
- **3 creazioni/download effettivi offline file:// con browser in stato offline**, nessuna richiesta HTTP. Tre ulteriori composizioni massime confrontate con i rispettivi ricevitori: sei sticker trasformati, logo, targhetta, drago e due avatar.
- Nella sola variante web, il controllo di rete reale ha scoperto percorsi relativi errati di miniature ed esempi: la build è stata corretta senza cambiare un byte dell’HTML offline o del ricevitore congelato. Aggiunto test specifico che decodifica tutte le 18 immagini della welcome e tutti i 24 thumbnail foto/NES nei tre motori, controllando anche gli errori HTTP. Il primo esito negativo è conservato, non cancellato dai resoconti.
- Galleria senza nome limitata a quattro, reset/cancel, ripresa, cambio luogo, casuale, consenso nome, quattro durate e scadenza verificati nei tre motori. Share/picker testati con **doubles espliciti**, non spacciati per un salvataggio nativo su hardware.
- **52 file realmente scaricati via HTTPS anonimo e confrontati byte per byte**; **6 PNG scaricati dal ricevitore pubblico** nei tre motori, senza risposte simulate o risorse di altri origin. Scadenza e incolla-codice provati anche sul sito reale.
- Nuovo v2 aggiunto al commit `c59158c82255e2957eb3f42b8bf08c05dea7f948`; **tutti i 52 file v1 preservati**. HTML pubblico v1 GitHub byte-identico; vecchio ricevitore Netlify ancora accessibile.

Non sommo ripetizioni candidate/finali per gonfiare il conteggio. Dopo le ultime rifiniture di sola navigazione/skip-link/tipografia e testo guida, l’HTML finale è stato ricontrollato in sei flussi completi, suite funzionale a tre motori, 44 stati axe e 66 stati di riflusso; renderer, asset e protocollo sono quelli congelati già verificati sulle 24 combinazioni.

## Prestazioni: obiettivi raggiunti e non raggiunti

Una rilevazione per variante/profilo, Chromium su Linux, cache disabilitata, RTT 150 ms, CPU 4×, server HTTP locale **senza gzip**. Non è un punteggio Lighthouse né una misura su smartphone fisico.

| Variante | Profilo di rete/CPU | Pronto | Massimo JSON.parse | Massimo long task osservato |
|---|---|---:|---:|---:|
| Cartolina_Casardi_Revisione_4.html | 20 Mbps; RTT 150 ms; CPU 4x | 3046 ms | 3 ms | 246 ms |
| studio-v4/ | 20 Mbps; RTT 150 ms; CPU 4x | 1856 ms | 3.7 ms | 129 ms |
| Cartolina_Casardi_Revisione_4.html | 1.6384 Mbps; RTT 150 ms; CPU 4x | 24797 ms | 4.8 ms | 243 ms |
| studio-v4/ | 1.6384 Mbps; RTT 150 ms; CPU 4x | 5414 ms | 6.8 ms | 176 ms |

Il parsing dei singoli gruppi è sotto 100 ms; **non tutti i long task globali lo sono**. La variante web rientra nei due secondi nel profilo da 20 Mbps di questo campione; il file unico scaricato in rete e il profilo lento **non** rispettano universalmente quell’obiettivo. Il file unico rimane particolarmente adatto all’apertura da disco/chiavetta; il web usa la variante con asset separati.

Durante un export fotografico complesso, picco dell’heap JavaScript misurato: **48,263,741 byte**. È sotto 150 MB per il solo heap JS. **RAM nativa di canvas, immagini decodificate, GPU e processo browser esclusa:** il limite totale di 150 MB non è certificato.

## Limiti residui e unico intervento esterno

1. **Netlify v2:** pacchetto pronto ma non attivato. Non dispongo della sessione privata del proprietario; non uso credenziali inventate, non sostituisco il sito a sua insaputa e non mostro un QR non verificato. Dopo l’upload nel sito esistente, verifico autonomamente HTTPS/PNG e abilito il secondo QR. Non è una richiesta di test da parte dell’utente.
2. **Hardware:** niente esecuzione Windows nativa, fotocamera Android/iPhone, Safari iOS fisico, condivisione nativa o stampante fisica. Il problema storico Android/Arena non è dichiarato risolto.
3. **Privacy:** stato nel frammento in chiaro, nessuna revoca sicura. Copia/email non trasportano il PNG offline. Il canale del sistema può richiedere rete. Ricomincia non annulla link già condivisi.
4. **Sostenibilità:** nessun servizio nuovo o a pagamento, ma disponibilità e quote degli hosting non diventano illimitate.

## File e conservazione

Il pacchetto contiene creatore completo, avvio CMD facoltativo, guida, changelog, sorgenti modulari, asset compressi, licenze e prove. Nessun token, account o segreto è incluso. Il vecchio programma Windows, i vecchi HTML pubblicati, v1 e le Pages originali non sono sostituiti.

Per rispettare lo spazio del workspace, due vecchi HTML generati sono archiviati in `Archivio_edizioni_precedenti_Casardi.tar.xz`, con hash e ripristino byte-esatto documentati; non sono stati modificati i download precedenti o i file caricati dall’utente.

Hash HTML finale di questa consegna: `b433f406cbcbebf3f11ca5474a4ff249318c4034e55e002fd290492b8ae73299`.
