import type { AdaptId, Difficulty, EnemyTypeId } from '../config/enemies';
import type { AbilityId, RewardId, SkillId, ModuleId } from '../config/game';
import type { TowerTypeId } from '../config/towers';
import type { TrapTypeId } from '../config/traps';
import type { ContractId } from '../config/contracts';
import type { MissionId, Perks } from '../config/meta';

export type Role = 'strategist' | 'hero';
export type Phase = 'prep' | 'wave' | 'inter' | 'over';
export type Targeting = 'first' | 'strong' | 'weak' | 'fast';
export type AiPriority = 'high' | 'normal' | 'sacrifice';
export type Posture = 'prudente' | 'equilibree' | 'agressive';

export interface TowerState {
  id: number;
  type: TowerTypeId;
  slotId: number;
  x: number;
  y: number;
  hp: number;
  /** Usure : part des PV max encore disponible (1 = neuve). */
  maxHpFactor: number;
  /** Nœuds d'amélioration choisis, dans l'ordre. */
  path: string[];
  /** Niveau de l'amélioration de portée (0 à RANGE_UPGRADE.maxLevel). */
  rangeLvl: number;
  /** Orientation (0 à 7, par pas de 45°, 0 = vers la droite, sens horaire) : utile aux tours à zone de tir non circulaire. */
  facing: number;
  /** Total dépensé dans la tour (construction + améliorations). */
  invested: number;
  cooldown: number;
  /** -1 = munitions illimitées. */
  ammo: number;
  targeting: Targeting;
  aiPriority: AiPriority;
  disabledFor: number;
  overchargeFor: number;
  /** Rayon focalisé : cible suivie et nombre de tirs consécutifs dessus. */
  focusId: number;
  focus: number;
  /** Dégâts infligés et ennemis achevés depuis la pose (bilan de fin de partie). */
  dealt: number;
  kills: number;
  /** Arme absorbée par fusion : elle tire en plus de la première, depuis le même emplacement. */
  second?: SecondGun;
  /** Charge de l'attaque ultime, en secondes (dernière évolution seulement). */
  ult?: number;
}

/** Ce qu'il faut pour tirer : une tour, ou l'arme qu'elle a absorbée. */
export type SecondGun = Pick<TowerState, 'type' | 'path' | 'rangeLvl' | 'facing' | 'cooldown' | 'ammo' | 'focusId' | 'focus'>;

export interface EnemyState {
  id: number;
  type: EnemyTypeId;
  pathIdx: number;
  /** Distance parcourue le long du chemin, en cases. */
  d: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  attack: number;
  bounty: number;
  frozenUntil?: number;
  markedUntil?: number;
  lockedUntil?: number;
  slowFor: number;
  slowFactor: number;
  dotFor: number;
  dotDps: number;
  atkCd: number;
  spawnCd: number;
  /** Temps déjà passé à l'arrêt pour tirer (les tireurs ne s'arrêtent qu'un temps limité). */
  halted: number;
  /** Tour à l'origine de la brûlure en cours (0 = aucune), pour le bilan. */
  dotSrc: number;
  /** Accélération due à un contrat (absent = 1). */
  haste?: number;
  /** Bélier : charges déjà déclenchées, et temps restant de la charge en cours. */
  charged?: number;
  charge?: number;
  /** Meneur : accélère et protège les ennemis proches (voir LEADER). */
  leader?: boolean;
}

export interface TrapState {
  id: number;
  type: TrapTypeId;
  /** Case du chemin (entiers). */
  x: number;
  y: number;
  /** Avancement de la construction par le héros (0..1) ; actif à 1. */
  built: number;
  /** Barricade : PV ; mine : charge ; pieux : durée de contact restante. 0 = à réarmer. */
  hp: number;
  maxHp: number;
  /** Ce qu'a coûté le piège (pour la revente). */
  invested: number;
}

export interface PickupState {
  id: number;
  x: number;
  y: number;
  value: number;
  ttl: number;
}

export type HeroTask =
  | { kind: 'idle' }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'repair'; towerId: number }
  | { kind: 'reload'; towerId: number }
  | { kind: 'recycle'; towerId: number }
  | { kind: 'harvest'; depositId: number }
  | { kind: 'prospect'; zoneId: number }
  | { kind: 'collect'; pickupId: number }
  | { kind: 'trap'; trapId: number }
  | { kind: 'deliver' };

export interface HeroState {
  x: number;
  y: number;
  hp: number;
  carry: number;
  task: HeroTask;
  /** Avancement de l'action en cours (0..1), pour l'affichage. */
  progress: number;
  respawnIn: number;
  /** Le délai est écoulé mais le stock ne suffit pas à payer la remise en route : le héros attend. */
  waitingRevive: boolean;
  upgrades: string[];
  /** Recharge du blaster (s). */
  atkCd: number;
  /** Talents du héros (progression entre parties). */
  perks: Perks;
}

export interface AiOrder {
  kind: 'repair' | 'retreat' | 'harvest';
  targetId?: number;
  /** Temps restant avant que l'ordre expire. */
  ttl: number;
}

export interface AiSettings {
  /** Part du stock (au début de chaque phase) que l'IA peut dépenser seule en réparations. */
  repairBudgetPct: number;
  /** L'IA répare une tour quand ses PV passent sous cette part. */
  repairThreshold: number;
  posture: Posture;
}

export interface AiState extends AiSettings {
  allowance: number;
  spent: number;
  order: AiOrder | null;
  orderCooldown: number;
  /** Dernier message de l'IA au stratège. */
  message: string;
}

export interface GameState {
  tick: number;
  time: number;
  phase: Phase;
  phaseTimer: number;
  wave: number;
  baseHp: number;
  /** La ressource commune. */
  scrap: number;
  towers: TowerState[];
  enemies: EnemyState[];
  pickups: PickupState[];
  traps: TrapState[];
  hero: HeroState;
  /** Stock restant de chaque gisement (même ordre que map.deposits). */
  deposits: number[];
  /** Vague à partir de laquelle chaque zone de prospection est de nouveau disponible. */
  prospects: number[];
  ai: AiState;
  heroController: 'ai' | 'human';
  abilities: Record<AbilityId, number>;
  cooldownMult: number;
  modules: ModuleId[];
  shieldSpent: boolean;
  skills: Record<SkillId, number>;
  droneTarget: number | null;
  rewardChoices: RewardId[] | null;
  /** Ennemis restant à faire apparaître dans la vague. */
  toSpawn: number;
  bossesKilled: number;
  /** Niveau de difficulté choisi au lancement. */
  difficulty: Difficulty;
  stats: GameStats;
  /** Partie gagnée (objectif de mission atteint). */
  won: boolean;
  /** Talents du stratège appliqués à la partie. */
  perks: Perks;
  /** Éliminations en chaîne : nombre en cours, et temps restant pour la prolonger. */
  chain: { n: number; left: number };
  /** Ennemi désigné par le stratège : toute tour qui peut l'atteindre le vise en priorité. */
  markedEnemy: number | null;
  /** Composition de la vague à venir, visible pendant la préparation. */
  nextWave: { wave: number; groups: { type: EnemyTypeId; n: number }[]; leaders?: number; adapt?: AdaptId } | null;
  /** Contrat proposé pour la vague à venir, ou en cours s'il a été accepté. */
  contract: { id: ContractId; reward: number; accepted: boolean } | null;
  /** Directeur de menace : multiplicateur appliqué aux vagues suivantes (voir THREAT). */
  threat: number;
  /** Pendant la vague : progression maximale atteinte par un ennemi (0..1) et PV perdus par la base. */
  waveReach: number;
  waveLeaked: number;
  /** Mission de campagne en cours (null en partie libre). */
  mission: { id: MissionId; waves: number } | null;
}

/** Statistiques de la partie, pour le bilan de fin. */
export interface GameStats {
  baseHpStart: number;
  /** Menace la plus haute atteinte. */
  maxThreat: number;
  /** Plus longue série d’éliminations en chaîne. */
  bestChain?: number;
  /** Dégâts et ennemis achevés, par source : type de tourelle, « hero », « competence », « piege ». */
  bySource: Record<string, { damage: number; kills: number }>;
  kills: number;
  leaks: number;
  /** Ressources rapportées par le héros (gisements, butin ramassé). */
  harvested: number;
  /** Ressources dépensées en constructions et améliorations. */
  spent: number;
  towersBuilt: number;
  /** PV de la base à la fin de chaque vague (index 0 = vague 1). */
  baseHpByWave: number[];
  /** Meilleure tour de la partie, mémorisée même si elle a été vendue ou détruite. */
  best: { type: TowerTypeId; path: string[]; dealt: number; kills: number } | null;
}

/** Événements ponctuels, pour les effets visuels et les messages côté client. */
export type GameEvent =
  | { t: 'skill'; id: SkillId; x: number; y: number }
  | { t: 'combo'; x: number; y: number; label: string; radius: number }
  /** `chain` : positions successives des rebonds de la foudre, à plat [x1, y1, x2, y2, …]. */
  | { t: 'shot'; kind: TowerTypeId; fx: number; fy: number; tx: number; ty: number; splash: number; chain?: number[]; hero?: boolean; second?: boolean }
  | { t: 'chain'; n: number; bonus: number; x: number; y: number }
  | { t: 'charge'; x: number; y: number }
  | { t: 'fuse'; x: number; y: number; name: string }
  /** Attaque ultime ; `hits` : positions touchées, à plat [x1, y1, …]. */
  | { t: 'ultimate'; kind: TowerTypeId; x: number; y: number; radius: number; angle: number; hits: number[] }
  | { t: 'income'; amount: number; wave: number }
  | { t: 'contract'; won: boolean; reward: number }
  | { t: 'heal'; x: number; y: number; radius: number }
  | { t: 'blast'; x: number; y: number; radius: number }
  | { t: 'hit'; x: number; y: number; target: 'tower' | 'hero' }
  | { t: 'death'; x: number; y: number; boss: boolean }
  | { t: 'leader'; x: number; y: number; radius: number }
  | { t: 'ability'; id: AbilityId; x: number; y: number; radius: number }
  | { t: 'msg'; from: 'ia' | 'jeu'; text: string }
  | { t: 'wave'; wave: number; boss: boolean }
  | { t: 'over'; wave: number };

/** Commandes : humain et IA envoient exactement les mêmes. */
export type StrategistCommand =
  | { c: 'build'; slotId: number; type: TowerTypeId }
  | { c: 'upgrade'; towerId: number; nodeId: string }
  | { c: 'respec'; towerId: number }
  | { c: 'sell'; towerId: number }
  | { c: 'moveTower'; towerId: number; slotId: number }
  /** Fusionner : la tour `fromId` est absorbée par la tour `towerId`. */
  | { c: 'fuse'; towerId: number; fromId: number }
  | { c: 'targeting'; towerId: number; mode: Targeting }
  | { c: 'rotate'; towerId: number; facing: number }
  | { c: 'trap'; x: number; y: number; type: TrapTypeId }
  | { c: 'removeTrap'; trapId: number }
  | { c: 'ability'; id: AbilityId; x?: number; y?: number; towerId?: number }
  | { c: 'aiSettings'; settings: Partial<AiSettings> }
  | { c: 'aiPriority'; towerId: number; priority: AiPriority }
  | { c: 'aiOrder'; kind: AiOrder['kind']; targetId?: number }
  | { c: 'reward'; id: RewardId }
  | { c: 'ready' }
  /** Accepter ou refuser le contrat proposé (pendant la préparation). */
  | { c: 'contract'; accept: boolean }
  /** Désigner la cible prioritaire (null : laisser les tours choisir). */
  | { c: 'mark'; enemyId: number | null };

export type HeroCommand =
  | { c: 'skill'; id: SkillId }
  | { c: 'task'; task: HeroTask }
  | { c: 'heroUpgrade'; nodeId: string };

export type Command = StrategistCommand | HeroCommand;

export const HERO_COMMANDS: ReadonlySet<string> = new Set(['task', 'heroUpgrade', 'skill']);
export const roleOfCommand = (cmd: Command): Role => (HERO_COMMANDS.has(cmd.c) ? 'hero' : 'strategist');
