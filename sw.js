/* ============================================================================
   SERVICE WORKER HUB+LIM — cache «dopo il primo caricamento» (Wi-Fi instabile)
   ----------------------------------------------------------------------------
   Valutazione rischio: BASSO, per design —
     · Intercetta SOLO GET same-origin: i relay (ntfy.sh, broker MQTT) non
       passano mai da qui e le richieste non vengono mai modificate.
     · La chiave evento NON può essere cacheata: il fragment #k= non fa parte
       della richiesta HTTP e le chiavi di cache usano SOLO il pathname
       (niente query, niente hash); il localStorage non è toccato.
     · HTML (navigazioni): NETWORK-FIRST → un nuovo deploy del sito arriva al
       primo ricaricamento; la cache è solo la rete di sicurezza offline.
     · Asset statici: stale-while-revalidate → immediati, aggiornati in fondo.
     · Registrazione SOLO su https (vedi js/sw-reg.js): in dev/test su http
       il SW non parte e non interferisce con i test automatici.
   ========================================================================== */

const VERSION = 'lim-hub-v1';

/* Shell minima da prere cacheare all'install (i resto arriva on-demand).
   cache.add per singolo file + allSettled: un file mancante non deve far
   fallire l'install (es. assets/lim/video.mp4 che l'organizzatore mette dopo). */
const CORE = [
  'index.html',
  'lim.html',
  'lim.config.js',
  'css/hub.css',
  'css/lim.css',
  'js/hub.js',
  'js/avatars.generated.js',
  'projects.config.js',
  'js/sw-reg.js',
  'js/lim/lim-filter.js',
  'js/lim/lim-crypto.js',
  'js/lim/lim-transport.js',
  'js/lim/lim-client.js',
  'js/lim/lim-receiver.js',
  'js/lim/lim-hub.js',
  'js/lim/lim-page.js',
  'vendor/mqtt/mqtt.esm.js',
  'assets/lim/nosleep.mp4',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.allSettled(CORE.map((u) => cache.add(u).catch(() => null)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // relay esterni: mai toccati
  /* chiave di cache = SOLO pathname: né query né hash (la chiave evento
     #k= vive nel fragment, che qui non arriva nemmeno e non verrebbe
     comunque mai usata come chiave) */
  const key = url.pathname;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(VERSION);
        cache.put(key, fresh.clone()).catch(() => {});
        return fresh;
      } catch (_) {
        const cache = await caches.open(VERSION);
        return (await cache.match(key)) || (await cache.match('index.html')) || Response.error();
      }
    })());
    return;
  }

  /* asset statici: stale-while-revalidate */
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(key);
    const network = fetch(req)
      .then((fresh) => { cache.put(key, fresh.clone()).catch(() => {}); return fresh; })
      .catch(() => null);
    return cached || (await network) || Response.error();
  })());
});