import { GAME_CONFIG, PlayerLink, RoomManager, type ClientMessage, type GameState, type Role, type ServerMessage, type SimSave } from '@td/shared';

const KEY = 'td:session';

export interface Session {
  code: string;
  token: string;
  name: string;
}

/** Le jeton de session permet de retrouver son rôle après une coupure ou un rechargement. */
export function loadSession(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
export function saveSession(s: Session | null) {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* stockage indisponible : on continue sans reconnexion automatique */
  }
}

/** Partie solo gardée sur l'appareil : on la retrouve après avoir fermé le jeu. */
export interface SoloSave {
  seed: number;
  role: Role;
  state: GameState;
  sim: SimSave;
}
const SOLO_KEY = 'td:solo';
export function loadSolo(): SoloSave | null {
  try {
    const v = JSON.parse(localStorage.getItem(SOLO_KEY) ?? 'null') as SoloSave | null;
    return v?.state && v.sim && v.state.phase !== 'over' ? v : null;
  } catch {
    return null;
  }
}
export function saveSolo(v: SoloSave | null) {
  try {
    if (v) localStorage.setItem(SOLO_KEY, JSON.stringify(v));
    else localStorage.removeItem(SOLO_KEY);
  } catch {
    /* stockage plein ou indisponible : pas de reprise après fermeture */
  }
}

export class Net {
  private ws: WebSocket | null = null;
  /** Partie solo : le même code que le serveur, exécuté ici. Rien ne passe par le réseau, donc rien ne peut geler à cause de lui. */
  private local: { link: PlayerLink; timer: number; manager: RoomManager } | null = null;
  /** Partie solo en cours, pour le banc de test local. */
  get localGame() {
    return this.local ? [...this.local.manager.rooms.values()][0]?.game ?? null : null;
  }
  get solo() {
    return this.local !== null;
  }
  private retry = 0;
  session: Session | null = null;
  onMessage: (msg: ServerMessage) => void = () => {};
  onStatus: (online: boolean) => void = () => {};
  private lastHeard = 0;

  constructor() {
    // Garde-fou : une connexion « ouverte » qui ne transmet plus rien (serveur coupé sans prévenir) est relancée.
    setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastHeard > 10000) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify({ m: 'ping', t: Date.now() }));
    }, 3000);
  }

  private receive(raw: string) {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return; // message illisible : ignoré
    }
    try {
      this.onMessage(msg);
    } catch (err) {
      // Une erreur d'affichage ne doit jamais bloquer la réception des messages suivants.
      console.error(err);
    }
  }

  /** Démarre une partie sur place (création ou reprise d'une sauvegarde). */
  connectLocal(first: ClientMessage) {
    this.disconnect();
    const manager = new RoomManager();
    // Les réponses partent en différé, comme sur un vrai réseau : jamais au milieu du traitement d'un appui.
    const link = new PlayerLink(manager, { send: (data) => void queueMicrotask(() => this.local?.link === link && this.receive(data)) });
    const timer = window.setInterval(() => manager.tick(performance.now()), 1000 / GAME_CONFIG.tickRate);
    this.local = { link, timer, manager };
    this.onStatus(true);
    link.receive(first);
  }

  /** Ouvre la connexion et envoie le premier message (création ou arrivée dans une partie). */
  connect(first: ClientMessage) {
    this.stopLocal();
    this.ws?.close();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.lastHeard = Date.now();
      this.onStatus(true);
      ws.send(JSON.stringify(first));
    };
    ws.onmessage = (ev) => {
      this.lastHeard = Date.now();
      this.receive(ev.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onStatus(false);
      // Reconnexion automatique avec le jeton, pour reprendre son rôle.
      const s = this.session;
      if (s) setTimeout(() => this.connect({ m: 'join', code: s.code, name: s.name, token: s.token }), Math.min(5000, 800 * ++this.retry));
    };
  }

  /** Ferme la connexion pour de bon (retour à l'accueil) : pas de reconnexion automatique. */
  private stopLocal() {
    if (this.local) clearInterval(this.local.timer);
    this.local = null;
  }
  disconnect() {
    this.stopLocal();
    const ws = this.ws;
    this.ws = null;
    this.session = null;
    ws?.close();
  }

  send(msg: ClientMessage) {
    if (this.local) this.local.link.receive(structuredClone(msg));
    else if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
