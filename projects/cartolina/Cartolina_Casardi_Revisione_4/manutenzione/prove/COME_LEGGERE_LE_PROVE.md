# Prove della revisione

I JSON documentano controlli realmente eseguiti. Gli script allegati sono quelli del laboratorio Linux/Playwright; i percorsi assoluti sotto /home/user/.cache indicano la fixture usata, non dipendenze dell’app. Per rieseguirli in un altro ambiente occorre aggiornare OUT/ROOT e avviare la fixture HTTP locale sulla porta 8014; nessun server è richiesto agli utilizzatori dell’HTML offline.

Dipendenze del solo QA: playwright, zxing-cpp, numpy, Pillow, pypdf; browser Chromium, Firefox, WebKit e relative librerie di sistema. axe-core 4.11.0, usato solo nel QA, è scaricabile dal pacchetto npm originale e non è una dipendenza del sito. Nessuna risorsa di rete o scanner viene incorporata nell’app per eseguire questi test.

Non sommare ripetizioni candidate/finali dello stesso caso. Share/picker sono testati con doubles espliciti; il timer usa un orologio simulato. RAM complessiva, telefoni, fotocamere, Windows e stampanti fisici non sono certificati. Il JSON delle note conserva le correzioni emerse e gli errori del laboratorio senza attribuirli tutti al prodotto.
