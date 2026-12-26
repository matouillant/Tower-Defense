import type { TowerTypeId } from './towers';

/**
 * Fusion : une tour absorbe une voisine de plateau et tire avec les deux armes depuis un seul emplacement.
 * L'arme absorbée garde ses améliorations ; seule la tour qui reste peut encore progresser.
 */
export const FUSION = {
  cost: 40,
  /** Dégâts des deux armes après la fusion. */
  power: 1.25,
  /** Part des PV de la tour absorbée qui s'ajoute à celle qui reste. */
  hpShare: 0.5,
};

const PAIRS: Record<string, string> = {
  'canon+canon': 'Canon jumelé', 'givre+givre': 'Double zéro', 'baliste+baliste': 'Rails croisés', 'foudre+foudre': 'Tesla géante', 'laser+laser': 'Rayon binaire',
  'canon+givre': 'Cryo-canon', 'baliste+canon': 'Briseur', 'canon+foudre': 'Canon orage', 'canon+laser': 'Forge stellaire',
  'baliste+givre': 'Lance polaire', 'foudre+givre': 'Tempête blanche', 'givre+laser': 'Prisme glacé',
  'baliste+foudre': 'Rail tonnerre', 'baliste+laser': 'Aiguille solaire', 'foudre+laser': 'Couronne ionique',
};
export const fusionName = (a: TowerTypeId, b: TowerTypeId) => PAIRS[[a, b].sort().join('+')] ?? 'Tourelle fusionnée';

/** Évolution finale (4e niveau) : la tour déclenche seule une attaque ultime, dès qu'elle est chargée et que ça en vaut la peine. */
export const ULTIMATE = {
  /** Nombre d'améliorations de la dernière évolution. */
  level: 3,
  every: 10,
  /** Ennemis à portée pour la déclencher (un boss suffit). */
  minTargets: 3,
  reach: 1.25,
  minRadius: 3.4,
  /** Dégâts : secondes de tir de la tour, délivrées d'un coup à chaque cible. */
  burst: 2.5,
  /** Le rail les délivre sur une ligne : il frappe plus fort. */
  lineBurst: 5,
  floor: 70,
  names: { canon: 'Déluge', givre: 'Ère glaciaire', baliste: 'Frappe absolue', foudre: 'Jugement du ciel', laser: 'Éruption', relais: 'Second souffle', depot: '' } as Record<TowerTypeId, string>,
};

/** Éliminations en chaîne : chaque ennemi abattu relance le compteur ; les paliers rapportent des ressources. */
export const CHAIN = {
  window: 1.6,
  tiers: [
    { n: 8, bonus: 8 },
    { n: 15, bonus: 15 },
    { n: 25, bonus: 30 },
    { n: 40, bonus: 50 },
    { n: 60, bonus: 80 },
  ],
};
