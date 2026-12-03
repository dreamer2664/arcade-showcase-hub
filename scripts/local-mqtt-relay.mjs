/* Relay MQTT locale di test: aedes (broker MQTT) + websocket-stream + ws
   (WebSocket server sullo stesso porto). Identico protocollo dei relay
   pubblici: il codice LIM non sa di parlare con un broker locale.
   Uso:  node scripts/local-mqtt-relay.mjs [porta]     (default 8084)
   Il browser si collega a: ws://localhost:8084/mqtt  (mqtt.js, protocolVersion 4)
   NB: aedes 1.x vuole un duplex node-style → websocket-stream.createWebSocketStream
       (ws da solo non basta: è un WebSocket browser-like). */

import { createServer } from 'node:http';
import * as aedesNS from 'aedes';
import { createServer as wssCreateServer } from 'websocket-stream';

const Aedes = aedesNS.Aedes;
const port = parseInt(process.argv[2] || '8084', 10);

const aedes = await Aedes.createBroker();
const httpServer = createServer();

/* websocket-stream: wrap WS ↔ duplex node-style che aedes 1.x richiede.
   path: '/mqtt' → solo le upgrade su /mqtt vengono accettate. */
wssCreateServer({ server: httpServer, path: '/mqtt' }, (stream, req) => {
  aedes.handle(stream, req);
});

httpServer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`[aedes-relay] porta ${port} già in uso (chiudi il processo vecchio)`); process.exit(2); }
  throw e;
});

/* ADMIN-FREE: bind SOLO loopback (0.0.0.0 → prompt firewall/UAC su Windows).
   Questo relay serve i test automatici sulla stessa macchina; il piano B in LAN
   richiede di aprire il firewall = AMMINISTRAZIONE → NON supportato in
   modalita' admin-free (vedi SETUP_SENZA_ADMIN.md). */
httpServer.listen(port, '127.0.0.1', () => {
  console.log(`[aedes-relay] MQTT-over-WS in ascolto su ws://localhost:${port}/mqtt`);
});