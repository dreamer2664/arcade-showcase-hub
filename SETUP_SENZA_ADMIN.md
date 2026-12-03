# SETUP_SENZA_ADMIN — LIM e hub con account studente (zero privilegi)

I PC della scuola usano un account **senza permessi di amministratore** e senza
password admin. Tutto il sistema LIM è progettato per funzionare così: il
**percorso primario non richiede nulla** — GitHub Pages + un browser già
presente (Chrome, Edge o Firefox). I launcher (`.bat`, `.url`) e il server
locale sono **comodità opzionali**: se la policy della scuola li blocca, il
percorso 1 funziona lo stesso.

## Cosa il sistema NON fa (per design, verificato da `scripts/audit_admin_free.mjs`)

- Niente UAC/RunAs, `netsh`, urlacl, registro (HKLM), servizi, attività pianificate.
- Nessuna installazione di software, estensioni, certificati o driver.
- Nessuna modifica di PATH/variabili di sistema, nessuna `Set-ExecutionPolicy`
  a livello macchina (il `.bat` usa al massimo `-ExecutionPolicy Bypass` da riga
  di comando, e se la policy lo blocca mostra questo documento).
- Niente Docker/WSL, niente Node/Python richiesti sui PC della scuola.
- Nessun flag speciale del browser, nessun `file://` (i moduli ES non funzionano).
- I server locali (quando ci sono) ascoltano **solo 127.0.0.1**: nessun prompt
  del Firewall, nessuna password admin.
- **Piano B in LAN con relay locali: NON supportato in modalità admin-free**
  (aprire il firewall richiede admin). Gli script relay restano per i test
  automatici sulla stessa macchina.

---

## Procedura 1 — PC LIM (proiettore) · max 10 righe

1. Accendi il PC LIM e apri **Chrome o Edge** (già presenti).
2. Apri il link della LIM dato dal team (con la chiave `#k=…` nel link,
   oppure `https://dreamer2664.github.io/arcade-showcase-hub/lim.html`).
3. Premi **F11** per lo schermo intero.
4. La LIM è pronta: riceve, filtra e mostra i messaggi. Lo schermo resta
   acceso da solo (Wake Lock del browser; se non disponibile, un video muto
   da 3 KB — nessuna installazione, nessuna impostazione di sistema).
5. Opzionale — pannello admin: tripla click sul contatore messaggi (o
   **Ctrl+Shift+A**) → PIN → vedi la **chiave evento in grande**, copiala,
   scarica i `.url`, fai la diagnostica relay, metti in pausa.

## Procedura 2 — PC laboratorio (i visitatori scrivono) · max 10 righe

1. Apri **Chrome o Edge**.
2. Apri il link dell'hub dato dal team (con `#k=…`) oppure
   `https://dreamer2664.github.io/arcade-showcase-hub/`.
3. Clicca **«SCRIVI SULLA LIM»**.
4. Chiave mancante (profilo azzerato dal login della scuola)? Chiedi al team
   oppure **incolla la chiave evento** nel campo «⚿ CHIAVE EVENTO»: 22
   caratteri, spazi e trattini lunghi vengono ignorati. Resta sul PC.
5. Nome + messaggio → **«SCRIVIAMO INSIEME ▶»**.
6. Non arriva? **«TEST RETE»** nel pannello mostra quale trasporto funziona.

---

## Cosa fare se è bloccato

| Blocco | Cosa succede | Cosa fare |
|---|---|---|
| **GitHub Pages** irraggiungibile (filtro/DNS) | nessuna delle due pagine si apre | chiedi al referente rete allow `*.github.io` su 443. Nel frattempo, se la policy lo consente: copia della repo su USB + `avvia_hub.bat` (server locale, solo 127.0.0.1) |
| **WebSocket bloccato** (MQTT) | l'hub non vede la LIM via MQTT | il sistema **cede da solo a ntfy (443 HTTPS)**: i messaggi arrivano comunque; l'esito onesto è «inviato, conferma non disponibile». Verifica con «TEST RETE» |
| **USB bloccata** | non puoi portare link/chiavi su chiavetta | il campo «Incolla la chiave evento» (hub) + pannello admin LIM (chiave in grande, COPIA, download `.url`): basta dettare il link o la chiave |
| **`.bat`/`.ps1` bloccati dalla policy** | il launcher non parte | **normale e atteso**: il `.bat` mostra un messaggio e rimanda a questo percorso 1. Non serve nulla: Pages + browser bastano |
| **Orologio del PC sfasato** (> 5 minuti) | i messaggi verrebbero scartati come «vecchi» | il LIM **stima l'offset dall'heartbeat** e i PC firmano con l'ora del LIM; se manca del tutto, la LIM risponde «clock» e il PC **corregge e ritenta una volta da solo**. Se persiste: sincronizza l'ora di Windows (Impostazioni → Ora e lingua → «Sincronizza ora» — non richiede admin sulle configurazioni standard) |
| **Wi-Fi instabile** | pagine che non caricano | dopo il primo caricamento il **Service Worker** (solo su Pages/https) tiene l'hub in cache: ricarichi e funziona anche offline momentaneo; la chiave evento non viene mai cacheata né perduta |
| **Profilo browser azzerato a ogni login** | la chiave salvata sparisce | mai un blocco silenzioso: la scheda LIM mostra «Chiave evento mancante» e il campo per incollarla di nuovo (Procedura 2, punto 4) |

## Checklist manuale — 10 minuti su un PC reale con account studente

Da fare **una volta** prima dell'evento (nel sandbox di sviluppo non c'è
Windows: questi punti non sono automatizzabili — vedi REPORT §«non testabile»):

1. □ Accedi con **account studente** (nessun prompt admin).
2. □ Apri Edge/Chrome → link LIM → **F11**: la pagina si carica, **nessun
   prompt** di Windows (firewall/UAC/password).
3. □ Finestra InPrivate (profilo pulito, nessuna chiave) → link hub senza
   `#k=`: la scheda mostra il campo «CHIAVE EVENTO»; incolla la chiave →
   invio → il messaggio compare sulla LIM.
4. □ Dalla LIM (finestra InPrivate): tripla click sul contatore → PIN →
   la chiave è in grande; «COPIA» e i download `.url` funzionano; copia un
   `.url` sul Desktop (se la scrivania lo consente) e doppio click → apre il link.
5. □ Copia la repo su USB (se consentita) → doppio click su `avvia_hub.bat`:
   **o** parte il server locale e `http://localhost:8765` risponde, **o** la
   policy lo blocca e il `.bat` mostra il messaggio che rimanda a Pages
   (entrambi i esiti vanno bene: il percorso 1 non dipende da questo).
6. □ Osserva la LIM per 2 minuti: lo schermo **non** si spegne (Wake Lock o
   video muto da 3 KB in fondo al DOM — invisibile).
7. □ Segna a verbale: «nessuna finestra UAC, nessun prompt firewall, nessuna
   installazione» → la modalità admin-free è verificata su quel PC.

## Note per chi mantiene

- `npm run audit:admin-free` fallisce se nel repo ricompaiono pattern vietati
  (netsh, RunAs, HKLM, schtasks, certutil, `0.0.0.0`, `listen()` senza host,
  prefissi HttpListener `+`/`*`, flag browser speciali, `file://`, …) o se i
  server di test non ascoltano solo su 127.0.0.1 (`ss -ltn`).
- `npm run test:admin` (E2E) riproduce gli scenari qui sopra con Chromium
  **senza flag speciali** e profilo pulito per sessione.
- Il Service Worker (`sw.js`) si registra **solo su https**: in dev/test su
  http non interferisce con le suite.