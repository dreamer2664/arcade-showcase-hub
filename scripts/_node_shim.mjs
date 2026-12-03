/* shim browser-like per Node (usato solo dai test locali): mqtt.esm.js
   tocca `navigator` al load. Gli import statici seguono l'ordine di
   valutazione del grafo → questo file va importato PRIMA del bundle. */
if (typeof globalThis.navigator === 'undefined') globalThis.navigator = { userAgent: 'node-smoke' };
if (typeof globalThis.WebSocket === 'undefined') globalThis.WebSocket = class WebSocket { constructor() { throw new Error('WebSocket non cablato: importa il modulo ws e imposta globalThis.WebSocket prima di connetterti'); } };
export const shimmed = true;
