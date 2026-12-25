/**
 * Contrats : avant certaines vagues, le stratège peut accepter de durcir la suivante contre une prime.
 * La prime n'est versée que si le Dôme ne perd aucun PV pendant la vague : c'est un pari sur sa défense.
 */
import { isBossWave } from './enemies';

export type ContractId = 'frenesie' | 'carapace' | 'raid' | 'nuee';

export interface ContractDef {
  id: ContractId;
  name: string;
  desc: string;
  speed?: number;
  hp?: number;
  /** Ennemis ajoutés, en part du budget de la vague. */
  extra?: { type: 'guepe' | 'essaim'; share: number };
  /** Multiplicateur de la prime. */
  pay: number;
}

export const CONTRACTS: Record<ContractId, ContractDef> = {
  frenesie: { id: 'frenesie', name: 'Frénésie', desc: 'Ennemis 30 % plus rapides.', speed: 1.3, pay: 1.1 },
  carapace: { id: 'carapace', name: 'Carapace', desc: 'Ennemis avec 40 % de PV en plus.', hp: 1.4, pay: 1.2 },
  raid: { id: 'raid', name: 'Raid aérien', desc: 'Une escadrille de Guêpes s’ajoute à la vague.', extra: { type: 'guepe', share: 0.35 }, pay: 1 },
  nuee: { id: 'nuee', name: 'Nuée', desc: 'Un essaim très nombreux s’ajoute à la vague.', extra: { type: 'essaim', share: 0.4 }, pay: 1 },
};

/** Une vague sur trois, hors boss. */
export const offersContract = (wave: number) => wave >= 3 && wave % 3 === 0 && !isBossWave(wave);
export const contractReward = (id: ContractId, wave: number) => Math.round((40 + 10 * wave) * CONTRACTS[id].pay);

/** Prime de lancement anticipé : ressources par seconde de préparation abandonnée. */
export const EARLY_LAUNCH_PER_SEC = 0.8;
export const earlyLaunchBonus = (phaseTimer: number) => Math.max(0, Math.floor(phaseTimer * EARLY_LAUNCH_PER_SEC));
