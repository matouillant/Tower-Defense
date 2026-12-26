import Phaser from 'phaser';
import { SKILLS, synergyLinks, ABILITIES, AbilityId, ENEMIES, EnemyTypeId, LEADER, ULTIMATE, fusionBlock, fusionName, MAP_CONFIG, TOWERS, bestFacing, GameEvent, GameMap, GameState, FUSION, TowerState, Rng, TowerTypeId, baseTowerStats, effectiveTowerStats, heroStats, towerMaxHp } from '@td/shared';
import { ART, FRAMES, FRAME_SIZE, HEADLESS_TOWERS, SHEETS, tierKey } from './art';
import { TERRAIN_PAD, bakeTerrain, biomeOf } from './terrain';
import { Effects } from './effects';
import { buzz } from './haptics';
import { flipEvent, flipMap, flipState } from './flip';

export const TILE = 48;
/** En dessous de cette taille de case (pixels CSS), la vue d'ensemble n'est plus jouable : on démarre zoomé. */
const MIN_TILE = 17;
/** Écran tactile : téléphone ou tablette, au processeur graphique modeste. */
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
/** Densité d'écran rendue. Plafonnée, et abaissée en cours de jeu si l'appareil peine (voir `watchFps`). */
let DPR = Math.min(2, window.devicePixelRatio || 1);

export type Tap =
  | { kind: 'tower'; id: number }
  | { kind: 'slot'; id: number }
  | { kind: 'deposit'; id: number }
  | { kind: 'prospect'; id: number }
  | { kind: 'trap'; id: number }
  | { kind: 'enemy'; id: number }
  | { kind: 'path'; x: number; y: number }
  | { kind: 'ground'; x: number; y: number };

const INK = 0x2a2344;
/** Façon de bouger : `rate` = cycles d'animation par case parcourue (au pas) ou par seconde (vol, moteurs). */
const GAIT: Partial<Record<EnemyTypeId, { by: 'step' | 'time'; rate: number }>> = {
  grunt: { by: 'step', rate: 1.5 }, bouclier: { by: 'step', rate: 1.5 }, artilleur: { by: 'step', rate: 1.6 }, sapeur: { by: 'step', rate: 1.3 },
  brute: { by: 'step', rate: 2.6 }, blinde: { by: 'step', rate: 2.4 }, golem: { by: 'step', rate: 0.9 },
  belier: { by: 'step', rate: 1.4 }, colosse: { by: 'step', rate: 0.75 }, sentinelle: { by: 'step', rate: 0.75 },
  runner: { by: 'time', rate: 2.4 }, essaim: { by: 'time', rate: 3 }, reine: { by: 'time', rate: 1.6 }, soigneur: { by: 'time', rate: 0.5 },
  guepe: { by: 'time', rate: 3.4 }, frelon: { by: 'time', rate: 2.6 },
};
/** Planent au-dessus de la route, même s'ils la suivent : ni dandinement, ni ombre collée. */
const HOVERS = new Set<EnemyTypeId>(['runner', 'essaim', 'reine', 'soigneur', 'guepe', 'frelon']);
/** Couleur d'identité de chaque tourelle (socle) et couleurs des trois voies d'amélioration. */
const TOWER_COLOR: Record<TowerTypeId, number> = { canon: 0xff7a3c, givre: 0x4fd8ff, baliste: 0xb46bff, foudre: 0xd6a8ff, laser: 0xff4d8d, relais: 0x3fe39a, depot: 0xffc93c };
const BRANCH_COLOR = [0xff5d5d, 0x35e0ff, 0xffd84a];
const SHOT_COLOR: Record<TowerTypeId, number> = { canon: 0xff7a5c, givre: 0x5ad7ff, baliste: 0xffa63d, foudre: 0xc9a2ff, laser: 0xff4d8d, relais: 0x7dffc0, depot: 0xffc93c };
/** Hauteur de la tête d'une tourelle au-dessus du centre de sa case, en cases. */
/** Vue de dessus : la tête de la tourelle est centrée sur son socle. */
const HEAD_LIFT = 0;

interface TowerView {
  base: Phaser.GameObjects.Image;
  head: Phaser.GameObjects.Image | null;
  angle: number;
  aim: number;
  kick: number;
  /** Seconde arme d'une tour fusionnée. */
  second: Phaser.GameObjects.Image | null;
  aim2: number;
  angle2: number;
}
interface Fx {
  kind: 'shot' | 'ring' | 'burst' | 'bolt' | 'beam';
  tower?: TowerTypeId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
  color: number;
  life: number;
  max: number;
  splash?: number;
  seed?: number;
  /** Rebonds de la foudre, à plat [x, y, x, y, …] (en cases). */
  pts?: number[];
}

/**
 * Couloir d'affichage d'un ennemi, en cases de part et d'autre de l'axe : ils occupent la largeur de la route au lieu de se superposer.
 * Purement visuel : la simulation garde l'axe. Les plus gros restent au centre.
 */
const laneOf = (e: { id: number; type: EnemyTypeId }) => {
  const d = ENEMIES[e.type];
  const k = ((e.id * 0.618034) % 1) * 2 - 1;
  return k * (d.flies ? 0.45 : Math.max(0, 0.36 - d.size * 0.17));
};

/** Rayon « physique » d'un ennemi à l'écran, pour écarter ceux qui se chevauchent. */
const bodyOf = (type: EnemyTypeId) => ENEMIES[type].size * 0.36;

/** Marges de l'écran occupées par l'interface, en pixels CSS. */
export interface Insets { l: number; t: number; r: number; b: number }
const NO_INSETS: Insets = { l: 0, t: 0, r: 0, b: 0 };

/** Centre d'une case, en unités du monde. Les coordonnées de la simulation sont en cases. */
const px = (v: number) => (v + 0.5) * TILE;

export class GameScene extends Phaser.Scene {
  /** Carte affichée : celle de la simulation, ou sa version dressée (axes échangés) sur un écran en hauteur. */
  private map!: GameMap;
  private source!: GameMap;
  private flipped = false;
  private lastRaw: GameState | null = null;
  /** Place prise par l'interface : la carte se cadre dans ce qui reste, et rien ne la recouvre. */
  private insets: Insets = NO_INSETS;
  /** Place prise en plus par un panneau ouvert ; `coverNow` suit en douceur et autorise la carte à se décaler d'autant. */
  private cover: Insets = NO_INSETS;
  private coverNow: Insets = NO_INSETS;
  /** État affiché un peu en retard, entre deux états reçus : le mouvement reste fluide même si le réseau hoquette. */
  private prev: GameState | null = null;
  /** Dernier état reçu (pour interpréter les appuis). */
  private cur: GameState | null = null;
  private buffer: { at: number; state: GameState; events: GameEvent[]; played: boolean }[] = [];
  private gap = 100;
  /** Déplacement de caméra en douceur (sélection d'une tour sur téléphone). */
  private camTarget: { x: number; y: number } | null = null;
  private camUntil = 0;
  private lastCam = 0;
  /** Coup de zoom bref sur les moments forts (mort d'un boss, évolution). */
  private punch = 0;
  private ready = false;
  private ui: Phaser.GameObjects.Graphics | null = null;
  /** Calque sous les tourelles : socles colorés et anneaux de niveau. */
  private under: Phaser.GameObjects.Graphics | null = null;
  /** Entre les têtes de tourelles et la seconde arme d'une tour fusionnée. */
  private mid: Phaser.GameObjects.Graphics | null = null;
  /** Ombres des volants, projetées par-dessus les tourelles. */
  private shadows: Phaser.GameObjects.Graphics | null = null;
  private fxg: Phaser.GameObjects.Graphics | null = null;
  private fx: Fx[] = [];
  private towers = new Map<number, TowerView>();
  private enemies = new Map<number, Phaser.GameObjects.Image>();
  private pickups = new Map<number, Phaser.GameObjects.Image>();
  private hero: Phaser.GameObjects.Image | null = null;
  private depositViews: Phaser.GameObjects.Image[] = [];
  private digViews: Phaser.GameObjects.Image[] = [];
  private heroFacing = 0;
  /** Particules, chiffres de dégâts, tremblements. */
  effects: Effects | null = null;
  private enemyHp = new Map<number, { hp: number; flash: number; acc: number; accAt: number }>();
  private spawnedAt = new Map<number, number>();
  private enemyHeading = new Map<number, number>();
  /** Avancement du cycle d'animation de chaque ennemi (en cycles), et celui des chenilles du héros. */
  /** Décalage d'affichage de chaque ennemi par rapport à l'axe de la route (en cases), mis à jour par `spreadCrowd`. */
  private crowd = new Map<number, { x: number; y: number }>();
  private enemyCycle = new Map<number, number>();
  private heroCycle = 0;
  /** Fluidité mesurée : si le téléphone peine, l'éclat est coupé tout seul. */
  private slowFor = 0;
  /** Paliers d'économie déjà appliqués : 1 = sans éclat, 2 = résolution réduite, 3 = effets réduits. */
  private saver = TOUCH ? 1 : 0;
  /** Fourni par createGame : change la densité du canvas. */
  setDensity: (d: number) => void = () => {};
  private lastBaseHp = -1;
  private dustClock = 0;
  private bloom: Phaser.FX.Bloom | null = null;
  onTap: (tap: Tap, x: number, y: number) => void = () => {};
  /** Glisser une tour sur une autre les fusionne. L'interface dit si le joueur en a le droit. */
  canFuse: () => boolean = () => false;
  onFuse: (towerId: number, fromId: number) => void = () => {};
  /** Fusion en cours de geste : tour tenue et position du doigt, en cases. */
  private carry: { id: number; x: number; y: number } | null = null;
  private fuseTarget(): TowerState | null {
    const c = this.carry;
    if (!c || !this.cur) return null;
    const from = this.cur.towers.find((q) => q.id === c.id);
    let best: TowerState | null = null;
    let bd = 0.95;
    for (const o of this.cur.towers) {
      const d = Math.hypot(o.x - c.x, o.y - c.y);
      if (d < bd && !fusionBlock(o, from)) {
        bd = d;
        best = o;
      }
    }
    return best;
  }
  selectedTower: number | null = null;
  selectedSlot: number | null = null;
  /** Case du chemin ou piège sélectionné. */
  private cell: { x: number; y: number } | null = null;
  set selectedCell(c: { x: number; y: number } | null) {
    this.cell = c && (this.flipped ? { x: c.y, y: c.x } : { x: c.x, y: c.y });
  }
  /** Aperçu de portée (en cases) d'une tour qu'on envisage de poser sur l'emplacement sélectionné. */
  previewType: TowerTypeId | null = null;
  /** Compétence de zone armée : le prochain appui sur la carte la lance. */
  armed: AbilityId | null = null;
  /** La caméra suit le héros (pour le joueur qui le contrôle), sauf juste après un glissement. */
  follow = false;
  private zoom = 1;
  /** Vue de loin, les unités sont dessinées un peu plus grandes que leur case pour rester lisibles. */
  private get unitScale() {
    return Phaser.Math.Clamp(1 + (31 - (this.zoom * TILE) / DPR) * 0.032, 1, 1.35);
  }
  private terrain: Phaser.GameObjects.Image | null = null;
  private cx = 0;
  private cy = 0;
  private userZoomed = false;
  private lastDrag = 0;

  constructor() {
    super('game');
  }

  preload() {
    for (const [key, art] of Object.entries(ART)) if (!SHEETS[key]) this.load.svg(key, art.url, { width: art.size, height: art.size });
    for (const [key, url] of Object.entries(SHEETS)) this.load.svg(key, url, { width: FRAME_SIZE * 4, height: FRAME_SIZE * 2 });
  }

  /** Efface la sélection et les effets en cours (nouvelle partie, retour à l'accueil). */
  reset() {
    this.selectedTower = null;
    this.selectedSlot = null;
    this.armed = null;
    this.fx = [];
    this.buffer = [];
    this.prev = this.cur = null;
    this.enemyHp.clear();
    this.spawnedAt.clear();
    this.lastBaseHp = -1;
  }

  /** Bataille de démonstration derrière le menu : pas d'aides de jeu à l'écran. */
  demo = false;
  /** Cette carte est-elle déjà dessinée ? (Rien à recalculer : la partie démarre sans attente.) */
  shows(map: GameMap) {
    return this.ready && !!this.source && this.source.requestedSeed === map.requestedSeed;
  }
  /** Retire les unités en gardant le décor. */
  clearUnits() {
    for (const v of this.towers.values()) {
      v.base.destroy();
      v.head?.destroy();
      v.second?.destroy();
    }
    for (const m of [this.enemies, this.pickups]) {
      for (const img of m.values()) img.destroy();
      m.clear();
    }
    this.towers.clear();
    this.enemyHeading.clear();
    this.enemyCycle.clear();
    this.crowd.clear();
    this.hero?.destroy();
    this.hero = null;
    this.lastRaw = null;
    this.userZoomed = false;
    this.reset();
    this.layout(true);
  }

  setMap(map: GameMap) {
    this.source = map;
    this.lastRaw = null;
    this.orient();
    this.prev = this.cur = null;
    this.buffer = [];
    if (this.ready) this.drawStatic();
  }

  /** Choisit le sens de la carte selon l'écran. Renvoie vrai si le sens a changé. */
  private orient(): boolean {
    const g = this.scale?.gameSize;
    const flip = g ? g.height > g.width : window.innerHeight > window.innerWidth;
    const changed = flip !== this.flipped || !this.map;
    this.flipped = flip;
    this.map = flip ? flipMap(this.source) : this.source;
    return changed;
  }

  /** L'écran a changé de taille ou de sens : on redresse la carte si besoin, sans perdre la partie affichée. */
  private onResize() {
    if (this.source && this.ready && this.orient()) {
      const raw = this.lastRaw;
      const cell = this.cell;
      this.buffer = [];
      this.prev = this.cur = null;
      this.fx = [];
      this.enemyHeading.clear();
      this.cell = cell && { x: cell.y, y: cell.x };
      this.drawStatic();
      if (raw) this.pushState(raw, []);
    } else this.layout();
  }

  create() {
    for (const key of Object.keys(SHEETS)) {
      const tex = this.textures.get(key);
      for (let i = 0; i < FRAMES; i++) tex.add(i, 0, (i % 4) * FRAME_SIZE, Math.floor(i / 4) * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE);
    }
    this.ready = true;
    if (this.map) this.drawStatic();
    this.setupGestures();
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.zoomBy(dy > 0 ? 0.9 : 1.1));
    this.scale.on('resize', () => this.onResize());
    this.layout(true);
  }

  /**
   * Gestes tactiles et souris gérés directement avec les événements natifs du navigateur (et non le suivi de Phaser) :
   * chaque doigt est suivi par son identifiant, et un relâchement ou une annulation perdus ne peuvent plus bloquer la carte.
   * Un appui court sélectionne ; glisser déplace la carte ; pincer (ou la molette) zoome.
   */
  private setupGestures() {
    const canvas = this.game.canvas;
    const pts = new Map<number, { x: number; y: number; sx: number; sy: number }>();
    let dragging = false;
    let pinch = 0;
    let tapCandidate = false;
    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * DPR, y: (e.clientY - r.top) * DPR };
    };
    const reset = () => {
      pts.clear();
      dragging = false;
      pinch = 0;
      tapCandidate = false;
      this.carry = null;
    };
    const at = (p: { x: number; y: number }) => {
      const w = this.cameras.main.getWorldPoint(p.x, p.y);
      return { x: w.x / TILE - 0.5, y: w.y / TILE - 0.5 };
    };
    const twoGap = () => {
      const [a, b] = [...pts.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* sans capture, on garde quand même le suivi */
      }
      // Plus de deux doigts déclarés : un relâchement a été perdu, on repart de zéro.
      if (pts.size >= 2) reset();
      const p = local(e);
      pts.set(e.pointerId, { ...p, sx: p.x, sy: p.y });
      if (pts.size === 1) {
        dragging = false;
        tapCandidate = true;
      } else {
        tapCandidate = false;
        dragging = true;
        this.carry = null;
        pinch = twoGap();
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const q = pts.get(e.pointerId);
      if (!q) return;
      const p = local(e);
      const dx = p.x - q.x;
      const dy = p.y - q.y;
      q.x = p.x;
      q.y = p.y;
      if (pts.size >= 2) {
        const d = twoGap();
        if (pinch > 0 && d > 0) this.zoomBy(d / pinch);
        pinch = d;
        return;
      }
      if (!dragging && Math.hypot(p.x - q.sx, p.y - q.sy) > 10 * DPR) {
        dragging = true;
        tapCandidate = false;
        // Le geste part d'une tour qui a une partenaire possible : on la prend au lieu de déplacer la carte.
        if (this.cur && this.canFuse()) {
          const o = at({ x: q.sx, y: q.sy });
          const held = this.cur.towers.find((w) => Math.hypot(w.x - o.x, w.y - o.y) < 0.6);
          if (held && this.cur.towers.some((w) => !fusionBlock(w, held))) this.carry = { id: held.id, ...o };
        }
      }
      if (this.carry) {
        Object.assign(this.carry, at(p));
        return;
      }
      if (dragging && this.canPan()) {
        this.camTarget = null;
        this.cx -= dx / this.zoom;
        this.cy -= dy / this.zoom;
        this.lastDrag = performance.now();
        this.applyCamera();
      }
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!pts.has(e.pointerId)) return;
      const tap = !cancelled && tapCandidate && pts.size === 1;
      const p = local(e);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      const held = this.carry;
      const mate = cancelled ? null : this.fuseTarget();
      this.carry = null;
      if (pts.size === 0) {
        dragging = false;
        tapCandidate = false;
      }
      if (held && mate) return this.onFuse(mate.id, held.id);
      if (!tap || !this.map || !this.cur) return;
      const w = this.cameras.main.getWorldPoint(p.x, p.y);
      const x = w.x / TILE - 0.5;
      const y = w.y / TILE - 0.5;
      const hit = this.resolveTap(x, y);
      if (this.flipped) this.onTap(hit.kind === 'path' || hit.kind === 'ground' ? { ...hit, x: hit.y, y: hit.x } : hit, y, x);
      else this.onTap(hit, x, y);
    };
    canvas.addEventListener('pointerup', (e) => end(e, false));
    canvas.addEventListener('pointercancel', (e) => end(e, true));
    canvas.addEventListener('lostpointercapture', (e) => end(e, true));
    // Filets de sécurité : application en arrière-plan, perte de focus.
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
  }

  // ------------------------------------------------------------------ caméra

  private get worldW() {
    return (this.map?.width ?? 1) * TILE;
  }
  private get worldH() {
    return (this.map?.height ?? 1) * TILE;
  }
  /** Partie de l'écran laissée libre par l'interface, en pixels du canvas. */
  private free() {
    const { width, height } = this.scale.gameSize;
    const { l, t, r, b } = this.insets;
    return { x: l * DPR, y: t * DPR, w: Math.max(80, width - (l + r) * DPR), h: Math.max(80, height - (t + b) * DPR) };
  }
  setInsets(next: Insets) {
    const o = this.insets;
    if (Math.abs(o.l - next.l) + Math.abs(o.t - next.t) + Math.abs(o.r - next.r) + Math.abs(o.b - next.b) < 1) return;
    this.insets = next;
    this.layout();
  }
  /** Place prise par un panneau, en plus de l'interface (null : aucun panneau). */
  setCover(c: Insets | null) {
    this.cover = c ?? NO_INSETS;
  }
  private fitZoom() {
    const f = this.free();
    return Math.min(f.w / this.worldW, f.h / this.worldH);
  }
  /** Zoom par défaut : tout le champ de bataille. Sur un écran vraiment petit, des cases assez grandes pour le doigt. */
  private defaultZoom() {
    return Math.max(this.fitZoom(), (MIN_TILE * DPR) / TILE);
  }
  /** Vrai quand la carte dépasse de l'écran : on peut alors la faire glisser. */
  canPan() {
    return this.zoom > this.fitZoom() * 1.01;
  }
  private layout(reset = false) {
    if (!this.map || !this.ready) return;
    if (reset) {
      this.userZoomed = false;
      this.cx = this.worldW / 2;
      this.cy = this.worldH / 2;
    }
    if (!this.userZoomed) this.zoom = this.defaultZoom();
    this.zoom = Phaser.Math.Clamp(this.zoom, this.fitZoom(), Math.max(1.8 * DPR, this.fitZoom()));
    this.applyCamera();
  }
  /** (cx, cy) : point de la carte placé au centre de la zone libre. */
  private applyCamera() {
    const cam = this.cameras.main;
    const { width, height } = this.scale.gameSize;
    const f = this.free();
    const c = this.coverNow;
    const k = DPR / this.zoom;
    const clamp = (v: number, world: number, half: number, before: number, after: number) => {
      const lo = Math.min(half, world / 2);
      return Phaser.Math.Clamp(v, lo - before * k, world - lo + after * k);
    };
    this.cx = clamp(this.cx, this.worldW, f.w / this.zoom / 2, c.l, c.r);
    this.cy = clamp(this.cy, this.worldH, f.h / this.zoom / 2, c.t, c.b);
    cam.setZoom(this.zoom * (1 + this.punch));
    cam.centerOn(this.cx + (width / 2 - f.x - f.w / 2) / this.zoom, this.cy + (height / 2 - f.y - f.h / 2) / this.zoom);
  }
  /** Position à l'écran (pixels CSS) du centre d'une case de la simulation. */
  screenOf(x: number, y: number) {
    if (this.flipped) [x, y] = [y, x];
    const v = this.cameras.main.worldView;
    return { x: ((px(x) - v.x) * this.zoom) / DPR, y: ((px(y) - v.y) * this.zoom) / DPR };
  }
  private zoomBy(factor: number) {
    this.zoom *= factor;
    this.userZoomed = true;
    this.lastDrag = performance.now();
    this.layout();
  }
  /** Bascule entre tout le champ de bataille et une vue rapprochée. */
  toggleOverview() {
    const fit = this.fitZoom();
    const wide = this.zoom > fit * 1.05;
    this.zoom = wide ? fit : fit * 1.8;
    this.userZoomed = !wide;
    this.layout();
  }
  /** Décale la carte juste assez pour qu'une case ne soit pas cachée par le panneau ouvert. */
  focusOn(x: number, y: number) {
    if (this.flipped) [x, y] = [y, x];
    const f = this.free();
    const c = this.cover;
    const m = TILE * 1.6;
    // Demi-étendue visible autour du centre de la zone libre, une fois le panneau retiré.
    const left = this.cx - f.w / 2 / this.zoom + (c.l * DPR) / this.zoom + m;
    const right = this.cx + f.w / 2 / this.zoom - (c.r * DPR) / this.zoom - m;
    const top = this.cy - f.h / 2 / this.zoom + (c.t * DPR) / this.zoom + m;
    const bottom = this.cy + f.h / 2 / this.zoom - (c.b * DPR) / this.zoom - m;
    const wx = px(x), wy = px(y);
    const dx = wx < left ? wx - left : wx > right ? wx - right : 0;
    const dy = wy < top ? wy - top : wy > bottom ? wy - bottom : 0;
    if (!dx && !dy) return;
    this.camTarget = { x: this.cx + dx, y: this.cy + dy };
    this.camUntil = performance.now() + 1200;
    this.lastDrag = performance.now();
  }

  /** Ce que le doigt visait : l'élément le plus proche, avec une tolérance d'autant plus large que la carte est vue de loin. */
  private resolveTap(x: number, y: number): Tap {
    const s = this.cur!;
    const tileCss = (this.zoom * TILE) / DPR;
    const reach = Phaser.Math.Clamp(24 / tileCss, 0.55, 0.95);
    let best: Tap | null = null;
    let bd = reach;
    const consider = (list: { x: number; y: number }[], bonus: number, make: (i: number) => Tap) =>
      list.forEach((o, i) => {
        const d = Math.hypot(o.x - x, o.y - y) - bonus;
        if (d < bd) {
          bd = d;
          best = make(i);
        }
      });
    const cx = Math.round(x);
    const cy = Math.round(y);
    if (cx >= 0 && cy >= 0 && cx < this.map.width && cy < this.map.height && this.map.terrain[cy * this.map.width + cx] === 'path') {
      best = { kind: 'path', x: cx, y: cy };
      bd = Math.min(reach, Math.hypot(cx - x, cy - y));
    }
    consider(this.map.slots, 0.1, (i) => ({ kind: 'slot', id: this.map.slots[i].id }));
    consider(this.map.deposits, 0.1, (i) => ({ kind: 'deposit', id: this.map.deposits[i].id }));
    consider(this.map.prospectZones, 0.1, (i) => ({ kind: 'prospect', id: this.map.prospectZones[i].id }));
    consider(s.traps ?? [], 0.12, (i) => ({ kind: 'trap', id: s.traps[i].id }));
    // Une tour l'emporte sur son emplacement ; en vague, un ennemi l'emporte sur la route qu'il occupe.
    consider(s.towers, 0.15, (i) => ({ kind: 'tower', id: s.towers[i].id }));
    // Ils bougent : tolérance plus large, surtout pour un meneur ou un boss, qu'on cherche à désigner.
    let ed = reach + 0.35;
    let foe: Tap | null = null;
    for (const e of s.enemies) {
      const seen = this.enemies.get(e.id);
      const ex = seen ? seen.x / TILE - 0.5 : e.x;
      const ey = seen ? seen.y / TILE - 0.5 : e.y;
      const d = Math.hypot(ex - x, ey - y) - (e.leader || ENEMIES[e.type].boss ? 0.45 : 0);
      if (d < ed) {
        ed = d;
        foe = { kind: 'enemy', id: e.id };
      }
    }
    const solid = best as Tap | null;
    if (foe && (!solid || solid.kind === 'path' || solid.kind === 'trap' || ed < bd - 0.1)) return foe;
    return best ?? { kind: 'ground', x: cx, y: cy };
  }

  // ------------------------------------------------------------------ décor

  /** Place une illustration centrée sur une case (vue de dessus). `size` est en cases. */
  private sprite(key: string, x: number, y: number, size: number) {
    const img = this.add.image(px(x), px(y), key).setOrigin(0.5, 0.5);
    img.setDisplaySize(size * TILE, size * TILE);
    img.setDepth(100);
    return img;
  }

  /** Le décor ne change jamais : on le dessine une seule fois. Planète alien aux couleurs vives. */
  private drawStatic() {
    this.children.removeAll(true);
    this.towers.clear();
    this.enemies.clear();
    this.pickups.clear();
    this.hero = null;
    const m = this.map;
    const W = m.width;
    const cells = (fn: (x: number, y: number, i: number) => void) => {
      for (let y = 0; y < m.height; y++) for (let x = 0; x < W; x++) fn(x, y, y * W + x);
    };
    // Décor dessiné une seule fois, à la finesse utile et pas plus : c'est l'opération la plus lourde du jeu.
    if (this.textures.exists('terrain')) this.textures.remove('terrain');
    const fullW = W * TILE + TERRAIN_PAD * 2;
    const fullH = m.height * TILE + TERRAIN_PAD * 2;
    const maxTex = Math.min(4096, (this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).getMaxTextureSize?.() ?? 4096);
    const scale = Math.min(TOUCH ? 1.35 : 1.9, maxTex / Math.max(fullW, fullH));
    this.textures.addCanvas('terrain', bakeTerrain(m, TILE, scale));
    this.terrain = this.add.image(-TERRAIN_PAD, -TERRAIN_PAD, 'terrain').setOrigin(0, 0).setDisplaySize(fullW, fullH).setDepth(0);
    const biome = biomeOf(m);
    this.cameras.main.setBackgroundColor(biome.edge);

    cells((x, y, i) => m.terrain[i] === 'rock' && this.sprite('rock', x, y, 0.95));
    this.depositViews = m.deposits.map((d) => this.sprite('deposit', d.x, d.y, 0.98));
    this.digViews = m.prospectZones.map((z) => this.sprite('dig', z.x, z.y, 0.98));
    for (const sp of m.spawns) this.sprite('portal', sp.x, sp.y, 1.35);
    this.sprite('base', m.base.x, m.base.y, 1.9).setDepth(101);

    this.under = this.add.graphics().setDepth(105);
    this.mid = this.add.graphics().setDepth(131);
    this.fuseLabel = null;
    this.carry = null;
    this.shadows = this.add.graphics().setDepth(138);
    this.ui = this.add.graphics().setDepth(5000);
    this.fxg = this.add.graphics().setDepth(6000);
    // Recréés à chaque partie : les objets précédents ont été détruits avec la scène.
    this.effects = new Effects(this);
    this.bloom = null;
    this.applyFxQuality();
    this.addAmbience(biome.glow, biome.mote);
    this.layout(true);
  }

  // ------------------------------------------------------------------ états et effets

  pushState(state: GameState, events: GameEvent[]) {
    this.lastRaw = state;
    if (this.flipped) {
      state = flipState(state);
      events = events.map(flipEvent);
    }
    const now = performance.now();
    const last = this.buffer[this.buffer.length - 1];
    if (last) this.gap = this.gap * 0.85 + Math.min(300, Math.max(30, now - last.at)) * 0.15;
    this.buffer.push({ at: now, state, events, played: false });
    if (this.buffer.length > 30) this.buffer.splice(0, this.buffer.length - 30);
    this.cur = state;
  }

  /** Ambiance : halos lumineux (base, portails, gisements), ombres de nuages qui glissent, poussières en suspension. */
  private clouds: { img: Phaser.GameObjects.Image; vx: number; vy: number }[] = [];
  private pulses: { img: Phaser.GameObjects.Image; base: number; phase: number }[] = [];
  private addAmbience(glow: number, mote: number) {
    const m = this.map;
    this.clouds = [];
    this.pulses = [];
    const halo = (x: number, y: number, size: number, color: number, alpha: number, depth = 99) => {
      const img = this.add.image(px(x), px(y), 'p_glow').setBlendMode(Phaser.BlendModes.ADD).setTint(color).setAlpha(alpha).setDisplaySize(size * TILE, size * TILE).setDepth(depth);
      this.pulses.push({ img, base: alpha, phase: (x * 7 + y * 13) % 6 });
      return img;
    };
    halo(m.base.x, m.base.y, 6, glow, 0.45);
    for (const sp of m.spawns) halo(sp.x, sp.y, 4.5, 0xb46bff, 0.45);
    for (const d of m.deposits) halo(d.x, d.y, 2.2, 0xffc93c, 0.3);
    if (this.effects?.quality !== 'high') return;
    for (let i = 0; i < 4; i++) {
      const size = (9 + i * 3) * TILE;
      const img = this.add.image(Math.random() * this.worldW, Math.random() * this.worldH, 'p_glow').setTint(0x000000).setAlpha(0.22).setDisplaySize(size * 1.5, size).setDepth(4000);
      this.clouds.push({ img, vx: 9 + i * 3, vy: 3 + i });
    }
    const climate = biomeOf(m).id;
    const snow = climate === 'toundra';
    const sand = climate === 'desert';
    const ash = climate === 'volcan';
    this.add
      .particles(0, 0, 'p_dot', {
        x: { min: 0, max: m.width * TILE },
        y: { min: 0, max: m.height * TILE },
        lifespan: { min: 3500, max: 6500 },
        speedX: sand ? { min: 65, max: 95 } : { min: -12, max: 18 },
        speedY: snow ? { min: 25, max: 52 } : ash ? { min: -65, max: -22 } : { min: -14, max: -3 },
        scale: { min: 0.08, max: 0.22 },
        alpha: { values: [0, 0.85, 0.5, 0.85, 0] },
        tint: mote,
        frequency: snow ? 65 : 115,
        blendMode: 'ADD',
      })
      .setDepth(4100);
  }
  private updateAmbience(t: number, dt: number) {
    for (const p of this.pulses) p.img.setAlpha(p.base * (0.8 + 0.2 * Math.sin(t * 2 + p.phase)));
    for (const c of this.clouds) {
      c.img.x += c.vx * dt;
      c.img.y += c.vy * dt;
      const w = c.img.displayWidth / 2;
      if (c.img.x - w > this.worldW) c.img.x = -w;
      if (c.img.y - w > this.worldH) c.img.y = -w;
    }
  }

  /** Moins de 38 images par seconde pendant 1,5 s : on allège d'un cran, du plus coûteux au plus visible. */
  private watchFps(dt: number, deltaMs: number) {
    if (this.saver >= 3) return;
    this.slowFor = deltaMs > 26 && deltaMs < 400 ? this.slowFor + dt : Math.max(0, this.slowFor - dt * 2);
    if (this.slowFor < 1.5) return;
    this.slowFor = -2; // le temps que le nouveau réglage fasse effet
    this.saver++;
    if (this.saver === 1) this.applyFxQuality();
    else if (this.saver === 2) this.setDensity(Math.max(1.25, DPR * 0.7));
    else if (this.effects) this.effects.quality = 'low';
  }

  /** Éclat (bloom) sur les tirs et explosions : uniquement en qualité élevée et en WebGL. */
  applyFxQuality() {
    if (!this.fxg || !this.effects) return;
    const want = this.saver === 0 && this.effects.quality === 'high' && this.game.renderer.type === Phaser.WEBGL;
    if (want && !this.bloom) this.bloom = this.fxg.postFX?.addBloom(0xffffff, 1, 1, 1.1, 1.25) ?? null;
    else if (!want && this.bloom) {
      this.fxg.postFX?.remove(this.bloom);
      this.bloom = null;
    }
  }

  /**
   * Écarte les ennemis qui se chevauchent, dans la largeur de la route. Purement visuel : la simulation garde leur vraie position,
   * et les tirs visent l'ennemi là où il est dessiné. Les plus gros bougent le moins.
   */
  private spreadCrowd(list: { id: number; type: EnemyTypeId; x: number; y: number }[], dt: number) {
    const k = this.unitScale;
    const items = list.map((e) => {
      let o = this.crowd.get(e.id);
      const h = this.enemyHeading.get(e.id) ?? 0;
      const lane = laneOf(e);
      const home = { x: -Math.sin(h) * lane, y: Math.cos(h) * lane };
      if (!o) this.crowd.set(e.id, (o = { ...home }));
      return { e, o, h, home, r: bodyOf(e.type) * k, air: !!ENEMIES[e.type].flies };
    });
    const pull = Math.min(1, dt * 2.5);
    for (const a of items) {
      a.o.x += (a.home.x - a.o.x) * pull;
      a.o.y += (a.home.y - a.o.y) * pull;
    }
    const push = Math.min(0.5, dt * 9);
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        if (a.air !== b.air) continue;
        let dx = b.e.x + b.o.x - a.e.x - a.o.x;
        let dy = b.e.y + b.o.y - a.e.y - a.o.y;
        const min = a.r + b.r;
        if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
        let d = Math.hypot(dx, dy);
        if (d >= min) continue;
        if (d < 0.02) {
          const ang = (a.e.id * 2.4 + b.e.id) % 6.283;
          dx = Math.cos(ang) * 0.02;
          dy = Math.sin(ang) * 0.02;
          d = 0.02;
        }
        const f = ((min - d) / d) * push;
        const wa = b.r / min;
        a.o.x -= dx * f * wa;
        a.o.y -= dy * f * wa;
        b.o.x += dx * f * (1 - wa);
        b.o.y += dy * f * (1 - wa);
      }
    }
    for (const a of items) {
      // Dans le repère de la marche : un peu de large, davantage en long, pour rester sur la route.
      const c = Math.cos(a.h), n = Math.sin(a.h);
      const wide = a.air ? 0.9 : Math.max(0.1, 0.62 - a.r);
      const long = Phaser.Math.Clamp(a.o.x * c + a.o.y * n, -0.6, 0.6);
      const side = Phaser.Math.Clamp(-a.o.x * n + a.o.y * c, -wide, wide);
      a.o.x = long * c - side * n;
      a.o.y = long * n + side * c;
    }
  }

  /** Effets visuels d'un état : joués au moment où cet état s'affiche, pour rester en phase avec les positions. */
  private playEvents(state: GameState, events: GameEvent[]) {
    const ring = (x: number, y: number, r: number, color: number, life: number) =>
      this.fx.push({ kind: 'ring', x1: x, y1: y, x2: 0, y2: 0, r, color, life, max: life });
    for (const e of events) {
      if (e.t === 'skill') {
        const color = e.id === 'emp' ? 0x80eaff : e.id === 'drone' ? 0x59ffc4 : 0xffd35a;
        ring(e.x, e.y, SKILLS[e.id].radius || 1, color, 0.42);
        this.effects?.sparkle(px(e.x), px(e.y), color);
      } else if (e.t === 'combo') {
        const color = e.label === 'Réaction' ? 0xff9140 : 0x72faff;
        ring(e.x, e.y, e.radius, color, 0.35);
        this.effects?.number(px(e.x), px(e.y) - TILE * 0.6, e.label, '#baffff');
        if (e.radius > 1) this.effects?.explosion(px(e.x), px(e.y), e.radius * TILE, color);
      } else if (e.t === 'shot') {
        // Le tir vise l'ennemi là où il est affiché (dans son couloir), pas l'axe de la route.
        const hit = e.kind === 'baliste' ? undefined : state.enemies.find((q) => Math.abs(q.x - e.tx) < 0.12 && Math.abs(q.y - e.ty) < 0.12);
        if (hit) {
          const o = this.crowd.get(hit.id);
          e.tx += o?.x ?? 0;
          e.ty += o?.y ?? 0;
        }
        // Le projectile est purement visuel : il part de la tête de la tourelle vers la cible.
        // La foudre et le rayon sont des traits continus un peu plus longs ; les autres tirs sont des projectiles rapides.
        const life = e.kind === 'foudre' ? 0.2 : e.kind === 'laser' ? 0.13 : 0.14;
        // Un seul rayon par laser : le nouveau remplace l'ancien, au lieu de s'empiler en trait épais.
        if (e.kind === 'laser') this.fx = this.fx.filter((q) => q.tower !== 'laser' || q.x1 !== e.fx || q.y1 !== e.fy - HEAD_LIFT);
        this.fx.push({ kind: 'shot', tower: e.kind, x1: e.fx, y1: e.fy - HEAD_LIFT, x2: e.tx, y2: e.ty, r: 0, color: SHOT_COLOR[e.kind], life, max: life, splash: e.splash, pts: e.chain, seed: (e.fx * 31 + e.fy * 17 + e.tx * 7 + e.ty * 3) | 0 });
        for (const [id, view] of this.towers) {
          const t = state.towers.find((q) => q.id === id);
          if (t && t.x === e.fx && t.y === e.fy) {
            const a = Math.atan2(e.ty - e.fy + HEAD_LIFT, e.tx - e.fx);
            if (e.second) view.aim2 = a;
            else {
              view.aim = a;
              view.kick = 1;
            }
          }
        }
        const fxs = this.effects;
        if (fxs) {
          const col = SHOT_COLOR[e.kind];
          const hx = px(e.fx) + Math.cos(Math.atan2(e.ty - e.fy, e.tx - e.fx)) * TILE * 0.4;
          const hy = px(e.fy - HEAD_LIFT) + Math.sin(Math.atan2(e.ty - e.fy, e.tx - e.fx)) * TILE * 0.4;
          if (e.kind !== 'laser') fxs.muzzle(hx, hy, col);
          const tx = px(e.tx);
          const ty = px(e.ty);
          const pts = e.chain;
          this.time.delayedCall(life * 1000, () => {
            if (e.kind === 'givre') fxs.frost(tx, ty);
            else if (e.splash > 0) {
              fxs.explosion(tx, ty, e.splash * TILE, col);
              if (e.splash >= 1.6) fxs.shake(0.0025, 120);
            } else fxs.impact(tx, ty, col, e.kind === 'laser' ? 0.4 : 1);
            if (pts) for (let k = 0; k + 1 < pts.length; k += 2) fxs.impact(px(pts[k]), px(pts[k + 1]), col, 0.8);
          });
        }
      } else if (e.t === 'death') {
        const life = e.boss ? 0.7 : 0.4;
        this.fx.push({ kind: 'burst', x1: e.x, y1: e.y, x2: 0, y2: 0, r: e.boss ? 2 : 0.7, color: e.boss ? 0xffd84a : 0xffffff, life, max: life, seed: (e.x * 31 + e.y * 17) % 7 });
        this.effects?.death(px(e.x), px(e.y), e.boss ? 0xffd84a : 0xc4cee8, e.boss);
        if (e.boss) {
          this.effects?.shake(0.012, 450);
          this.punch = Math.max(this.punch, 0.14);
          if (!this.demo) {
            this.cameras.main.flash(260, 255, 236, 190);
            buzz('boss');
          }
          ring(e.x, e.y, 3.2, 0xffd84a, 0.9);
        }
      } else if (e.t === 'chain') {
        const hot = e.n >= 25 ? 0xff5d5d : e.n >= 15 ? 0xff9d3c : 0xffd84a;
        ring(e.x, e.y, 0.8 + e.n / 30, hot, 0.5);
        this.effects?.number(px(e.x), px(e.y) - TILE * 0.8, `Chaîne ×${e.n}`, `#${hot.toString(16)}`, true);
        if (e.n >= 15) this.effects?.shake(0.003, 160);
        if (!this.demo) buzz('chain');
      } else if (e.t === 'charge') {
        ring(e.x, e.y, 1.6, 0xff5d5d, 0.5);
        this.effects?.number(px(e.x), px(e.y) - TILE, 'Charge !', '#ff8f8f', true);
        this.effects?.shake(0.005, 260);
      } else if (e.t === 'fuse') {
        for (const [r, life] of [[1, 0.35], [1.8, 0.55], [2.6, 0.8]]) ring(e.x, e.y, r, 0xffd84a, life);
        this.effects?.evolve(px(e.x), px(e.y), 0xffd84a);
        this.effects?.number(px(e.x), px(e.y) - TILE * 0.9, e.name, '#ffd84a', true);
        this.effects?.shake(0.005, 240);
        this.punch = Math.max(this.punch, 0.06);
        buzz('fuse');
      } else if (e.t === 'ultimate') this.playUltimate(e, ring);
      else if (e.t === 'leader') {
        ring(e.x, e.y, e.radius, 0xffd84a, 0.6);
        this.effects?.sparkle(px(e.x), px(e.y), 0xffd84a, 18);
        this.effects?.number(px(e.x), px(e.y) - TILE * 0.7, 'Meneur abattu', '#ffd84a', true);
        this.effects?.shake(0.004, 180);
      } else if (e.t === 'ability') {
        if (e.id === 'foudre') {
          this.effects?.explosion(px(e.x), px(e.y), e.radius * TILE, 0xfff36b);
          this.effects?.shake(0.006, 250);
        }
        if (e.id === 'foudre') this.fx.push({ kind: 'bolt', x1: e.x, y1: e.y, x2: 0, y2: 0, r: e.radius, color: 0xfff36b, life: 0.45, max: 0.45, seed: e.x * 13 + e.y });
        else ring(e.x, e.y, e.radius, e.id === 'ralentir' ? 0x5ad7ff : 0xffd84a, 0.7);
      } else if (e.t === 'hit') {
        ring(e.x, e.y, 0.55, 0xff5d5d, 0.25);
        this.effects?.impact(px(e.x), px(e.y), 0xff5d5d, 0.8);
      } else if (e.t === 'heal') {
        // Soin : quelques étincelles vertes suffisent (l'aura du soigneur est déjà dessinée au sol).
        this.effects?.sparkle(px(e.x), px(e.y), 0x7dffc0, 5);
      } else if (e.t === 'income' && this.map) {
        this.effects?.sparkle(px(this.map.base.x), px(this.map.base.y), 0xffd84a, 16);
        this.effects?.number(px(this.map.base.x), px(this.map.base.y) - TILE, `+${e.amount}`, '#ffd84a', true);
      } else if (e.t === 'wave' && e.boss) this.effects?.shake(0.008, 600);
      else if (e.t === 'blast') {
        ring(e.x, e.y, e.radius, 0xff8a3d, 0.4);
        this.effects?.explosion(px(e.x), px(e.y), e.radius * TILE);
        this.effects?.shake(0.004, 160);
        this.fx.push({ kind: 'burst', x1: e.x, y1: e.y, x2: 0, y2: 0, r: e.radius * 1.4, color: 0xff5d3d, life: 0.45, max: 0.45, seed: (e.x * 13 + e.y) % 7 });
      }
    }
    if (this.fx.length > 300) this.fx.splice(0, this.fx.length - 300);
  }

  /** Attaque ultime : chaque type de tourelle a la sienne. Les impacts s'échelonnent pour qu'on les lise. */
  private playUltimate(e: Extract<GameEvent, { t: 'ultimate' }>, ring: (x: number, y: number, r: number, color: number, life: number) => void) {
    const fxs = this.effects;
    const col = SHOT_COLOR[e.kind];
    ring(e.x, e.y, 1, 0xffffff, 0.25);
    ring(e.x, e.y, e.radius, col, 0.7);
    fxs?.evolve(px(e.x), px(e.y), col);
    fxs?.number(px(e.x), px(e.y) - TILE * 0.9, ULTIMATE.names[e.kind], `#${col.toString(16).padStart(6, '0')}`, true);
    fxs?.shake(0.004, 260);
    const later = (ms: number, f: () => void) => this.time.delayedCall(ms, f);
    if (e.kind === 'baliste') {
      // Trait d'un bord à l'autre de la carte.
      const far = 40;
      this.fx.push({ kind: 'beam', x1: e.x, y1: e.y, x2: e.x + Math.cos(e.angle) * far, y2: e.y + Math.sin(e.angle) * far, r: 0.7, color: col, life: 0.55, max: 0.55 });
    }
    for (let i = 0; i + 1 < e.hits.length; i += 2) {
      const [x, y] = [e.hits[i], e.hits[i + 1]];
      const wait = Math.min(420, i * 22);
      later(wait, () => {
        if (e.kind === 'canon') {
          fxs?.explosion(px(x), px(y), TILE * 1.3, 0xff8a3d);
          ring(x, y, 1, 0xff8a3d, 0.35);
        } else if (e.kind === 'givre') fxs?.frost(px(x), px(y));
        else if (e.kind === 'foudre') {
          this.fx.push({ kind: 'bolt', x1: x, y1: y, x2: 0, y2: 0, r: 0.7, color: 0xfff36b, life: 0.35, max: 0.35, seed: x * 13 + y });
          fxs?.impact(px(x), px(y), 0xfff36b, 1.2);
        } else if (e.kind === 'laser') {
          this.fx.push({ kind: 'beam', x1: e.x, y1: e.y, x2: x, y2: y, r: 0.22, color: col, life: 0.35, max: 0.35 });
          fxs?.explosion(px(x), px(y), TILE * 0.8, col);
        } else if (e.kind === 'relais') fxs?.sparkle(px(x), px(y), 0x7dffc0, 14);
        else fxs?.impact(px(x), px(y), col, 1.4);
      });
    }
    if (e.kind === 'givre') for (const k of [0.5, 0.8]) later(k * 200, () => ring(e.x, e.y, e.radius * k, 0xd8f6ff, 0.5));
  }

  /** Barre arrondie avec contour épais. */
  /** Zone de tir : cercle, ligne droite ou cône, avec un liseré sombre pour rester lisible sur tous les terrains. */
  private drawZone(g: Phaser.GameObjects.Graphics, x: number, y: number, st: { shape: string; range: number; minRange: number; beamWidth: number; coneHalf: number }, facing: number, color: number) {
    const R = st.range * TILE;
    const a = (facing * Math.PI) / 4;
    const path = () => {
      g.beginPath();
      if (st.shape === 'cone') {
        g.moveTo(x, y);
        g.arc(x, y, R, a - st.coneHalf, a + st.coneHalf, false);
      } else {
        g.arc(x, y, R, 0, Math.PI * 2, false);
      }
      g.closePath();
    };
    path();
    g.fillStyle(color, 0.2).fillPath();
    path();
    g.lineStyle(7, INK, 0.75).strokePath();
    path();
    g.lineStyle(3.5, color, 1).strokePath();
    if (st.minRange > 0 && st.shape !== 'cone') g.lineStyle(2, 0xff5d5d, 0.8).strokeCircle(x, y, st.minRange * TILE);
    if (st.shape === 'cone') {
      // Flèche d'orientation.
      const c = Math.cos(a);
      const s = Math.sin(a);
      const tip = TILE * 0.95;
      g.fillStyle(color, 1).fillTriangle(x + c * tip, y + s * tip, x + c * (tip - 11) - s * 7, y + s * (tip - 11) + c * 7, x + c * (tip - 11) + s * 7, y + s * (tip - 11) - c * 7);
    }
  }

  /**
   * Identité visuelle d'une tour : un socle lumineux à la couleur de son type,
   * et un anneau par niveau d'amélioration, à la couleur de la voie choisie (le dernier niveau tourne et brille).
   */
  private drawDome(s: GameState, t: number) {
    const g = this.under!;
    const x = px(this.map.base.x), y = px(this.map.base.y);
    const hp = s.baseHp / s.stats.baseHpStart;
    const color = hp <= 0.3 ? 0xff4b64 : hp <= 0.6 ? 0xffb74c : 0x77edff;
    const r = TILE * 1.04;
    g.fillStyle(color, 0.08 + Math.sin(t * 3) * 0.035).fillCircle(x, y, r);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6 + t * 0.16;
      g.lineStyle(4, color, i < Math.ceil(hp * 12) ? 0.95 : 0.15)
        .beginPath().arc(x, y, r, a, a + 0.44).strokePath();
    }
    for (let i = 0; i < Math.floor((1 - hp) * 7); i++) {
      const a = i * 2.4 + 0.45;
      const point = (k: number, d: number) => [x + r * k * Math.cos(a + d), y + r * k * Math.sin(a + d)] as const;
      for (const width of [4, 1.6]) {
        g.lineStyle(width, width === 4 ? INK : color).beginPath().moveTo(...point(0.94, 0))
          .lineTo(...point(0.67, 0.17)).lineTo(...point(0.58, -0.02)).lineTo(...point(0.33, 0.21)).strokePath();
      }
    }
    if (s.modules.includes('shield') && !s.shieldSpent) g.lineStyle(2, 0xffe267).strokeCircle(x, y, r + 6);
    for (const portal of this.map.spawns) {
      for (let i = 0; i < 3; i++) {
        const a = t * 1.8 + i * Math.PI * 2 / 3;
        g.lineStyle(3, 0xdab2ff, 0.82).beginPath().arc(px(portal.x), px(portal.y), TILE * 0.7, a, a + 1.3).strokePath();
      }
    }
  }

  private fuseLabel: Phaser.GameObjects.Text | null = null;
  /** Geste de fusion : les partenaires possibles brillent, un lien suit le doigt, et le nom du résultat s'affiche. */
  private drawCarry(g: Phaser.GameObjects.Graphics, s: GameState, t: number) {
    const from = s.towers.find((q) => q.id === this.carry!.id);
    if (!from) {
      this.carry = null;
      return;
    }
    const mate = this.fuseTarget();
    const poor = s.scrap < FUSION.cost;
    const col = poor ? 0xff5d5d : 0xffd84a;
    for (const o of s.towers) {
      if (fusionBlock(o, from)) continue;
      const r = TILE * (0.72 + Math.sin(t * 7) * 0.05);
      g.lineStyle(6, INK, 0.8).strokeCircle(px(o.x), px(o.y), r).lineStyle(3, col, o === mate ? 1 : 0.7).strokeCircle(px(o.x), px(o.y), r);
      if (o === mate) g.fillStyle(col, 0.3).fillCircle(px(o.x), px(o.y), r);
    }
    const end = mate ?? this.carry!;
    g.lineStyle(8, INK, 0.7).lineBetween(px(from.x), px(from.y), px(end.x), px(end.y)).lineStyle(4, col).lineBetween(px(from.x), px(from.y), px(end.x), px(end.y));
    g.fillStyle(col).fillCircle(px(end.x), px(end.y), 9).fillStyle(0xffffff).fillCircle(px(end.x), px(end.y), 4);
    this.fuseLabel ??= this.add.text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontSize: '15px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#0d1220dd', padding: { x: 8, y: 5 }, align: 'center' }).setOrigin(0.5, 1).setDepth(7100).setResolution(DPR * 1.5);
    const text = poor ? `Il faut ${FUSION.cost} ressources` : mate ? `${fusionName(mate.type, from.type)} · ${FUSION.cost}` : 'Glisse sur une tour qui brille';
    if (this.fuseLabel.text !== text) this.fuseLabel.setText(text);
    this.fuseLabel.setScale(Phaser.Math.Clamp((15 * DPR) / (15 * this.zoom), 1, 3));
    const half = this.fuseLabel.displayWidth / 2 + 4;
    this.fuseLabel.setVisible(true).setPosition(Phaser.Math.Clamp(px(end.x), half, Math.max(half, this.worldW - half)), Math.max(this.fuseLabel.displayHeight + 4, px(end.y) - TILE * 1.1));
  }

  private drawTowerSocle(tw: GameState['towers'][number], x: number, y: number, t: number, dead: boolean) {
    const u = this.under!;
    const col = dead ? 0x55596a : TOWER_COLOR[tw.type];
    u.fillStyle(0x030916, 0.45).fillEllipse(x + 4, y + 8, TILE * 1.15, TILE);
    u.lineStyle(5, 0x13182a, 0.88).strokeCircle(x, y + 3, TILE * 0.49);
    u.fillStyle(col, 0.1).fillCircle(x, y, TILE * 0.95);
    u.fillStyle(col, 0.16).fillCircle(x, y, TILE * 0.75);
    u.fillStyle(col, 0.24).fillCircle(x, y, TILE * 0.6);
    u.fillStyle(col, 0.35).fillCircle(x, y, TILE * 0.47);
    u.lineStyle(2.5, col, 0.95).strokeCircle(x, y, TILE * 0.47);
    if (!tw.path.length) return;
    const roots = TOWERS[tw.type].nodes.filter((n) => n.parent === null);
    const branch = Math.max(0, roots.findIndex((n) => n.id === tw.path[0]));
    const bc = dead ? 0x777a88 : BRANCH_COLOR[branch % BRANCH_COLOR.length];
    for (let k = 0; k < tw.path.length; k++) {
      const r = TILE * (0.56 + k * 0.085);
      const spin = k === 2 ? t * 1.6 : k * 0.5;
      const segs = 3 + k;
      const gap = 0.32;
      u.lineStyle(k === 2 ? 4 : 3, INK, 0.9);
      for (let i = 0; i < segs; i++) {
        const a0 = spin + (i / segs) * Math.PI * 2;
        u.beginPath().arc(x, y, r, a0, a0 + (Math.PI * 2) / segs - gap).strokePath();
      }
      u.lineStyle(k === 2 ? 2.6 : 1.8, bc, 1);
      for (let i = 0; i < segs; i++) {
        const a0 = spin + (i / segs) * Math.PI * 2;
        u.beginPath().arc(x, y, r, a0, a0 + (Math.PI * 2) / segs - gap).strokePath();
      }
    }
    if (tw.path.length >= 3 && !dead) {
      // Dernier niveau : halo pulsé.
      u.fillStyle(bc, 0.12 + Math.sin(t * 4 + tw.id) * 0.06).fillCircle(x, y, TILE * 0.9);
    }
  }

  /** Pièges : plan bleu en pointillés tant qu'ils ne sont pas construits, grisés une fois épuisés. */
  private drawTrap(tr: GameState['traps'][number], t: number) {
    const u = this.under!;
    const g = this.ui!;
    const x = px(tr.x);
    const y = px(tr.y);
    const h = TILE * 0.42;
    if (tr.built < 1) {
      u.fillStyle(0x35e0ff, 0.12).fillRoundedRect(x - h, y - h, h * 2, h * 2, 6);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + t * 0.6;
        u.lineStyle(2.5, 0x35e0ff, 0.9).beginPath().arc(x, y, h, a, a + 0.45).strokePath();
      }
      if (tr.built > 0) {
        g.lineStyle(7, INK).beginPath().arc(x, y, h + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * tr.built).strokePath();
        g.lineStyle(3.5, 0x35e0ff).beginPath().arc(x, y, h + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * tr.built).strokePath();
      }
      return;
    }
    const spent = tr.hp <= 0;
    if (tr.type === 'barricade') {
      const col = spent ? 0x55596a : 0xb07a45;
      u.fillStyle(INK, 1).fillRoundedRect(x - h - 3, y - h * 0.75 - 3, h * 2 + 6, h * 1.5 + 6, 6);
      for (let i = 0; i < 3; i++) u.fillStyle(i % 2 ? col : Phaser.Display.Color.ValueToColor(col).darken(15).color, 1).fillRect(x - h, y - h * 0.75 + i * h * 0.5, h * 2, h * 0.5 - 2);
      u.lineStyle(4, 0xc4cee8, 1).lineBetween(x - h, y - h * 0.6, x + h, y + h * 0.6).lineBetween(x - h, y + h * 0.6, x + h, y - h * 0.6);
      if (!spent && tr.hp < tr.maxHp) this.bar(g, x, y - h - 10, TILE * 0.8, 5, tr.hp / tr.maxHp, 0xffd84a);
    } else if (tr.type === 'mine') {
      u.fillStyle(INK, 1).fillCircle(x, y, h * 0.8);
      u.fillStyle(spent ? 0x55596a : 0x6b78a0, 1).fillCircle(x, y, h * 0.65);
      const blink = !spent && Math.sin(t * 6 + tr.id) > 0;
      u.fillStyle(blink ? 0xff3b3b : 0x5a1f2a, 1).fillCircle(x, y, h * 0.25);
      if (blink) u.fillStyle(0xff3b3b, 0.3).fillCircle(x, y, h * 0.5);
    } else {
      const col = spent ? 0x55596a : 0xd8e0f0;
      u.fillStyle(INK, 0.6).fillRoundedRect(x - h, y - h, h * 2, h * 2, 6);
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
          const cx = x - h * 0.66 + i * h * 0.66;
          const cy = y - h * 0.66 + j * h * 0.66;
          u.fillStyle(INK, 1).fillTriangle(cx - 6, cy + 5, cx + 6, cy + 5, cx, cy - 8);
          u.fillStyle(col, 1).fillTriangle(cx - 4, cy + 3.5, cx + 4, cy + 3.5, cx, cy - 5.5);
        }
      if (!spent) this.bar(g, x, y - h - 8, TILE * 0.7, 4, tr.hp / tr.maxHp, 0xc4cee8);
    }
    if (spent) {
      g.fillStyle(0xff5d5d, 1).fillCircle(x + h * 0.7, y - h * 0.7, 8);
      g.lineStyle(2.5, 0xffffff).lineBetween(x + h * 0.7, y - h * 0.7 - 4.5, x + h * 0.7, y - h * 0.7 + 1.5);
      g.fillStyle(0xffffff).fillCircle(x + h * 0.7, y - h * 0.7 + 4, 1.4);
    }
  }

  private bar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, frac: number, color: number) {
    h *= this.unitScale;
    g.fillStyle(INK).fillRoundedRect(x - w / 2 - 2, y - 2, w + 4, h + 4, (h + 4) / 2);
    const fw = Math.max(0, Math.min(1, frac)) * w;
    if (fw > 1) g.fillStyle(color).fillRoundedRect(x - w / 2, y, Math.max(h, fw), h, h / 2);
  }

  update(time: number, deltaMs: number) {
    const g = this.ui;
    const f = this.fxg;
    if (!this.buffer.length || !g || !f) return;
    // On affiche le jeu avec un léger retard (1,5 intervalle entre deux états), en interpolant entre les deux
    // états qui encadrent ce moment. Si un état arrive en retard, le mouvement ralentit au lieu de sauter.
    const now = performance.now();
    const renderAt = now - this.gap * 1.5;
    const buf = this.buffer;
    let i = buf.length - 1;
    while (i > 0 && buf[i].at > renderAt) i--;
    const A = buf[i];
    const B = buf[Math.min(i + 1, buf.length - 1)];
    for (const entry of buf) {
      if (entry.played || entry.at > B.at) continue;
      entry.played = true;
      // Après une longue absence (onglet en arrière-plan), on ne rejoue pas les vieux effets.
      if (renderAt - entry.at < 600) this.playEvents(entry.state, entry.events);
    }
    if (i > 0) buf.splice(0, i);
    const s = B.state;
    this.prev = A === B ? null : A.state;
    const a = A === B ? 1 : Math.min(1, Math.max(0, (renderAt - A.at) / (B.at - A.at)));
    const dt = deltaMs / 1000;
    if (this.effects) {
      this.effects.wordScale = Math.min(3, (19 * DPR) / (22 * this.zoom));
      this.effects.worldW = this.worldW;
    }
    this.effects?.update(dt);
    this.watchFps(dt, deltaMs);
    this.updateAmbience(performance.now() / 1000, dt);
    if (this.lastBaseHp >= 0 && B.state.baseHp < this.lastBaseHp && this.map) {
      // La base encaisse : tremblement, étincelles rouges et perte affichée.
      this.effects?.shake(0.01, 300);
      this.effects?.impact(px(this.map.base.x), px(this.map.base.y), 0xff5d5d, 3);
      this.effects?.number(px(this.map.base.x), px(this.map.base.y) - TILE * 0.6, `-${this.lastBaseHp - B.state.baseHp}`, '#ff6b6b', true);
    }
    this.lastBaseHp = B.state.baseHp;
    const t = time / 1000;
    g.clear();
    this.under?.clear();
    this.mid?.clear();
    this.shadows?.clear();
    f.clear();
    this.drawDome(s, t);
    // Le panneau s'ouvre ou se ferme : la marge de décalage suit en douceur, et ramène la carte à sa place à la fermeture.
    // Temps réel : le recadrage dure autant sur un téléphone lent que sur un rapide.
    const camDt = Math.min(0.2, (performance.now() - this.lastCam) / 1000);
    this.lastCam = performance.now();
    const cv = this.cover, cn = this.coverNow;
    if (Math.abs(cv.l - cn.l) + Math.abs(cv.t - cn.t) + Math.abs(cv.r - cn.r) + Math.abs(cv.b - cn.b) > 0.5) {
      const q = Math.min(1, camDt * 14);
      this.coverNow = { l: cn.l + (cv.l - cn.l) * q, t: cn.t + (cv.t - cn.t) * q, r: cn.r + (cv.r - cn.r) * q, b: cn.b + (cv.b - cn.b) * q };
      this.applyCamera();
    }
    if (this.punch > 0) {
      this.punch = this.punch < 0.002 ? 0 : this.punch * Math.exp(-camDt * 3.2);
      this.applyCamera();
    }
    if (this.camTarget) {
      this.cx += (this.camTarget.x - this.cx) * Math.min(1, camDt * 11);
      this.cy += (this.camTarget.y - this.cy) * Math.min(1, camDt * 11);
      if (Math.hypot(this.camTarget.x - this.cx, this.camTarget.y - this.cy) < 1 || performance.now() > this.camUntil) this.camTarget = null;
      this.applyCamera();
    } else if (this.follow && s.hero.respawnIn <= 0 && this.canPan() && performance.now() - this.lastDrag > 2500) {
      this.cx += (px(s.hero.x) - this.cx) * 0.08;
      this.cy += (px(s.hero.y) - this.cy) * 0.08;
      this.applyCamera();
    }
    const lerp = (from: number | undefined, to: number) => (from === undefined ? to : from + (to - from) * a);

    // Rien n'est encore construit : les emplacements respirent, pour montrer où poser la première tourelle.
    if (!this.demo && !s.stats.towersBuilt && s.wave <= 1 && s.phase !== 'over' && this.selectedSlot === null) {
      const k = (t * 0.7) % 1;
      for (const sl of this.map.slots) if (!s.towers.some((q) => q.slotId === sl.id)) g.lineStyle(3, 0xffffff, 0.75 * (1 - k)).strokeCircle(px(sl.x), px(sl.y), 18 + k * 15);
    }
    // ---- sélection
    if (this.selectedSlot !== null) {
      const sl = this.map.slots[this.selectedSlot];
      if (sl) {
        const r = 25 + Math.sin(t * 6) * 2;
        g.lineStyle(6, INK).strokeCircle(px(sl.x), px(sl.y), r);
        g.lineStyle(3, 0xffffff).strokeCircle(px(sl.x), px(sl.y), r);
        if (this.previewType) {
          const pst = TOWERS[this.previewType].base;
          const st = { ...pst, range: pst.range * (sl.high ? 1 + MAP_CONFIG.highGroundRangeBonus : 1) };
          if (st.range > 0) this.drawZone(g, px(sl.x), px(sl.y), st, bestFacing(this.map, pst, sl.x, sl.y, sl.high), 0xffffff);
          else if (st.auraRadius > 0) this.drawZone(g, px(sl.x), px(sl.y), { ...st, shape: 'circle', range: st.auraRadius }, 0, 0x7dffc0);
        }
      }
    }
    const sel = s.towers.find((q) => q.id === this.selectedTower);
    if (sel) {
      const st = effectiveTowerStats(sel, s.towers, this.map, s.modules);
      for (const { other } of synergyLinks(sel, s.towers)) {
        const k = (t * 0.8) % 1;
        g.lineStyle(3, 0x65ffdc, 0.85).lineBetween(px(other.x), px(other.y), px(sel.x), px(sel.y));
        g.fillStyle(0xffffff).fillCircle(px(other.x + k * (sel.x - other.x)), px(other.y + k * (sel.y - other.y)), 4);
      }
      if (st.range > 0) this.drawZone(g, px(sel.x), px(sel.y), st, sel.facing, 0xffffff);
      // Relais : zone d'effet de l'aura, et les tours qu'elle touche.
      const aura = baseTowerStats(sel).auraRadius;
      if (aura > 0) {
        g.fillStyle(0x7dffc0, 0.12).fillCircle(px(sel.x), px(sel.y), aura * TILE);
        g.lineStyle(3, 0x7dffc0, 0.9).strokeCircle(px(sel.x), px(sel.y), aura * TILE);
        for (const o of s.towers) {
          if (o.id !== sel.id && Math.hypot(o.x - sel.x, o.y - sel.y) <= aura) g.lineStyle(3, 0x7dffc0, 0.9).strokeCircle(px(o.x), px(o.y), TILE * 0.6);
        }
      }
    }

    // ---- tourelles
    const seenTowers = new Set<number>();
    for (const tw of s.towers) {
      seenTowers.add(tw.id);
      let view = this.towers.get(tw.id);
      if (!view) {
        const headless = HEADLESS_TOWERS.has(tw.type);
        const lv = 1 + tw.path.length;
        const base = this.sprite(headless ? tierKey(tw.type, lv) : `${tw.type}_base`, tw.x, tw.y, 1);
        const head = headless ? null : this.add.image(0, 0, tierKey(`${tw.type}_head`, lv)).setOrigin(0.5, 0.5);
        view = { base, head, angle: 0, aim: 0, kick: 0, second: null, aim2: 0, angle2: 0 };
        this.towers.set(tw.id, view);
      }
      // L'image change à chaque niveau d'amélioration (canons supplémentaires, blindage, dorures…).
      const level = 1 + tw.path.length;
      const key = tierKey(HEADLESS_TOWERS.has(tw.type) ? tw.type : `${tw.type}_head`, level);
      if (view.head ? view.head.texture.key !== key : view.base.texture.key !== key) {
        if (view.head) view.head.setTexture(key);
        else view.base.setTexture(key);
        if (level === ULTIMATE.level + 1) {
          // Évolution finale : on la voit de partout.
          const c = SHOT_COLOR[tw.type];
          for (const [r, life] of [[1.2, 0.4], [2.2, 0.6], [3.4, 0.9]]) this.fx.push({ kind: 'ring', x1: tw.x, y1: tw.y, x2: 0, y2: 0, r, color: r > 2 ? c : 0xffffff, life, max: life });
          this.fx.push({ kind: 'burst', x1: tw.x, y1: tw.y, x2: 0, y2: 0, r: 2.6, color: 0xffd84a, life: 0.7, max: 0.7, seed: tw.id % 7 });
          this.effects?.evolve(px(tw.x), px(tw.y), c);
          this.effects?.number(px(tw.x), px(tw.y) - TILE * 0.9, 'Évolution finale', '#ffd84a', true);
          this.effects?.shake(0.006, 320);
          this.punch = Math.max(this.punch, 0.08);
          if (!this.demo) buzz('evolve');
        } else this.effects?.sparkle(px(tw.x), px(tw.y), 0xffd84a, 14);
      }
      const x = px(tw.x);
      const y = px(tw.y);
      const tier = (1 + 0.06 * tw.path.length) * (1 + (this.unitScale - 1) * 0.5);
      const dead = tw.hp <= 0;
      const alpha = tw.disabledFor > 0 ? 0.55 : 1;
      const pulse = HEADLESS_TOWERS.has(tw.type) && !dead ? 1 + Math.sin(t * (tw.type === 'foudre' ? 7 : 3) + tw.id) * (tw.type === 'foudre' ? 0.04 : 0.03) : 1;
      view.base.setPosition(x, y).setDisplaySize(1.02 * TILE * tier * pulse, 1.02 * TILE * tier * pulse).setAlpha(alpha).setDepth(110);
      if (dead) view.base.setTint(0x66667a);
      else view.base.clearTint();
      if (view.head) {
        // La tête pivote vers la dernière cible, avec un petit recul à chaque tir.
        view.angle = Phaser.Math.Angle.RotateTo(view.angle, view.aim, dt * 14);
        view.kick = Math.max(0, view.kick - dt * 7);
        const back = view.kick ** 2 * (tw.type === 'baliste' ? 12 : tw.type === 'laser' ? 2 : 8);
        if (view.kick > 0) g.fillStyle(TOWER_COLOR[tw.type], view.kick * 0.36).fillCircle(x, y - 6, TILE * 0.39);
        view.head
          .setPosition(x - Math.cos(view.angle) * back, y - TILE * HEAD_LIFT * tier - Math.sin(view.angle) * back)
          .setDisplaySize(1.12 * TILE * tier, 1.12 * TILE * tier)
          .setRotation(view.angle)
          .setAlpha(alpha)
          .setDepth(130);
        if (dead) view.head.setTint(0x66667a);
        else view.head.clearTint();
      }
      if (tw.second) {
        // Tour fusionnée : la seconde arme, plus petite, vise de son côté sur sa propre plateforme.
        const k2 = tierKey(HEADLESS_TOWERS.has(tw.second.type) ? tw.second.type : `${tw.second.type}_head`, 1 + tw.second.path.length);
        view.second ??= this.add.image(0, 0, k2).setOrigin(0.5, 0.5);
        const [sx, sy] = [x + TILE * 0.3 * tier, y - TILE * 0.3 * tier];
        const c2 = dead ? 0x66667a : SHOT_COLOR[tw.second.type];
        this.mid!.fillStyle(INK, 0.95).fillCircle(sx, sy, TILE * 0.31).fillStyle(c2, 0.55).fillCircle(sx, sy, TILE * 0.26).lineStyle(2.5, 0xffd84a).strokeCircle(sx, sy, TILE * 0.29);
        view.angle2 = Phaser.Math.Angle.RotateTo(view.angle2, view.aim2, dt * 14);
        view.second.setPosition(sx, sy).setDisplaySize(0.68 * TILE, 0.68 * TILE).setRotation(HEADLESS_TOWERS.has(tw.second.type) ? 0 : view.angle2).setAlpha(alpha).setDepth(132);
        if (dead) view.second.setTint(0x66667a);
        else view.second.clearTint();
        // Double anneau doré : une fusion se repère au premier coup d'œil.
        const spin = t * 0.9;
        for (let i = 0; i < 2; i++) g.lineStyle(3, i ? c2 : 0xffd84a, dead ? 0.3 : 0.95).beginPath().arc(x, y, TILE * 0.72, spin + i * Math.PI, spin + i * Math.PI + 2.5).strokePath();
      } else if (view.second) {
        view.second.destroy();
        view.second = null;
      }
      if (tw.path.length >= ULTIMATE.level && !dead) {
        // Orbes de l'évolution finale ; elles se rapprochent et brillent quand l'attaque ultime est prête.
        const ready = Math.min(1, (tw.ult ?? 0) / ULTIMATE.every);
        const c = SHOT_COLOR[tw.type];
        for (let i = 0; i < 3; i++) {
          const a = t * (1.2 + ready * 2) + (i * Math.PI * 2) / 3;
          const [ox, oy] = [x + Math.cos(a) * TILE * 0.8, y + Math.sin(a) * TILE * 0.8];
          g.fillStyle(c, 0.3 + ready * 0.3).fillCircle(ox, oy, 5 + ready * 3).fillStyle(0xffffff, 0.6 + ready * 0.4).fillCircle(ox, oy, 2 + ready * 1.2);
        }
      }
      this.drawTowerSocle(tw, x, y, t, dead);
      if (tw.overchargeFor > 0) g.lineStyle(4, 0xfff36b, 0.6 + Math.sin(t * 16) * 0.4).strokeCircle(x, y, TILE * 0.62);
      if (tw.aiPriority !== 'normal') {
        g.fillStyle(INK).fillCircle(x + TILE * 0.42, y - TILE * 0.42, 7.5);
        g.fillStyle(tw.aiPriority === 'high' ? 0xffd84a : 0xff5d5d).fillCircle(x + TILE * 0.42, y - TILE * 0.42, 5.5);
      }
      if (tw.id === this.selectedTower) {
        g.lineStyle(6, INK).strokeCircle(x, y, 27);
        g.lineStyle(3, 0xffffff).strokeCircle(x, y, 27);
      }
      // Barre de vie, affichée seulement si utile. Sa largeur diminue avec l'usure définitive.
      const max = towerMaxHp(tw);
      const top = y - TILE * 0.68 * tier;
      if (tw.hp < max - 0.5 || tw.maxHpFactor < 1) {
        const frac = tw.hp / max;
        this.bar(g, x, top, TILE * 0.86 * tw.maxHpFactor, 6, frac, frac > 0.5 ? 0x5fe07a : frac > 0.25 ? 0xffc93c : 0xff5d5d);
      }
      const ammoMax = baseTowerStats(tw).ammo;
      if (ammoMax > 0) this.bar(g, x, top - 9, TILE * 0.6, 4, tw.ammo / ammoMax, tw.ammo === 0 ? 0xff5d5d : 0xfff36b);
      if (dead) {
        g.fillStyle(INK).fillCircle(x, y, 11);
        g.fillStyle(0xff5d5d).fillCircle(x, y, 9);
        g.fillStyle(0xffffff).fillRoundedRect(x - 1.8, y - 6, 3.6, 7, 1.5).fillCircle(x, y + 4.5, 1.9);
      }
    }
    if (this.carry) this.drawCarry(g, s, t);
    else this.fuseLabel?.setVisible(false);
    for (const [id, view] of this.towers) {
      if (seenTowers.has(id)) continue;
      view.base.destroy();
      view.head?.destroy();
      view.second?.destroy();
      this.towers.delete(id);
    }

    // ---- pièges (sous les ennemis)
    for (const tr of s.traps ?? []) this.drawTrap(tr, t);
    if (this.cell) {
      const c = this.cell;
      g.lineStyle(6, INK, 0.8).strokeRoundedRect(px(c.x) - TILE / 2, px(c.y) - TILE / 2, TILE, TILE, 8);
      g.lineStyle(3, 0xffffff, 0.95).strokeRoundedRect(px(c.x) - TILE / 2, px(c.y) - TILE / 2, TILE, TILE, 8);
    }

    // ---- ennemis
    const prevEnemies = new Map(this.prev?.enemies.map((e) => [e.id, e]));
    const seenEnemies = new Set<number>();
    this.spreadCrowd(s.enemies, dt);
    // Mêlée : on garde l'essentiel (qui est qui, qui est dangereux) et on tait le détail (petites barres, petits chiffres, auras).
    const melee = s.enemies.length > 14;
    for (const e of s.enemies) {
      seenEnemies.add(e.id);
      const p = prevEnemies.get(e.id);
      const axisX = px(lerp(p?.x, e.x));
      const axisY = px(lerp(p?.y, e.y));
      const edef = ENEMIES[e.type];
      const size = edef.size * TILE * (edef.size > 1.2 ? 1 + (this.unitScale - 1) * 0.4 : this.unitScale) * (e.leader ? LEADER.size : 1);
      let img = this.enemies.get(e.id);
      if (!img) {
        img = this.add.image(axisX, axisY, e.type, 0).setOrigin(0.5, 0.5);
        if (p) img.setRotation(Math.atan2(e.y - p.y, e.x - p.x));
        this.enemies.set(e.id, img);
      }
      // Vue de dessus : l'ennemi pivote vers sa direction, avec une légère ondulation de marche.
      const boss = !!ENEMIES[e.type].boss;
      const wob = Math.sin(t * (5 + ENEMIES[e.type].speed * 4) + e.id);
      // Cap suivi en douceur, puis dandinement de marche (les volants et les fusées ne se dandinent pas).
      let heading = this.enemyHeading.get(e.id) ?? img.rotation;
      if (p && Math.hypot(e.x - p.x, e.y - p.y) > 0.001) heading = Phaser.Math.Angle.RotateTo(heading, Math.atan2(e.y - p.y, e.x - p.x), dt * 9);
      this.enemyHeading.set(e.id, heading);
      const off = this.crowd.get(e.id)!;
      const x = axisX + off.x * TILE;
      const y = axisY + off.y * TILE;
      const hover = HOVERS.has(e.type);
      const walker = !hover;
      const halted = !p || Math.hypot(e.x - p.x, e.y - p.y) < 0.001;
      img.setRotation(heading + (walker && !halted ? wob * (boss ? 0.02 : 0.045) : 0));
      // Animation : les pattes et les chenilles suivent la distance parcourue, les ailes et moteurs suivent le temps.
      const gait = GAIT[e.type]!;
      const speed = p && B.at > A.at ? Math.hypot(e.x - p.x, e.y - p.y) / ((B.at - A.at) / 1000) : 0;
      const cycle = (this.enemyCycle.get(e.id) ?? (e.id * 0.37) % 1) + dt * gait.rate * (gait.by === 'step' ? Math.min(speed, 6) : 1);
      this.enemyCycle.set(e.id, cycle);
      img.setFrame(Math.floor(cycle * FRAMES) % FRAMES);
      // Aura : rouge pulsée pour les boss ; halo d'élite dont l'intensité suit la menace.
      const under = this.under!;
      if ((e.lockedUntil ?? 0) > s.time) g.lineStyle(3, 0x7cfbff).strokeCircle(x, y, size * 0.56);
      if ((e.markedUntil ?? 0) > s.time && !melee) g.lineStyle(2, 0xff7878, 0.8).strokeCircle(x, y, size * 0.5);
      // Ombre au sol, toujours du même côté : décalée et plus petite quand l'unité vole.
      const high = edef.flies ? size * 0.62 + Math.sin(t * 3 + e.id) * 2.5 : hover ? size * 0.2 : 0;
      const sw = size * (edef.flies ? 0.62 : hover ? 0.72 : 0.8);
      (edef.flies ? this.shadows! : under)
        .fillStyle(0x05070f, 0.16).fillEllipse(x + 3 + high * 0.55, y + 5 + high, sw * 1.18, sw * 1.05)
        .fillStyle(0x05070f, 0.24).fillEllipse(x + 3 + high * 0.55, y + 5 + high, sw * 0.9, sw * 0.8);
      // Halo clair sous chaque unité : la silhouette se détache de la route, même dans un paquet.
      if (!edef.flies && !boss) under.fillStyle(0xdfe9ff, 0.2).fillCircle(x, y, size * 0.47);
      if (boss) under.fillStyle(0xff3b3b, 0.16 + 0.08 * Math.sin(t * 4)).fillCircle(x, y, size * 0.75);
      else if ((s.threat ?? 1) >= 1.3) under.fillStyle(0xff4d6d, Math.min(0.22, ((s.threat ?? 1) - 1.2) * 0.25)).fillCircle(x, y, size * 0.55);
      // Effets d'état : givre sur les ralentis, braises sur les brûlés.
      if (this.effects && Math.random() < dt * 3) {
        if (e.slowFor > 0) this.effects.frost(x, y);
        else if (e.dotFor > 0) this.effects.impact(x, y, 0xff8a3d, 0.4);
      }
      if (boss && !this.spawnedAt.has(e.id)) {
        this.effects?.shake(0.007, 320);
        this.effects?.explosion(x, y, size, 0xff4167);
      }
      // Apparition : l'ennemi « pousse » en un quart de seconde.
      if (!this.spawnedAt.has(e.id)) this.spawnedAt.set(e.id, t);
      const grow = Math.min(1, (t - this.spawnedAt.get(e.id)!) / 0.25);
      const pop = grow < 1 ? 0.4 + 0.6 * Phaser.Math.Easing.Back.Out(grow) : 1;
      // Touché : flash blanc bref et petit écrasement, puis chiffre des dégâts (regroupés pour rester lisibles).
      let hpTrack = this.enemyHp.get(e.id);
      if (!hpTrack) this.enemyHp.set(e.id, (hpTrack = { hp: e.hp + e.shield, flash: 0, acc: 0, accAt: t }));
      const total = e.hp + e.shield;
      if (total < hpTrack.hp - 0.01) {
        const hit = hpTrack.hp - total;
        hpTrack.acc += hit;
        // Les petits dégâts continus (brûlure, pieux) ne font pas clignoter : seul un vrai coup flashe.
        // Au plus un flash tous les quarts de seconde : sous un tir continu, l'ennemi garde ses couleurs.
        if (hit >= Math.max(5, e.maxHp * 0.04) && hpTrack.flash < -0.2) hpTrack.flash = 0.07;
      }
      hpTrack.hp = total;
      if (hpTrack.acc > 0 && t - hpTrack.accAt > 0.45) {
        if (hpTrack.acc >= Math.max(12, e.maxHp * (melee && !boss && !e.leader ? 0.6 : 0.12))) this.effects?.number(x, y - size * 0.5, String(Math.round(hpTrack.acc)), boss ? '#ffd84a' : '#ffffff', hpTrack.acc >= 100);
        hpTrack.acc = 0;
        hpTrack.accAt = t;
      }
      hpTrack.flash -= dt;
      const squash = hpTrack.flash > 0 ? 0.88 : 1;
      img.setPosition(x, y).setDisplaySize(size * pop * (1 + wob * 0.03) * (2 - squash), size * pop * (1 - wob * 0.04) * squash).setDepth((edef.flies ? 145 : 140) + (e.id === s.markedEnemy ? 2 : e.leader ? 1.5 : boss ? 0 : 1.2 - edef.size * 0.6));
      if (hpTrack.flash > 0) img.setTintFill(0xffffff);
      else if (e.slowFor > 0) img.setTint(0x9fdcff);
      else img.clearTint();
      if (edef.heals && !melee) this.under!.fillStyle(0x7dffc0, 0.05).fillCircle(x, y, edef.heals.radius * TILE).lineStyle(1.5, 0x7dffc0, 0.18).strokeCircle(x, y, edef.heals.radius * TILE);
      if (e.shield > 0) {
        g.fillStyle(0x8be6ff, 0.12).fillCircle(x, y, size * 0.56);
        g.lineStyle(2, 0xd8f6ff, 0.8).strokeCircle(x, y, size * 0.6);
      }
      if (e.leader) {
        // Meneur : zone d'influence dorée au sol et chevron de commandement au-dessus de lui.
        under.fillStyle(0xffd84a, 0.07).fillCircle(x, y, LEADER.radius * TILE);
        under.lineStyle(2, 0xffd84a, 0.4).strokeCircle(x, y, LEADER.radius * TILE * (0.96 + 0.04 * Math.sin(t * 5)));
        const cy = y - size * 0.66 - 4 * this.unitScale - Math.abs(Math.sin(t * 4)) * 3;
        const w = 8 * this.unitScale;
        for (const [o, col] of [[2.5, INK], [0, 0xffd84a]] as const)
          for (const dy of [0, -w * 0.75]) g.fillStyle(col, 1).fillTriangle(x - w - o, cy + dy - o, x + w + o, cy + dy - o, x, cy + dy + w * 0.7 + o);
      }
      if (e.id === s.markedEnemy) {
        // Cible prioritaire : viseur qui se resserre et tourne lentement.
        const R = size * 0.62 + 5 + Math.sin(t * 6) * 2;
        for (const [w, col] of [[6, INK], [3, 0xffd84a]] as const)
          for (let k = 0; k < 4; k++) {
            const a0 = t * 1.2 + (k * Math.PI) / 2;
            g.lineStyle(w, col, 1).beginPath().arc(x, y, R, a0, a0 + 0.95).strokePath();
          }
      }
      if (e.dotFor > 0) {
        const fy = y - size * 0.62 - Math.sin(t * 12 + e.id) * 2;
        g.fillStyle(0xff7a1a).fillTriangle(x - 5, fy + 5, x + 5, fy + 5, x, fy - 8);
        g.fillStyle(0xffe066).fillTriangle(x - 2.5, fy + 5, x + 2.5, fy + 5, x, fy - 2);
      }
      if (boss) this.bar(g, x, y - size * 0.66, TILE * 1.6, 8, e.hp / e.maxHp, 0xff5d5d);
      else if (e.hp < e.maxHp && (!melee || e.leader || e.id === s.markedEnemy || edef.size > 1)) this.bar(g, x, y - size * 0.66, TILE * 0.6, 5, e.hp / e.maxHp, 0xff5d5d);
    }
    for (const [id, img] of this.enemies) {
      if (seenEnemies.has(id)) continue;
      img.destroy();
      this.enemies.delete(id);
      this.enemyHp.delete(id);
      this.spawnedAt.delete(id);
      this.enemyHeading.delete(id);
      this.enemyCycle.delete(id);
      this.crowd.delete(id);
    }

    // ---- ressources au sol
    const seenPickups = new Set<number>();
    for (const p of s.pickups) {
      seenPickups.add(p.id);
      let img = this.pickups.get(p.id);
      if (!img) {
        img = this.add.image(px(p.x), px(p.y), 'bolt').setOrigin(0.5, 0.5);
        this.pickups.set(p.id, img);
      }
      const size = TILE * (0.36 + Math.min(0.2, p.value / 120)) * this.unitScale;
      const beat = 1 + Math.sin(t * 6 + p.id) * 0.12;
      img.setPosition(px(p.x), px(p.y)).setDisplaySize(size * 1.5 * beat, size * 1.5 * beat).setRotation(t * 1.5 + p.id).setDepth(120);
      img.setAlpha(p.ttl < 3 ? 0.4 + Math.abs(Math.sin(t * 10)) * 0.6 : 1);
    }
    for (const [id, img] of this.pickups) {
      if (seenPickups.has(id)) continue;
      img.destroy();
      this.pickups.delete(id);
    }
    this.depositViews.forEach((img, i) => (s.deposits[i] <= 0 ? img.setTint(0x777788).setAlpha(0.6) : img.clearTint().setAlpha(1)));
    this.digViews.forEach((img, i) => (s.prospects[i] > s.wave ? img.setTint(0x777788).setAlpha(0.6) : img.clearTint().setAlpha(1)));

    // ---- héros
    const h = s.hero;
    if (!this.hero) this.hero = this.add.image(0, 0, 'hero', 0).setOrigin(0.5, 0.5);
    this.hero.setVisible(h.respawnIn <= 0);
    const nUp = h.upgrades?.length ?? 0;
    const heroKey = tierKey('hero', nUp >= 3 ? 3 : nUp >= 1 ? 2 : 1);
    if (this.hero.texture.key !== heroKey) this.hero.setTexture(heroKey, 0);
    if (h.respawnIn <= 0) {
      const ph = this.prev && this.prev.hero.respawnIn <= 0 ? this.prev.hero : undefined;
      const x = px(lerp(ph?.x, h.x));
      const y = px(lerp(ph?.y, h.y));
      const moving = !!ph && Math.hypot(h.x - ph.x, h.y - ph.y) > 0.01;
      const working = h.progress > 0 && !moving && h.task.kind !== 'idle';
      if (moving && ph) this.heroFacing = Phaser.Math.Angle.RotateTo(this.heroFacing, Math.atan2(h.y - ph.y, h.x - ph.x), dt * 12);
      this.dustClock -= dt;
      if (moving && this.dustClock <= 0) {
        this.dustClock = 0.12;
        this.effects?.step(x - Math.cos(this.heroFacing) * TILE * 0.3, y - Math.sin(this.heroFacing) * TILE * 0.3);
      }
      const size = TILE * 1.05 * this.unitScale;
      if (moving) this.heroCycle += dt * 5;
      this.hero.setFrame(Math.floor(this.heroCycle * FRAMES) % FRAMES);
      this.under!.fillStyle(0x05070f, 0.16).fillEllipse(x + 3, y + 5, size * 0.95, size * 0.86).fillStyle(0x05070f, 0.24).fillEllipse(x + 3, y + 5, size * 0.74, size * 0.66);
      if (s.skills.drone > SKILLS.drone.cooldown - SKILLS.drone.duration) {
        const dx = x + Math.cos(t * 3) * TILE * 0.78, dy = y + Math.sin(t * 3) * TILE * 0.78;
        const target = s.towers.find(tower => tower.id === s.droneTarget);
        g.lineStyle(1.5, 0x5fffc9, 0.5).strokeCircle(x, y, TILE * SKILLS.drone.radius);
        if (target) g.lineStyle(3, 0x5fffc9, 0.85).lineBetween(dx, dy, px(target.x), px(target.y));
        g.fillStyle(INK).fillCircle(dx, dy, 10).lineStyle(2, 0x63ffe6).strokeCircle(dx, dy, 9);
        g.lineStyle(3, 0x63ffe6).lineBetween(dx - 5, dy, dx + 5, dy).lineBetween(dx, dy - 5, dx, dy + 5);
      }
      if (moving && s.skills.dash > SKILLS.dash.cooldown - SKILLS.dash.duration) {
        for (const k of [-1, 1]) {
          const dx = x - k * 10 * Math.sin(this.heroFacing), dy = y + k * 10 * Math.cos(this.heroFacing);
          g.lineStyle(3, 0xffda68, 0.85).lineBetween(dx, dy, dx - 46 * Math.cos(this.heroFacing), dy - 46 * Math.sin(this.heroFacing));
        }
      }
      // Halo au sol : bleu quand l'IA pilote, vert quand c'est un joueur.
      g.lineStyle(3, s.heroController === 'ai' ? 0x5ad7ff : 0x5fe07a, 0.55 + Math.sin(t * 4) * 0.25).strokeCircle(x, y, size * 0.6);
      this.hero
        .setPosition(x, y)
        .setDisplaySize(size, size)
        .setRotation(this.heroFacing + (working ? Math.sin(t * 20) * 0.18 : 0))
        .setDepth(150);
      const stats = heroStats(h.upgrades, h.perks);
      this.bar(g, x, y - size * 0.74, TILE * 0.8, 6, h.hp / stats.maxHp, 0x5fe07a);
      if (h.carry > 0) this.bar(g, x, y - size * 0.74 + 9, TILE * 0.8, 4, h.carry / stats.carryCap, 0xffd84a);
      if (working) {
        const end = -Math.PI / 2 + Math.PI * 2 * Math.min(1, h.progress);
        g.lineStyle(8, INK).beginPath().arc(x, y, TILE * 0.72, -Math.PI / 2, end).strokePath();
        g.lineStyle(4, 0xfff36b).beginPath().arc(x, y, TILE * 0.72, -Math.PI / 2, end).strokePath();
      }
      if (h.task.kind === 'move') {
        const r = 7 + Math.sin(t * 8) * 2;
        g.lineStyle(6, INK, 0.8).strokeCircle(px(h.task.x), px(h.task.y), r);
        g.lineStyle(3, 0xffffff).strokeCircle(px(h.task.x), px(h.task.y), r);
      }
    }

    if (this.armed) {
      const p = this.input.activePointer;
      g.fillStyle(0xfff36b, 0.18).fillCircle(p.worldX, p.worldY, ABILITIES[this.armed].radius * TILE);
      g.lineStyle(3, 0xfff36b, 0.95).strokeCircle(p.worldX, p.worldY, ABILITIES[this.armed].radius * TILE);
    }

    // ---- effets
    const next: Fx[] = [];
    for (const e of this.fx) {
      e.life -= dt;
      const k = 1 - Math.max(0, e.life) / e.max; // 0 -> 1
      if (e.kind === 'beam') {
        const fade = 1 - k;
        const w = e.r * TILE * (1.2 - k * 0.6);
        const [ax, ay, bx, by] = [px(e.x1), px(e.y1), px(e.x2), px(e.y2)];
        f.lineStyle(w * 1.7, e.color, 0.2 * fade).lineBetween(ax, ay, bx, by);
        f.lineStyle(w, e.color, 0.65 * fade).lineBetween(ax, ay, bx, by);
        f.lineStyle(w * 0.35, 0xffffff, fade).lineBetween(ax, ay, bx, by);
      } else if (e.kind === 'shot' && (e.tower === 'foudre' || e.tower === 'laser')) {
        const fade = 1 - k * 0.7;
        if (e.tower === 'laser') {
          // Rayon : un trait net de la tourelle à la cible, avec un point chaud à l'impact.
          const ax = px(e.x1), ay = px(e.y1), bx = px(e.x2), by = px(e.y2);
          f.lineStyle(9, e.color, 0.2 * fade).lineBetween(ax, ay, bx, by);
          f.lineStyle(4, e.color, 0.9 * fade).lineBetween(ax, ay, bx, by);
          f.lineStyle(1.5, 0xffffff, fade).lineBetween(ax, ay, bx, by);
          f.fillStyle(e.color, 0.35 * fade).fillCircle(bx, by, 8).fillStyle(0xffffff, fade).fillCircle(bx, by, 3);
        } else {
          // Foudre : zigzag de la tour vers la cible puis de rebond en rebond ; il scintille un peu à chaque image.
          const chain = [e.x1, e.y1, e.x2, e.y2, ...(e.pts ?? [])];
          const zig = new Rng(((e.seed ?? 1) + Math.floor(e.life * 40)) | 0);
          const path: number[][] = [[px(chain[0]), px(chain[1])]];
          for (let i = 2; i < chain.length; i += 2) {
            const ax = path[path.length - 1][0], ay = path[path.length - 1][1];
            const bx = px(chain[i]), by = px(chain[i + 1]);
            const len = Math.hypot(bx - ax, by - ay) || 1;
            const nx = -(by - ay) / len, ny = (bx - ax) / len;
            const n = Math.max(2, Math.round(len / 18));
            for (let j = 1; j < n; j++) {
              const off = zig.int(-7, 7);
              path.push([ax + ((bx - ax) * j) / n + nx * off, ay + ((by - ay) * j) / n + ny * off]);
            }
            path.push([bx, by]);
          }
          for (const [w, c] of [[8, INK], [4.5, e.color], [1.8, 0xffffff]] as [number, number][]) {
            f.lineStyle(w, c, fade);
            f.beginPath().moveTo(path[0][0], path[0][1]);
            for (const p of path.slice(1)) f.lineTo(p[0], p[1]);
            f.strokePath();
          }
        }
        if (e.life <= 0) {
          next.push({ kind: 'burst', x1: e.x2, y1: e.y2, x2: 0, y2: 0, r: 0.35, color: e.color, life: 0.22, max: 0.22, seed: 1 });
          for (let i = 0; e.pts && i < e.pts.length; i += 2) next.push({ kind: 'burst', x1: e.pts[i], y1: e.pts[i + 1], x2: 0, y2: 0, r: 0.28, color: e.color, life: 0.2, max: 0.2, seed: i });
          if (e.splash) next.push({ kind: 'ring', x1: e.x2, y1: e.y2, x2: 0, y2: 0, r: e.splash, color: e.color, life: 0.3, max: 0.3 });
        }
      } else if (e.kind === 'shot' && e.tower === 'baliste') {
        // Canon à rails : un trait instantané sur toute la portée, qui transperce tout et s'estompe.
        const fade = 1 - k;
        const x1 = px(e.x1), y1 = px(e.y1), x2 = px(e.x2), y2 = px(e.y2);
        f.lineStyle(14 * fade + 4, e.color, 0.25 * fade).lineBetween(x1, y1, x2, y2);
        f.lineStyle(7, INK, 0.8 * fade).lineBetween(x1, y1, x2, y2);
        f.lineStyle(4.5, e.color, fade).lineBetween(x1, y1, x2, y2);
        f.lineStyle(1.8, 0xffffff, fade).lineBetween(x1, y1, x2, y2);
      } else if (e.kind === 'shot') {
        const x = px(e.x1 + (e.x2 - e.x1) * k);
        const y = px(e.y1 + (e.y2 - e.y1) * k);
        const ang = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
        // Traits d'énergie : long pour le canon électromagnétique, court pour le plasma, bille pour le cryo.
        const len = e.tower === 'baliste' ? 26 : e.tower === 'canon' ? 12 : 0;
        if (len) {
          f.lineStyle(9, INK).lineBetween(x - Math.cos(ang) * len, y - Math.sin(ang) * len, x, y);
          f.lineStyle(5, e.color).lineBetween(x - Math.cos(ang) * len, y - Math.sin(ang) * len, x, y);
          f.lineStyle(2, 0xffffff).lineBetween(x - Math.cos(ang) * len * 0.6, y - Math.sin(ang) * len * 0.6, x, y);
        } else {
          f.fillStyle(INK).fillCircle(x, y, 7);
          f.fillStyle(e.color).fillCircle(x, y, 5);
          f.fillStyle(0xffffff).fillCircle(x - 1.5, y - 1.5, 1.8);
        }
        if (e.life <= 0) {
          // Impact : éclat, plus une onde si le tir fait des dégâts de zone.
          next.push({ kind: 'burst', x1: e.x2, y1: e.y2, x2: 0, y2: 0, r: 0.35, color: e.color, life: 0.22, max: 0.22, seed: 1 });
          if (e.splash) next.push({ kind: 'ring', x1: e.x2, y1: e.y2, x2: 0, y2: 0, r: e.splash, color: e.color, life: 0.3, max: 0.3 });
        }
      } else if (e.kind === 'ring') {
        const r = e.r * TILE * (0.5 + 0.5 * k);
        f.fillStyle(e.color, 0.3 * (1 - k)).fillCircle(px(e.x1), px(e.y1), r);
        f.lineStyle(4, e.color, 1 - k).strokeCircle(px(e.x1), px(e.y1), r);
      } else if (e.kind === 'burst') {
        const n = e.r > 1 ? 12 : 7;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + (e.seed ?? 0);
          const d = e.r * TILE * k;
          const r = (e.r > 1 ? 7 : 4.5) * (1 - k) + 1;
          f.fillStyle(INK, 1 - k).fillCircle(px(e.x1) + Math.cos(ang) * d, px(e.y1) + Math.sin(ang) * d, r + 1.5);
          f.fillStyle(i % 2 ? e.color : 0xffd84a, 1 - k).fillCircle(px(e.x1) + Math.cos(ang) * d, px(e.y1) + Math.sin(ang) * d, r);
        }
      } else {
        // Foudre : un éclair en zigzag qui tombe du ciel, puis un flash.
        const zig = new Rng((e.seed ?? 1) | 0);
        let x = px(e.x1);
        let y = px(e.y1);
        const pts: number[][] = [[x, y]];
        for (let i = 0; i < 6; i++) {
          x += zig.int(-18, 18);
          y -= 46;
          pts.push([x, y]);
        }
        for (const [w, c] of [[9, INK], [5, e.color]] as [number, number][]) {
          f.lineStyle(w, c, 1 - k);
          f.beginPath().moveTo(pts[0][0], pts[0][1]);
          for (const p of pts.slice(1)) f.lineTo(p[0], p[1]);
          f.strokePath();
        }
        f.fillStyle(0xffffff, 0.5 * (1 - k)).fillCircle(px(e.x1), px(e.y1), e.r * TILE);
        f.lineStyle(4, e.color, 1 - k).strokeCircle(px(e.x1), px(e.y1), e.r * TILE);
      }
      if (e.life > 0) next.push(e);
    }
    this.fx = next;
  }
}

export function createGame(parent: HTMLElement, map: GameMap) {
  const scene = new GameScene();
  scene.setMap(map);
  const rect = parent.getBoundingClientRect();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#163d33',
    // Le canvas est rendu à la densité de l'écran, puis ramené à sa taille d'affichage : image nette sur mobile.
    scale: { mode: Phaser.Scale.NONE, width: Math.max(1, rect.width) * DPR, height: Math.max(1, rect.height) * DPR, zoom: 1 / DPR, expandParent: false },
    scene,
    banner: false,
    // Le tactile est géré par nos propres gestes (setupGestures) ; Phaser garde la souris pour la molette.
    input: { activePointers: 1, touch: false },
    // Textures en puissances de deux + mipmaps : les illustrations restent lisses quand on dézoome.
    // `pixelArt: false` est indispensable : sans lui, Phaser active le mode pixel art dès que `zoom` ≠ 1,
    // donc sur tous les écrans haute densité (téléphones), et tout s'affiche en gros pixels.
    render: { pixelArt: false, antialias: true, antialiasGL: true, mipmapFilter: 'LINEAR_MIPMAP_LINEAR', roundPixels: false },
  });
  let cssW = Math.max(1, rect.width);
  let cssH = Math.max(1, rect.height);
  scene.setDensity = (d) => {
    DPR = d;
    game.scale.setZoom(1 / DPR);
    lastW = lastH = 0;
    resize(cssW, cssH);
  };
  /** À appeler quand la zone de jeu change de taille (en pixels CSS). */
  let lastW = 0;
  let lastH = 0;
  const resize = (width: number, height: number) => {
    cssW = width;
    cssH = height;
    // Tailles entières, et on ignore les variations infimes : redimensionner le canvas l'efface (flash).
    const w = Math.floor(width * DPR);
    const h = Math.floor(height * DPR);
    if (w <= 0 || h <= 0 || (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2)) return;
    lastW = w;
    lastH = h;
    game.scale.resize(w, h);
  };
  return { game, scene, resize };
}
