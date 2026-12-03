/* ============================================================================
   REGISTRAZIONE SERVICE WORKER — solo su https (GitHub Pages)
   ----------------------------------------------------------------------------
   Perché solo https: su http (dev/test locali) il SW non deve partire,
   altrimenti le cache tra una run di test e l'altra servirebbero HTML
   vecchi. Su Pages (https) la registrazione è «no-install»: il browser la
   fa da solo dopo il primo caricamento e tiene l'hub usable anche se il
   Wi-Fi della scuola balla (rete di sicurezza, non sostituto del network
   per le HTML — vedi sw.js). La chiave evento non è toccata.
   ========================================================================== */

if (location.protocol === 'https:' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      /* registrazione fallita: non è critico, il sito funziona lo stesso */
    });
  });
}