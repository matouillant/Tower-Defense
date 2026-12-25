import { WebSocket, WebSocketServer } from 'ws';
import { ClientMessage, GAME_CONFIG, PlayerLink, RoomManager } from '@td/shared';

/** Chemin des WebSockets, identique en local et une fois déployé. */
export const WS_PATH = '/api/ws';
/** Assez grand pour qu'un client renvoie une partie entière après un redémarrage du serveur. */
export const WS_MAX_PAYLOAD = 512 * 1024;

/** Branche le jeu sur un serveur WebSocket et lance la boucle de simulation. */
export function attachGame(wss: WebSocketServer): RoomManager {
  const manager = new RoomManager();
  wss.on('connection', (ws: WebSocket) => {
    const link = new PlayerLink(manager, { send: (data: string) => ws.readyState === WebSocket.OPEN && ws.send(data) });
    // Limite simple de débit : 60 messages par seconde par connexion.
    let budget = 60;
    const refill = setInterval(() => (budget = 60), 1000);
    ws.on('message', (raw) => {
      if (--budget < 0) return;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      link.receive(msg);
    });
    ws.on('close', () => {
      clearInterval(refill);
      link.close();
    });
    ws.on('error', () => ws.close());
  });

  const dt = 1 / GAME_CONFIG.tickRate;
  setInterval(() => manager.tick(Date.now(), dt), 1000 / GAME_CONFIG.tickRate);
  return manager;
}
