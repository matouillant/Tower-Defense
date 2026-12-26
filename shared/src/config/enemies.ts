/** Ennemis, boss et formules de montée en puissance des vagues infinies. */
export type EnemyTypeId =
  | 'grunt' | 'runner' | 'essaim' | 'brute' | 'bouclier' | 'artilleur' | 'sapeur' | 'soigneur' | 'blinde' | 'golem'
  | 'guepe' | 'frelon'
  | 'belier'
  | 'colosse' | 'reine' | 'sentinelle';

export interface EnemyDef {
  id: EnemyTypeId;
  name: string;
  hp: number;
  /** Bouclier : absorbe les dégâts avant les PV, sauf tirs perforants. */
  shield: number;
  /** Cases par seconde. */
  speed: number;
  /** Dégâts infligés aux tours (et au héros) à portée. */
  attack: number;
  attackRange: number;
  attackCooldown: number;
  /** Ressources lâchées à la mort. */
  bounty: number;
  /** Coût dans le budget de vague. */
  cost: number;
  /** Première vague où il peut apparaître. */
  fromWave: number;
  /** Taille à l'écran, en cases. */
  size: number;
  /** Poids dans le tirage de la composition d'une vague (1 par défaut). */
  weight?: number;
  /** Armure : retire ce nombre de points à chaque coup (au moins 25 % des dégâts passent). Ignorée par les tirs perforants et les brûlures. */
  armor?: number;
  /** S'arrête dès qu'une cible est à portée, au lieu de continuer à avancer (tireurs, boss d'artillerie). */
  halts?: boolean;
  /** Kamikaze : explose au contact d'une cible, avec ce rayon, et ne rapporte rien. */
  blast?: number;
  /** Soigne les ennemis proches : `pct` de leurs PV max toutes les `every` secondes. */
  heals?: { radius: number; pct: number; every: number };
  /** Volant : va droit à la base sans suivre la route ; ignore barricades, mines, pieux et gel violet. */
  flies?: boolean;
  /** Mini-boss : fonce brusquement quand il passe sous 2/3 puis 1/3 de ses PV. */
  charges?: boolean;
  /** Description courte, affichée dans le bestiaire. */
  desc: string;
  /** PV de base perdus s'il atteint la base. */
  leak: number;
  boss?: boolean;
  /** Boss : fait apparaître ce type d'ennemi toutes les `spawnEvery` secondes. */
  spawns?: EnemyTypeId;
  spawnEvery?: number;
}

export const ENEMIES: Record<EnemyTypeId, EnemyDef> = {
  grunt: { id: 'grunt', name: 'Fantassin', desc: 'Le soldat de base.', hp: 48, shield: 0, speed: 1.15, attack: 5, attackRange: 1.6, attackCooldown: 1.2, bounty: 5, cost: 2, fromWave: 1, leak: 1, size: 0.82, weight: 3 },
  runner: { id: 'runner', name: 'Coureur', desc: 'Rapide et fragile.', hp: 22, shield: 0, speed: 2.2, attack: 3, attackRange: 1.3, attackCooldown: 1, bounty: 4, cost: 2, fromWave: 2, leak: 1, size: 0.86, weight: 2 },
  essaim: { id: 'essaim', name: 'Nuée', desc: 'Minuscule, très nombreux, vite arrivé à la base.', hp: 13, shield: 0, speed: 1.9, attack: 2, attackRange: 1.1, attackCooldown: 0.8, bounty: 2, cost: 1, fromWave: 3, leak: 1, size: 0.5, weight: 4 },
  brute: { id: 'brute', name: 'Brute', desc: 'Lente, résistante, frappe fort.', hp: 160, shield: 0, speed: 0.7, attack: 18, attackRange: 1.8, attackCooldown: 1.5, bounty: 14, cost: 6, fromWave: 4, leak: 2, size: 1.05 },
  artilleur: { id: 'artilleur', name: 'Artilleur', desc: 'Tire de loin sur les tours et s’arrête pour le faire.', hp: 44, shield: 0, speed: 0.9, attack: 12, attackRange: 4.2, attackCooldown: 2.2, bounty: 13, cost: 6, fromWave: 5, leak: 1, size: 0.92, halts: true },
  sapeur: { id: 'sapeur', name: 'Sapeur', desc: 'Court vers une tour et explose en zone.', hp: 34, shield: 0, speed: 1.55, attack: 34, attackRange: 1.3, attackCooldown: 0.5, bounty: 0, cost: 5, fromWave: 6, leak: 1, size: 0.8, blast: 1.2 },
  bouclier: { id: 'bouclier', name: 'Porte-bouclier', desc: 'Un bouclier d’énergie absorbe les dégâts avant ses PV.', hp: 60, shield: 80, speed: 0.95, attack: 6, attackRange: 1.6, attackCooldown: 1.2, bounty: 11, cost: 5, fromWave: 7, leak: 1, size: 0.95 },
  soigneur: { id: 'soigneur', name: 'Soigneur', desc: 'Soigne les ennemis autour de lui : à abattre en priorité.', hp: 72, shield: 0, speed: 0.9, attack: 3, attackRange: 1.4, attackCooldown: 1.5, bounty: 14, cost: 6, fromWave: 8, leak: 1, size: 0.92, heals: { radius: 2.3, pct: 0.1, every: 2 } },
  blinde: { id: 'blinde', name: 'Blindé', desc: 'Armure lourde : les petits calibres rebondissent.', hp: 230, shield: 0, speed: 0.8, attack: 14, attackRange: 1.7, attackCooldown: 1.4, bounty: 16, cost: 9, fromWave: 10, leak: 2, size: 1.12, armor: 8 },
  golem: { id: 'golem', name: 'Golem', desc: 'Un mur de roche qui avance. Énormément de PV.', hp: 420, shield: 0, speed: 0.5, attack: 30, attackRange: 2.0, attackCooldown: 2, bounty: 32, cost: 14, fromWave: 12, leak: 4, size: 1.45 },
  guepe: { id: 'guepe', name: 'Guêpe', desc: 'Vole droit vers la base, sans suivre la route.', hp: 26, shield: 0, speed: 0.95, attack: 4, attackRange: 1.4, attackCooldown: 1, bounty: 6, cost: 3, fromWave: 4, leak: 1, size: 0.78, weight: 1.6, flies: true },
  frelon: { id: 'frelon', name: 'Frelon', desc: 'Bombardier volant : résistant, il tire sur les tours en passant.', hp: 150, shield: 0, speed: 0.6, attack: 15, attackRange: 2.4, attackCooldown: 1.8, bounty: 18, cost: 8, fromWave: 9, leak: 2, size: 1.15, weight: 0.8, flies: true },
  belier: { id: 'belier', name: 'Bélier', desc: 'Mini-boss : blessé, il charge à toute allure, insensible au froid.', hp: 500, shield: 0, speed: 0.55, attack: 24, attackRange: 1.8, attackCooldown: 1.6, bounty: 80, cost: 0, fromWave: 0, leak: 5, boss: true, charges: true, size: 1.6 },
  colosse: { id: 'colosse', name: 'Colosse', desc: 'Boss : une masse de métal.', hp: 1600, shield: 0, speed: 0.45, attack: 40, attackRange: 2.4, attackCooldown: 2, bounty: 150, cost: 0, fromWave: 0, leak: 10, boss: true, size: 1.9 },
  reine: { id: 'reine', name: 'Reine de l’essaim', desc: 'Boss : bouclier, et fait naître des coureurs.', hp: 1100, shield: 300, speed: 0.6, attack: 15, attackRange: 2, attackCooldown: 1.5, bounty: 150, cost: 0, fromWave: 0, leak: 10, boss: true, spawns: 'runner', spawnEvery: 2.5, size: 1.8 },
  sentinelle: { id: 'sentinelle', name: 'Sentinelle', desc: 'Boss : armurée, canon à très longue portée, s’arrête pour tirer.', hp: 1300, shield: 0, speed: 0.4, attack: 26, attackRange: 5.2, attackCooldown: 2.4, bounty: 150, cost: 0, fromWave: 0, leak: 10, boss: true, armor: 6, halts: true, size: 1.85 },
};

/**
 * Meneur : un ennemi ordinaire promu, qui accélère et protège sa troupe. Tant qu'il tient, tirer sur les autres est du gâchis ;
 * quand il tombe, une onde de choc blesse et fige sa troupe. C'est la cible à désigner aux tours.
 */
export const LEADER = {
  fromWave: 3,
  /** Un meneur de plus toutes les `perWaves` vagues, jusqu'à `max`. */
  perWaves: 4,
  max: 4,
  types: ['grunt', 'runner', 'brute', 'bouclier', 'blinde'] as EnemyTypeId[],
  hp: 2.6,
  bounty: 3,
  size: 1.22,
  radius: 2.4,
  /** Accélération des ennemis proches, et part des dégâts qu'il leur épargne. */
  haste: 1.2,
  guard: 0.5,
  /** À sa mort : part des PV max perdue par les ennemis proches (les boss y échappent), puis ralentissement. */
  shock: 0.45,
  stagger: 0.75,
  staggerFor: 2.5,
};
export const leaderCount = (wave: number) => (wave < LEADER.fromWave ? 0 : Math.min(LEADER.max, 1 + Math.floor((wave - LEADER.fromWave) / LEADER.perWaves)));
/** Dégâts supplémentaires subis par la cible désignée : diriger le feu vaut mieux que laisser tirer au hasard. */
export const MARK_BONUS = 0.5;

/**
 * L'essaim s'adapte : dès `fromWave`, la composition des vagues penche vers ce que la défense gère le moins bien.
 * `strength` : poids de cette adaptation selon la difficulté (0 = aucune).
 */
export type AdaptId = 'air' | 'armure' | 'nombre' | 'masse';
export const ADAPT = {
  fromWave: 5,
  strength: { normal: 0.5, difficile: 1, cauchemar: 1.3 } as Record<Difficulty, number>,
  /** Au-delà de ce penchant, le jeu prévient le joueur. */
  announce: 0.55,
  text: {
    air: 'Il a repéré tes tours qui ne visent pas le ciel : davantage de volants.',
    armure: 'Il a repéré tes petits calibres : davantage de blindages et de boucliers.',
    nombre: 'Il a repéré tes tirs un par un : davantage de nuées.',
    masse: 'Il a repéré tes dégâts de zone : davantage de colosses isolés.',
  } as Record<AdaptId, string>,
  types: { air: ['guepe', 'frelon'], armure: ['blinde', 'bouclier'], nombre: ['essaim', 'runner'], masse: ['brute', 'golem'] } as Record<AdaptId, EnemyTypeId[]>,
};

export const BOSS_POOL: EnemyTypeId[] = ['colosse', 'reine', 'sentinelle'];

export const WAVE_CONFIG = {
  /** Un boss toutes les X vagues. */
  bossEvery: 10,
  /** Un mini-boss à mi-chemin entre deux boss (vagues 5, 15, 25…). */
  miniBossId: 'belier' as EnemyTypeId,
  miniEscortBudget: 0.7,
  /** Budget de la vague n = baseBudget * budgetGrowth^(n-1). */
  baseBudget: 36,
  budgetGrowth: 1.15,
  /** PV des ennemis : hpGrowth^(n-1), puis croissance plus douce après softCapWave (rendements décroissants). */
  hpGrowth: 1.1,
  hpSoftCapWave: 40,
  hpGrowthAfterCap: 1.035,
  /** L'attaque des ennemis monte plus lentement que leurs PV. */
  attackGrowth: 1.03,
  attackMaxMult: 6,
  /** La prime ne suit qu'en partie la difficulté : les ressources deviennent rares, pas infinies. */
  bountyGrowth: 1.04,
  bountyMaxMult: 5,
  /** Garde-fou de performance : au-delà, le budget restant est converti en PV supplémentaires. */
  maxEnemiesPerWave: 60,
  /** Durée visée d'apparition d'une vague, et intervalle minimal entre deux ennemis. */
  spawnWindow: 15,
  minSpawnInterval: 0.25,
  /** Une fois toute la vague sortie, les retardataires accélèrent : pas de fin de vague qui traîne. */
  rush: { after: 6, perSecond: 0.05, max: 0.7 },
  /** Un tireur ne s'arrête que ce temps (en secondes) : ensuite il avance en tirant, pour qu'une vague ne reste jamais bloquée. */
  haltMax: 8,
  /** Vague de boss : budget d'escorte réduit, PV du boss multipliés à chaque apparition. */
  bossEscortBudget: 0.5,
  bossHpGrowth: 1.9,
};

/** Multiplicateur de PV pour la vague n (n >= 1). */
export function hpMultiplier(wave: number, cfg = WAVE_CONFIG): number {
  const capped = Math.min(wave, cfg.hpSoftCapWave);
  const beyond = Math.max(0, wave - cfg.hpSoftCapWave);
  return Math.pow(cfg.hpGrowth, capped - 1) * Math.pow(cfg.hpGrowthAfterCap, beyond);
}
export const attackMultiplier = (wave: number, cfg = WAVE_CONFIG) =>
  Math.min(cfg.attackMaxMult, Math.pow(cfg.attackGrowth, wave - 1));
export const bountyMultiplier = (wave: number, cfg = WAVE_CONFIG) =>
  Math.min(cfg.bountyMaxMult, Math.pow(cfg.bountyGrowth, wave - 1));
export const waveBudget = (wave: number, cfg = WAVE_CONFIG) =>
  cfg.baseBudget * Math.pow(cfg.budgetGrowth, wave - 1);
/** Niveaux de difficulté : plus d'ennemis (budget) et plus de PV, avec un écart qui se creuse au fil des vagues. */
export type Difficulty = 'normal' | 'difficile' | 'cauchemar';
export const DIFFICULTIES: Record<Difficulty, { name: string; desc: string; budget: number; hp: number; hpPerWave: number }> = {
  normal: { name: 'Normal', desc: 'Pour découvrir le jeu.', budget: 0.75, hp: 0.85, hpPerWave: 1 },
  difficile: { name: 'Difficile', desc: 'Vagues nombreuses et coriaces : il faut une vraie stratégie.', budget: 1.15, hp: 1.1, hpPerWave: 1.015 },
  cauchemar: { name: 'Cauchemar', desc: 'Pour les stratèges aguerris : chaque erreur coûte cher.', budget: 1.45, hp: 1.35, hpPerWave: 1.035 },
};
/**
 * Directeur de menace : après chaque vague, il regarde jusqu'où les ennemis sont allés et ce qui a fui.
 * Une défense qui ne laisse rien approcher voit les vagues suivantes grossir ; une défense débordée respire un peu.
 * La menace ne descend jamais sous le plancher du niveau choisi.
 */
export const THREAT = {
  /** Hausse quand aucun ennemi n'a dépassé `easyReach` du chemin, puis `okReach`. */
  easyReach: 0.6,
  okReach: 0.85,
  upEasy: { normal: 1.12, difficile: 1.19, cauchemar: 1.24 } as Record<Difficulty, number>,
  upOk: { normal: 1.03, difficile: 1.06, cauchemar: 1.09 } as Record<Difficulty, number>,
  /** Baisse par point de PV perdu par la base pendant la vague. */
  downPerLeak: 0.035,
  downMax: 0.25,
  floor: { normal: 0.85, difficile: 1, cauchemar: 1.1 } as Record<Difficulty, number>,
  max: 6,
  /** Part de la menace appliquée au nombre d'ennemis (le reste va aux PV). */
  budgetShare: 0.5,
  hpShare: 0.65,
};

export const difficultyHp = (d: Difficulty, wave: number) => DIFFICULTIES[d].hp * Math.pow(DIFFICULTIES[d].hpPerWave, Math.max(0, wave - 1));

export const isBossWave = (wave: number, cfg = WAVE_CONFIG) => wave > 0 && wave % cfg.bossEvery === 0;
export const isMiniBossWave = (wave: number, cfg = WAVE_CONFIG) => wave > 0 && wave % cfg.bossEvery === cfg.bossEvery / 2;
/** Vague avec un boss ou un mini-boss. */
export const hasBoss = (wave: number) => isBossWave(wave) || isMiniBossWave(wave);
/** Charge du Bélier. */
export const CHARGE = { speed: 2.6, duration: 2.2 };
