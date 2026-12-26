import {
  CODE_ALPHABET,
  CODE_LENGTH,
  ClientMessage,
  GAME_CONFIG,
  Game,
  GameMap,
  MissionId,
  Perks,
  cleanPerks,
  missionById,
  DIFFICULTIES,
  Difficulty,
  GameState,
  LobbyState,
  SimSave,
  Role,
  SPEEDS,
  ServerMessage,
  SlotStatus,
  generateMap,
  hashSeed,
  isValidCode,
  normalizeCode,
  roleOfCommand,
} from './index';

/** Hasard cryptographique, disponible à l'identique dans Node et dans le navigateur. */
const cryptoApi = (globalThis as unknown as { crypto: { getRandomValues<T extends Uint8Array | Uint32Array>(a: T): T } }).crypto;
const randomInt = (max: number) => cryptoApi.getRandomValues(new Uint32Array(1))[0] % max;
export const newToken = () => [...cryptoApi.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Une connexion, vue par les salons. Abstraite pour pouvoir tester sans réseau. */
export interface Socket {
  send(data: string): void;
}

interface Client {
  token: string;
  name: string;
  socket: Socket | null;
  role: Role | null;
  disconnectedAt: number;
  /** Absent depuis assez longtemps pour que l'IA prenne le relais. */
  away: boolean;
  /** Vitesse de jeu souhaitée par ce joueur. */
  speed: number;
  /** Talents du joueur (progression gardée sur son appareil). */
  talents?: Perks;
}

const ROLES: Role[] = ['strategist', 'hero'];
const ROOM_IDLE_MS = 10 * 60 * 1000;
/** Une coupure plus courte que ça passe inaperçue : l'IA ne reprend pas le héros. */
const AWAY_AFTER_MS = 3000;
const MAX_ROOMS = 200;
const MAX_CLIENTS_PER_ROOM = 8;

export class Room {
  readonly clients = new Map<string, Client>();
  map: GameMap;
  game: Game | null = null;
  /** Jeton du joueur qui tient chaque rôle (connecté ou en cours de reconnexion). */
  slots: Record<Role, string | null> = { strategist: null, hero: null };
  private sinceState = 0;
  private sinceSave = 1;
  /** Temps de jeu en attente : la simulation avance toujours par pas fixes, quelle que soit la vitesse. */
  private pending = 0;
  /** Joueur qui a mis la partie en pause (null = elle tourne). */
  pausedBy: string | null = null;
  difficulty: Difficulty = 'difficile';
  /** Mission de campagne choisie (null = partie libre). */
  mission: MissionId | null = null;
  emptySince = 0;

  constructor(readonly code: string, seed: number) {
    this.map = generateMap(seed);
  }

  get connected(): Client[] {
    // (les joueurs en micro-coupure ne reçoivent rien, mais gardent leur rôle)
    return [...this.clients.values()].filter((c) => c.socket);
  }

  private slotStatus(role: Role): { status: SlotStatus; name: string | null; speed: number | null } {
    const holder = this.slots[role] ? this.clients.get(this.slots[role]!) : undefined;
    if (holder && (holder.socket || !holder.away)) return { status: 'human', name: holder.name, speed: holder.speed };
    if (holder) return { status: 'reconnecting', name: holder.name, speed: null };
    return { status: role === 'hero' ? 'ai' : 'open', name: null, speed: null };
  }

  /** Vitesse appliquée : il faut l'accord de tous les joueurs humains, donc on prend la plus lente. */
  get speed(): number {
    const wanted = ROLES.map((r) => this.slotStatus(r).speed).filter((v): v is number => v !== null);
    return wanted.length ? Math.min(...wanted) : 1;
  }

  lobby(): LobbyState {
    return {
      code: this.code,
      seed: this.map.requestedSeed,
      started: !!this.game,
      speed: this.speed,
      paused: this.pausedBy,
      slots: ROLES.map((role) => ({ role, ...this.slotStatus(role) })),
      spectators: this.connected.filter((c) => !c.role).length,
      difficulty: this.difficulty,
      mission: this.mission,
    };
  }

  send(client: Client, msg: ServerMessage) {
    client.socket?.send(JSON.stringify(msg));
  }

  broadcastLobby() {
    const lobby = this.lobby();
    for (const c of this.connected) this.send(c, { m: 'lobby', lobby, role: c.role });
  }

  /** Le héros est joué par l'IA dès que son slot n'est pas tenu par un humain connecté. */
  private syncHeroController() {
    if (this.game) this.game.state.heroController = this.slotStatus('hero').status === 'human' ? 'human' : 'ai';
  }

  /** Premier rôle libre pour un nouvel arrivant : stratège s'il manque, sinon héros à la place de l'IA. */
  private freeRole(): Role | null {
    return ROLES.find((r) => this.slots[r] === null) ?? null;
  }

  /**
   * Reprise d'une partie perdue par le serveur : on la recrée à partir de ce que le client a gardé,
   * avec son jeton et son rôle. La carte est régénérée à partir de sa seed (génération déterministe).
   */
  restoreGame(state: GameState, sim: SimSave, paused: boolean, by: string) {
    this.game = Game.restore(this.map, state, sim);
    if (state.difficulty in DIFFICULTIES) this.difficulty = state.difficulty;
    this.mission = missionById(state.mission?.id)?.id ?? null;
    this.pausedBy = paused ? by : null;
    this.pending = 0;
  }

  /** Crée le client avec un jeton connu (reprise après redémarrage du serveur). */
  adopt(socket: Socket, name: string, token: string, role: Role | null): Client | string {
    if (this.clients.has(token)) return this.join(socket, name, token);
    const client: Client = { token, name, socket, role: null, disconnectedAt: 0, away: false, speed: 1 };
    this.clients.set(token, client);
    if (role && ROLES.includes(role) && this.slots[role] === null) this.assign(client, role);
    return this.join(socket, name, token);
  }

  join(socket: Socket, name: string, token?: string): Client | string {
    let client = token ? this.clients.get(token) : undefined;
    if (client) {
      // Reconnexion : on retrouve son rôle s'il lui est encore réservé.
      client.socket = socket;
      client.away = false;
      client.name = name || client.name;
      if (client.role && this.slots[client.role] !== client.token) client.role = null;
    } else {
      if (this.clients.size >= MAX_CLIENTS_PER_ROOM) return 'Cette partie est complète.';
      client = { token: newToken(), name, socket, role: null, disconnectedAt: 0, away: false, speed: 1 };
      this.clients.set(client.token, client);
    }
    if (!client.role) {
      const role = this.freeRole();
      if (role) this.assign(client, role);
    }
    this.syncHeroController();
    this.send(client, { m: 'joined', token: client.token, role: client.role, lobby: this.lobby() });
    if (this.game) {
      this.send(client, { m: 'started', map: this.map });
      this.send(client, { m: 'state', state: this.game.state, events: [] });
    }
    this.broadcastLobby();
    return client;
  }

  private assign(client: Client, role: Role) {
    if (client.role) this.slots[client.role] = null;
    this.slots[role] = client.token;
    client.role = role;
  }

  handle(client: Client, msg: ClientMessage) {
    switch (msg.m) {
      case 'take': {
        if (!ROLES.includes(msg.role)) return;
        const status = this.slotStatus(msg.role).status;
        if (status === 'human') return this.send(client, { m: 'error', text: 'Ce rôle est déjà tenu par un joueur.' });
        if (status === 'reconnecting') return this.send(client, { m: 'error', text: 'Ce joueur est en cours de reconnexion, réessaie dans un instant.' });
        this.assign(client, msg.role);
        this.syncHeroController();
        if (this.game && msg.role === 'hero') this.game.emit({ t: 'msg', from: 'jeu', text: `${client.name} reprend le héros à la place de l’IA.` });
        this.broadcastLobby();
        return;
      }
      case 'release': {
        if (!client.role) return;
        const role = client.role;
        this.slots[role] = null;
        client.role = null;
        this.syncHeroController();
        if (this.game && role === 'hero') this.game.emit({ t: 'msg', from: 'jeu', text: 'L’IA reprend le héros.' });
        this.broadcastLobby();
        return;
      }
      case 'speed': {
        if (!client.role || !SPEEDS.includes(msg.speed)) return;
        client.speed = msg.speed;
        if (this.game && this.speed < msg.speed)
          this.game.emit({ t: 'msg', from: 'jeu', text: `${client.name} propose la vitesse x${msg.speed}. Elle s’appliquera quand l’autre joueur l’acceptera.` });
        this.broadcastLobby();
        return;
      }
      case 'pause': {
        if (!this.game || !client.role || this.game.state.phase === 'over') return;
        const on = !!msg.on;
        if (on === (this.pausedBy !== null)) return;
        this.pausedBy = on ? client.name : null;
        this.game.emit({ t: 'msg', from: 'jeu', text: on ? `${client.name} a mis la partie en pause.` : `${client.name} relance la partie.` });
        this.broadcastLobby();
        this.sendState(); // pour que le message s'affiche tout de suite, même en pause
        return;
      }
      case 'profile': {
        client.talents = { ...cleanPerks(msg.talents, 'strategist'), ...cleanPerks(msg.talents, 'hero') };
        return;
      }
      case 'mission': {
        if (client.role !== 'strategist') return;
        this.mission = missionById(msg.id)?.id ?? null;
        if (this.mission && !this.game) this.map = generateMap(missionById(this.mission)!.seed);
        this.broadcastLobby();
        return;
      }
      case 'difficulty': {
        if (client.role !== 'strategist' || !(msg.level in DIFFICULTIES)) return;
        this.difficulty = msg.level;
        this.broadcastLobby();
        return;
      }
      case 'start': {
        if (this.game) return;
        if (client.role !== 'strategist') return this.send(client, { m: 'error', text: 'Seul le stratège peut lancer la partie.' });
        this.begin();
        return;
      }
      case 'restart': {
        if (!this.game || !client.role) return;
        const over = this.game.state.phase === 'over';
        if (!over && client.role !== 'strategist') return this.send(client, { m: 'error', text: 'Seul le stratège peut relancer une partie en cours.' });
        // Même salon, mêmes joueurs, mêmes rôles : seule la carte change (sauf si on rejoue la même).
        if (!this.mission) this.map = generateMap(msg.sameMap ? this.map.requestedSeed : randomInt(2 ** 32));
        this.begin();
        return;
      }
      case 'leave':
        return this.leave(client);
      case 'cmd': {
        if (!this.game) return;
        const cmd = msg.cmd;
        if (!cmd || typeof cmd !== 'object' || typeof cmd.c !== 'string') return;
        // Exception : quand l'IA pilote le héros, le stratège choisit ses améliorations et active ses compétences.
        const stratForAi = (cmd.c === 'heroUpgrade' || cmd.c === 'skill') && client.role === 'strategist' && this.game.state.heroController === 'ai';
        if (!client.role || (roleOfCommand(cmd) !== client.role && !stratForAi)) return this.send(client, { m: 'error', text: 'Cette action n’est pas dans ton rôle.' });
        let error: string | null;
        try {
          error = this.game.apply(client.role, cmd);
        } catch {
          error = 'Commande invalide.';
        }
        if (error) this.send(client, { m: 'error', text: error });
        return;
      }
      case 'ping':
        return this.send(client, { m: 'pong', t: msg.t });
    }
  }

  /** Démarre (ou redémarre) la partie avec la carte du salon, pour tous les joueurs connectés. */
  private begin() {
    const mission = missionById(this.mission);
    if (mission && this.map.requestedSeed !== mission.seed) this.map = generateMap(mission.seed);
    const strat = this.slots.strategist ? this.clients.get(this.slots.strategist) : undefined;
    const heroHuman = this.slots.hero ? this.clients.get(this.slots.hero) : undefined;
    this.game = new Game(this.map, this.difficulty, {
      perks: strat?.talents,
      heroPerks: heroHuman ? heroHuman.talents : strat?.talents,
      mission: mission?.id ?? null,
    });
    this.game.giveStarter();
    this.pausedBy = null;
    this.pending = 0;
    this.syncHeroController();
    for (const c of this.connected) this.send(c, { m: 'started', map: this.map });
    this.broadcastLobby();
  }

  /** Départ volontaire : le rôle est libéré immédiatement, sans délai de reconnexion. */
  leave(client: Client) {
    const role = client.role;
    if (role) {
      this.slots[role] = null;
      client.role = null;
    }
    client.socket = null;
    this.clients.delete(client.token);
    this.syncHeroController();
    if (this.game && role === 'hero') this.game.emit({ t: 'msg', from: 'jeu', text: `${client.name} a quitté la partie : l’IA reprend le héros.` });
    this.broadcastLobby();
  }

  disconnect(client: Client, now: number) {
    client.socket = null;
    client.disconnectedAt = now;
  }

  /** Appelé à chaque tick du serveur. */
  tick(now: number, dt: number) {
    // Fin du délai de reconnexion : le slot est libéré.
    let changed = false;
    for (const c of this.clients.values()) {
      if (c.socket) continue;
      if (!c.away && now - c.disconnectedAt >= AWAY_AFTER_MS) {
        // Absence confirmée : l'IA reprend le héros, le slot reste réservé le temps d'une reconnexion.
        c.away = true;
        changed = true;
        if (this.game && c.role === 'hero') this.game.emit({ t: 'msg', from: 'jeu', text: `${c.name} est déconnecté : l’IA prend le relais.` });
      }
      if (now - c.disconnectedAt < GAME_CONFIG.reconnectGrace * 1000) continue;
      if (c.role) {
        this.slots[c.role] = null;
        c.role = null;
        changed = true;
      }
      if (now - c.disconnectedAt > ROOM_IDLE_MS) this.clients.delete(c.token);
    }
    if (changed) {
      this.syncHeroController();
      this.broadcastLobby();
    }

    const connected = this.connected;
    if (connected.length === 0) {
      if (!this.emptySince) this.emptySince = now;
      return; // plus personne : la partie est en pause
    }
    this.emptySince = 0;
    if (!this.game) return;
    // En pause, la simulation ne bouge plus, mais on continue d'envoyer l'état : on peut construire et améliorer.
    // `dt` est le temps réellement écoulé : si le serveur a pris du retard, la simulation rattrape au lieu de ralentir.
    const step = 1 / GAME_CONFIG.tickRate;
    if (!this.pausedBy) {
      this.pending += dt * this.speed * GAME_CONFIG.gameSpeed;
      let n = 0;
      while (this.pending >= step - 1e-9 && n < 24) {
        this.game.step(step);
        this.pending -= step;
        n++;
      }
      if (this.pending > step * 4) this.pending = 0; // trop de retard : on abandonne le reste plutôt que d'accélérer ensuite
    }
    this.sinceState += dt;
    if (this.sinceState >= 1 / GAME_CONFIG.snapshotRate - 1e-9) {
      this.sinceState = 0;
      this.sendState();
    }
  }

  private sendState() {
    if (!this.game) return;
    // Une fois par seconde, on joint de quoi reprendre la partie si le serveur la perd (redémarrage de l'instance).
    this.sinceSave += 1 / GAME_CONFIG.snapshotRate;
    const withSim = this.sinceSave >= 1;
    if (withSim) this.sinceSave = 0;
    const payload = JSON.stringify({ m: 'state', state: this.game.state, events: this.game.drainEvents(), ...(withSim ? { sim: this.game.exportSim() } : {}) } satisfies ServerMessage);
    for (const c of this.connected) c.socket!.send(payload);
  }

  isExpired(now: number) {
    return this.emptySince > 0 && now - this.emptySince > ROOM_IDLE_MS;
  }
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** Seed fournie par le joueur (nombre ou texte libre), sinon tirée au hasard. */
  /** Recrée un salon perdu, avec son code d'origine. */
  recreate(code: string, seed: number): Room | string {
    if (this.rooms.size >= MAX_ROOMS) return 'Le serveur est plein, réessaie plus tard.';
    const room = new Room(code, seed >>> 0);
    this.rooms.set(code, room);
    return room;
  }

  create(seedInput?: string): Room | string {
    if (this.rooms.size >= MAX_ROOMS) return 'Le serveur est plein, réessaie plus tard.';
    const text = (seedInput ?? '').trim().slice(0, 40);
    const seed = text === '' ? randomInt(2 ** 32) : /^\d{1,10}$/.test(text) ? Number(text) >>> 0 : hashSeed(text);
    const room = new Room(this.newCode(), seed);
    this.rooms.set(room.code, room);
    return room;
  }

  private lastTick = 0;

  /** `now` en millisecondes : le temps écoulé réel (plafonné) est transmis aux salons. */
  tick(now: number, _dt?: number) {
    const dt = this.lastTick ? Math.min(0.5, Math.max(0, (now - this.lastTick) / 1000)) : 1 / GAME_CONFIG.tickRate;
    this.lastTick = now;
    for (const room of this.rooms.values()) {
      room.tick(now, dt);
      if (room.isExpired(now)) this.rooms.delete(room.code);
    }
  }
}

/**
 * Dialogue avec un joueur : création, arrivée, reprise, puis commandes. Le même code sert au serveur (à travers un WebSocket)
 * et au navigateur, où une partie solo tourne sur place, sans réseau.
 */
export class PlayerLink {
  private room: Room | null = null;
  private client: Exclude<ReturnType<Room['join']>, string> | null = null;
  constructor(private manager: RoomManager, private socket: Socket) {}

  private reply(msg: ServerMessage) {
    this.socket.send(JSON.stringify(msg));
  }

  receive(msg: ClientMessage) {
    const { manager, socket } = this;
    if (!msg || typeof msg !== 'object' || typeof msg.m !== 'string') return;
    if (msg.m === 'create' || msg.m === 'join') {
      if (this.client) return;
      const name = String(msg.name ?? '').trim().slice(0, 20) || 'Joueur';
      let target: Room | string | undefined;
      if (msg.m === 'create') target = manager.create(typeof msg.seed === 'string' ? msg.seed : undefined);
      else {
        const code = normalizeCode(String(msg.code ?? ''));
        target = isValidCode(code) ? manager.rooms.get(code) : undefined;
        if (!target) return this.reply({ m: 'error', text: 'Aucune partie avec ce code.', code: 'noroom' });
      }
      if (typeof target === 'string') return this.reply({ m: 'error', text: target });
      const joined = target.join(socket, name, msg.m === 'join' && typeof msg.token === 'string' ? msg.token : undefined);
      if (typeof joined === 'string') return this.reply({ m: 'error', text: joined });
      this.room = target;
      this.client = joined;
      return;
    }
    if (msg.m === 'restore') {
      if (this.client) return;
      const code = normalizeCode(String(msg.code ?? ''));
      const token = String(msg.token ?? '');
      if (!isValidCode(code) || !/^[0-9a-f]{32}$/.test(token) || !msg.state || !msg.sim || !Number.isFinite(msg.seed)) return this.reply({ m: 'error', text: 'Reprise impossible.' });
      const name = String(msg.name ?? '').trim().slice(0, 20) || 'Joueur';
      let target = manager.rooms.get(code);
      if (!target) {
        const made = manager.recreate(code, msg.seed);
        if (typeof made === 'string') return this.reply({ m: 'error', text: made });
        try {
          made.restoreGame(msg.state, msg.sim, !!msg.paused, name);
        } catch {
          manager.rooms.delete(code);
          return this.reply({ m: 'error', text: 'Reprise impossible.' });
        }
        target = made;
      }
      const joined = target.adopt(socket, name, token, msg.role === 'strategist' || msg.role === 'hero' ? msg.role : null);
      if (typeof joined === 'string') return this.reply({ m: 'error', text: joined });
      this.room = target;
      this.client = joined;
      return;
    }
    if (msg.m === 'ping') return this.reply({ m: 'pong', t: msg.t });
    if (msg.m === 'leave') {
      if (this.room && this.client) this.room.leave(this.client);
      this.room = null;
      this.client = null;
      return;
    }
    if (this.room && this.client) this.room.handle(this.client, msg);
  }

  close() {
    // Si le joueur s'est déjà reconnecté avec une autre connexion, on ne touche à rien.
    if (this.room && this.client && this.client.socket === this.socket) this.room.disconnect(this.client, Date.now());
  }
}
