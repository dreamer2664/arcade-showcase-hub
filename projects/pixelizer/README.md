# projects/pixelizer/ — spazio pronto per il 7° progetto

Questa cartella accoglierà **"Foto in Pixel / NES"** (station in sviluppo
parallelo). Quando il progetto arriva:

1. copia qui i file (o l'HTML standalone in `projects/html/`);
2. in `projects.config.js` nel blocco `pixelizer` fai lo switch documentato in
   cima al file: `type: "placeholder"` → `"html"`/`"zip"`, compila `path:`,
   `thumbnail:`, `controls:` e — quando l'autore è assegnato — `authorId:`;
3. `node scripts/sync_hub.mjs --thumbs pixelizer` e sei online.

Finché resta vuoto, l'Hub mostra la card "In arrivo" con la grafica curata
(`assets/art/pixelizer.svg`) e — con `authorId: null` — omette elegantemente
il badge autore.