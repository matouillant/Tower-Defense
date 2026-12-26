import { describe, expect, it } from 'vitest';
import {
  Game, generateMap, TOWERS, ENEMIES, LEADER, leaderCount, MARK_BONUS, THREAT, CHAIN, FUSION, hasBoss, BOSS_POOL, GAME_CONFIG, WAVE_CONFIG, availableUpgrades, towerMaxHp, repairCost,
  hpMultiplier, isBossWave, dist, inShape, onBeam, heroStats, towerPrice, MISSIONS, missionStars, waveEndBonus, decideHeroTask, TowerTypeId, reviveCost, baseTowerStats, effectiveTowerStats, EnemyTypeId,
} from '../src/index';

const DT = 1 / GAME_CONFIG.tickRate;

/** Petit stratège automatique pour les tests : construit près de la base et améliore quand il peut. */
function botStrategist(game: Game) {
  const s = game.state;
  if (s.rewardChoices) game.apply('strategist', { c: 'reward', id: s.rewardChoices[0] });
  const reserve = s.phase === 'wave' ? 60 : 20;
  const types: TowerTypeId[] = ['canon', 'canon', 'givre', 'baliste'];
  const type = types[s.towers.length % types.length];
  if (s.scrap >= TOWERS[type].cost + reserve) {
    const used = new Set(s.towers.map((t) => t.slotId));
    const mid = game.map.paths[0][Math.floor(game.map.paths[0].length * 0.6)];
    const free = game.map.slots.filter((sl) => !used.has(sl.id)).sort((a, b) => dist(a.x, a.y, mid.x, mid.y) - dist(b.x, b.y, mid.x, mid.y));
    if (free[0] && s.towers.length < 14) return void game.apply('strategist', { c: 'build', slotId: free[0].id, type });
  }
  for (const t of s.towers) {
    const next = availableUpgrades(t)[0];
    if (next && s.scrap >= next.cost + reserve + 80) return void game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: next.id });
  }
}

function run(seed: number, maxSeconds: number, withBot = true) {
  const game = new Game(generateMap(seed), 'normal');
  const steps = maxSeconds * GAME_CONFIG.tickRate;
  for (let i = 0; i < steps && game.state.phase !== 'over'; i++) {
    if (withBot && i % 10 === 0) botStrategist(game);
    if (game.state.phase !== 'wave' && game.state.phaseTimer > 3) game.apply('strategist', { c: 'ready' });
    game.step(DT);
    game.drainEvents();
  }
  return game;
}

describe('simulation', () => {
  it('est déterministe', () => {
    const a = run(11, 240).state;
    const b = run(11, 240).state;
    expect(a).toEqual(b);
  });

  it('sans défense, la base tombe', () => {
    const game = run(5, 600, false);
    expect(game.state.phase).toBe('over');
    expect(game.state.wave).toBeLessThan(6);
  });

  it('avec un stratège et l’IA du héros, la partie dure et reste saine', () => {
    for (const seed of [1, 2, 3]) {
      const game = run(seed, 1500);
      const s = game.state;
      expect(s.wave).toBeGreaterThanOrEqual(3);
      expect(Number.isFinite(s.scrap)).toBe(true);
      expect(s.scrap).toBeGreaterThanOrEqual(0);
      for (const t of s.towers) {
        expect(Number.isFinite(t.hp)).toBe(true);
        expect(t.hp).toBeLessThanOrEqual(towerMaxHp(t) + 1e-6);
        expect(t.maxHpFactor).toBeGreaterThanOrEqual(GAME_CONFIG.minMaxHpFactor);
      }
      expect(game.isWalkable(s.hero.x, s.hero.y)).toBe(true);
    }
  });

  it('branches d’amélioration exclusives', () => {
    const game = new Game(generateMap(4));
    game.state.scrap = 10000;
    expect(game.apply('strategist', { c: 'build', slotId: 0, type: 'canon' })).toBeNull();
    const t = game.state.towers[0];
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'explosive' })).not.toBeNull();
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'artillerie' })).toBeNull();
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'precision' })).not.toBeNull();
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'mortier' })).toBeNull();
    expect(availableUpgrades(t).map((n) => n.id)).toEqual(['saturation']);
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'brasier' })).not.toBeNull();
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'saturation' })).toBeNull();
    expect(availableUpgrades(t)).toEqual([]);
    expect(game.apply('strategist', { c: 'respec', towerId: t.id })).toBeNull();
    expect(t.path).toEqual([]);
    expect(t.invested).toBe(TOWERS.canon.cost);
  });

  it('réparation : payante, proportionnelle, avec usure ; le budget bloque l’IA', () => {
    const game = new Game(generateMap(4));
    const s = game.state;
    game.apply('strategist', { c: 'build', slotId: 0, type: 'canon' });
    const t = s.towers[0];
    t.hp = 30;
    // Aucun revenu annexe pendant ce test : ni gisement, ni prospection.
    s.deposits = s.deposits.map(() => 0);
    s.prospects = s.prospects.map(() => 99);
    expect(repairCost(t, 90)).toBeCloseTo((90 / 120) * 50 * GAME_CONFIG.repairCostRatio);
    // Budget à zéro : l'IA ne répare pas.
    game.apply('strategist', { c: 'aiSettings', settings: { repairBudgetPct: 0 } });
    for (let i = 0; i < 200; i++) game.step(DT);
    expect(t.hp).toBe(30);
    expect(s.ai.message).toContain('Budget');
    // Un ordre direct passe outre le budget.
    const before = s.scrap;
    expect(game.apply('strategist', { c: 'aiOrder', kind: 'repair', targetId: t.id })).toBeNull();
    for (let i = 0; i < 400 && s.phase === 'prep'; i++) game.step(DT);
    expect(t.hp).toBeGreaterThan(100);
    expect(s.scrap).toBeLessThan(before);
    expect(t.maxHpFactor).toBeLessThan(1);
  });

  it('la remise en route du héros se paie, et il attend tant que le stock ne suffit pas', () => {
    const game = new Game(generateMap(4));
    const s = game.state;
    const cost = reviveCost(1);
    (game as any).damageHero(1000);
    expect(s.hero.respawnIn).toBeGreaterThan(0);
    s.scrap = cost - 1;
    s.deposits = s.deposits.map(() => 0);
    for (let i = 0; i < 12 * GAME_CONFIG.tickRate; i++) game.step(DT);
    expect(s.hero.waitingRevive).toBe(true);
    expect(s.hero.hp).toBe(0);
    s.scrap = cost + 10;
    game.step(DT);
    expect(s.hero.waitingRevive).toBe(false);
    expect(s.hero.hp).toBeGreaterThan(0);
    expect(s.scrap).toBeCloseTo(10);
  });

  it('le héros n’accepte pas les commandes du stratège, et inversement', () => {
    const game = new Game(generateMap(4));
    expect(game.apply('hero', { c: 'build', slotId: 0, type: 'canon' })).not.toBeNull();
    expect(game.apply('strategist', { c: 'task', task: { kind: 'deliver' } })).not.toBeNull();
  });

  it('formules de vagues : croissance bornée, boss toutes les X vagues', () => {
    expect(isBossWave(WAVE_CONFIG.bossEvery)).toBe(true);
    expect(isBossWave(WAVE_CONFIG.bossEvery + 1)).toBe(false);
    expect(hpMultiplier(1)).toBe(1);
    expect(hpMultiplier(200)).toBeLessThan(1e6);
    expect(hpMultiplier(41) / hpMultiplier(40)).toBeCloseTo(WAVE_CONFIG.hpGrowthAfterCap);
  });

  describe('contenu : arbres, ennemis, mécaniques', () => {
    /** Place un ennemi de ce type sur le chemin 0, à `d` cases du départ. */
    const addEnemy = (game: Game, type: EnemyTypeId, d: number, hp?: number) => {
      const path = game.map.paths[0];
      const def = ENEMIES[type];
      const i = Math.min(path.length - 2, Math.floor(d));
      const e = {
        id: 9000 + game.state.enemies.length, type, pathIdx: 0, d, x: path[i].x, y: path[i].y,
        hp: hp ?? def.hp, maxHp: hp ?? def.hp, shield: def.shield, attack: def.attack, bounty: def.bounty,
        slowFor: 0, slowFactor: 0, dotFor: 0, dotDps: 0, atkCd: 0, spawnCd: def.heals?.every ?? def.spawnEvery ?? 0, halted: 0, dotSrc: 0,
      };
      game.state.enemies.push(e);
      return e;
    };
    /** Une tour posée sur l'emplacement le plus proche d'un point, avec un chemin d'améliorations donné. */
    const towerNear = (game: Game, type: TowerTypeId, x: number, y: number, path: string[] = [], skip = new Set<number>()) => {
      const free = game.map.slots.filter((sl) => !skip.has(sl.id)).sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y))[0];
      game.state.scrap = 1e6;
      expect(game.apply('strategist', { c: 'build', slotId: free.id, type })).toBeNull();
      const t = game.state.towers[game.state.towers.length - 1];
      for (const id of path) expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: id })).toBeNull();
      return t;
    };

    it('les arbres sont cohérents : parents existants, identifiants uniques, 4 niveaux, 3 voies au niveau 2', () => {
      for (const def of Object.values(TOWERS).filter((d) => d.id !== "depot")) {
        const ids = new Set(def.nodes.map((n) => n.id));
        expect(ids.size).toBe(def.nodes.length);
        const depth = (id: string | null): number => (id === null ? 0 : 1 + depth(def.nodes.find((n) => n.id === id)!.parent));
        for (const n of def.nodes) {
          if (n.parent !== null) expect(ids.has(n.parent), `${def.id}/${n.id}`).toBe(true);
          expect(depth(n.id)).toBeLessThanOrEqual(3);
          expect(n.cost).toBeGreaterThan(0);
        }
        expect(def.nodes.filter((n) => n.parent === null).length).toBeGreaterThanOrEqual(3);
        expect(Math.max(...def.nodes.map((n) => depth(n.id))), def.id).toBe(3);
      }
    });

    it('au moins 6 tours et 10 ennemis ordinaires, 3 boss en rotation', () => {
      expect(Object.keys(TOWERS).length).toBeGreaterThanOrEqual(6);
      expect(Object.values(ENEMIES).filter((e) => !e.boss).length).toBeGreaterThanOrEqual(10);
      expect(BOSS_POOL.length).toBe(3);
      for (const id of BOSS_POOL) expect(ENEMIES[id].boss).toBe(true);
    });

    it('la composition des vagues varie : tous les ennemis ordinaires finissent par apparaître', () => {
      const seen = new Set<string>();
      for (const seed of [1, 2, 3]) {
        const game = new Game(generateMap(seed));
        game.state.scrap = 1e6;
        game.state.towers = [];
        for (let w = 1; w <= 20; w++) {
          game.state.wave = w - 1;
          game.state.phase = 'prep';
          game.state.phaseTimer = 0.01;
          game.step(DT);
          for (let i = 0; i < 200 && game.state.toSpawn > 0; i++) game.step(DT);
          for (const e of game.state.enemies) seen.add(e.type);
          game.state.enemies = [];
          game.state.baseHp = 99;
        }
      }
      for (const e of Object.values(ENEMIES)) if (!e.boss) expect(seen.has(e.id), e.id).toBe(true);
    });

    it('l’armure absorbe les petits calibres mais pas les tirs perforants', () => {
      const game = new Game(generateMap(2));
      const e = addEnemy(game, 'blinde', 5, 1000);
      const armor = ENEMIES.blinde.armor!;
      (game as unknown as { damageEnemy(e: unknown, a: number, p: boolean): void }).damageEnemy(e, 10, false);
      expect(1000 - e.hp).toBeCloseTo(Math.max(2.5, 10 - armor));
      const before = e.hp;
      (game as unknown as { damageEnemy(e: unknown, a: number, p: boolean): void }).damageEnemy(e, 10, true);
      expect(before - e.hp).toBeCloseTo(10);
    });

    it('un tireur à distance s’arrête pour tirer ; un fantassin continue d’avancer', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const tower = towerNear(game, 'canon', mid.x, mid.y);
      const range = ENEMIES.artilleur.attackRange;
      const art = addEnemy(game, 'artilleur', Math.max(0, game.map.paths[0].findIndex((p) => dist(p.x, p.y, tower.x, tower.y) <= range - 0.3)));
      const grunt = addEnemy(game, 'grunt', 0);
      grunt.d = art.d;
      const d0 = art.d;
      game.state.phase = 'wave';
      for (let i = 0; i < 40; i++) game.step(DT);
      expect(art.d).toBe(d0);
      expect(tower.hp).toBeLessThan(towerMaxHp(tower));
      expect(grunt.d).toBeGreaterThan(d0);
    });

    it('un sapeur explose au contact : dégâts de zone aux tours voisines, aucune prime', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const t1 = towerNear(game, 'canon', mid.x, mid.y);
      const t2 = towerNear(game, 'canon', t1.x + 1, t1.y, [], new Set([t1.slotId]));
      const near = dist(t1.x, t1.y, t2.x, t2.y) <= 1.2;
      const scrap = game.state.scrap;
      const nearest = game.map.paths[0].reduce((best, p, i) => (dist(p.x, p.y, t1.x, t1.y) < dist(game.map.paths[0][best].x, game.map.paths[0][best].y, t1.x, t1.y) ? i : best), 0);
      const sap = addEnemy(game, 'sapeur', nearest);
      game.state.phase = 'wave';
      for (let i = 0; i < 60 && game.state.enemies.includes(sap); i++) game.step(DT);
      expect(game.state.enemies.some((e) => e === sap)).toBe(false);
      expect(t1.hp).toBeLessThan(towerMaxHp(t1));
      if (near) expect(t2.hp).toBeLessThan(towerMaxHp(t2));
      expect(game.state.scrap - scrap).toBeLessThanOrEqual(waveEndBonus(game.state.wave)); // aucune prime, hors prime de fin de vague
    });

    it('un soigneur remonte les PV des ennemis proches, sans dépasser le maximum', () => {
      const game = new Game(generateMap(2));
      const healer = addEnemy(game, 'soigneur', 5);
      const hurt = addEnemy(game, 'brute', 5.2, 160);
      hurt.hp = 40;
      game.state.phase = 'wave';
      for (let i = 0; i < 20 * 2.2; i++) game.step(DT);
      expect(hurt.hp).toBeGreaterThan(40);
      expect(hurt.hp).toBeLessThanOrEqual(hurt.maxHp);
      expect(healer.hp).toBe(healer.maxHp);
    });

    it('la foudre rebondit sur plusieurs ennemis avec une puissance décroissante', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const tower = towerNear(game, 'foudre', mid.x, mid.y, ['arc-long', 'reseau']);
      const stats = baseTowerStats(tower);
      expect(stats.chain).toBe(7);
      const i0 = Math.max(0, game.map.paths[0].findIndex((p) => dist(p.x, p.y, tower.x, tower.y) <= 1.5));
      const foes = [0, 0.6, 1.2, 1.8].map((o) => addEnemy(game, 'brute', i0 + o, 1000));
      game.state.phase = 'wave';
      game.step(DT);
      const dealt = foes.map((e) => 1000 - e.hp).filter((v) => v > 0);
      expect(dealt.length).toBeGreaterThanOrEqual(3);
      const sorted = [...dealt].sort((a, b) => b - a);
      expect(sorted[0]).toBeGreaterThan(sorted[sorted.length - 1]);
      const shot = game.drainEvents().find((e) => e.t === 'shot');
      expect(shot && shot.t === 'shot' && shot.chain?.length).toBeGreaterThanOrEqual(4);
    });

    it('le rayon focalisé monte en puissance sur une même cible et repart de zéro si elle change', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const tower = towerNear(game, 'laser', mid.x, mid.y);
      const i0 = Math.max(0, game.map.paths[0].findIndex((p) => dist(p.x, p.y, tower.x, tower.y) <= 1.5));
      const a = addEnemy(game, 'golem', i0, 1e6);
      game.state.phase = 'wave';
      const hits: number[] = [];
      for (let k = 0; k < 8; k++) {
        const before = a.hp;
        for (let i = 0; i < 8 && a.hp === before; i++) game.step(DT);
        hits.push(before - a.hp);
      }
      expect(hits[7]).toBeGreaterThan(hits[0] * 1.4);
      expect(tower.focus).toBeGreaterThan(3);
      a.hp = 0;
      const b = addEnemy(game, 'golem', i0, 1e6);
      for (let i = 0; i < 6; i++) game.step(DT);
      expect(tower.focusId).toBe(b.id);
      expect(tower.focus).toBeLessThan(3);
    });

    it('un relais renforce les voisines, les répare gratuitement et un collecteur produit des ressources', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const gun = towerNear(game, 'canon', mid.x, mid.y);
      const alone = effectiveTowerStats(gun, game.state.towers, game.map).damage;
      const relay = towerNear(game, 'relais', gun.x + 1, gun.y, ['atelier'], new Set([gun.slotId]));
      expect(dist(relay.x, relay.y, gun.x, gun.y)).toBeLessThanOrEqual(baseTowerStats(relay).auraRadius);
      expect(effectiveTowerStats(gun, game.state.towers, game.map).damage).toBeGreaterThan(alone);
      gun.hp = 20;
      const scrap = game.state.scrap;
      for (let i = 0; i < 40; i++) game.step(DT);
      expect(gun.hp).toBeGreaterThan(20 + 4 * 1.5);
      expect(game.state.scrap).toBeLessThanOrEqual(scrap + 5); // la réparation de l'atelier ne coûte rien
      // Un collecteur seul : le stock augmente tout seul.
      const game2 = new Game(generateMap(2));
      towerNear(game2, 'relais', mid.x, mid.y, ['collecteur', 'raffinerie']);
      game2.state.scrap = 100;
      for (let i = 0; i < 20 * 10; i++) game2.step(DT);
      expect(game2.state.scrap).toBeGreaterThan(100 + 0.9 * 9);
    });

    it('les auras de relais sont plafonnées', () => {
      const game = new Game(generateMap(2));
      const mid = game.map.paths[0][Math.floor(game.map.paths[0].length / 2)];
      const gun = towerNear(game, 'canon', mid.x, mid.y);
      const alone = effectiveTowerStats(gun, game.state.towers, game.map).damage;
      const used = new Set([gun.slotId]);
      for (let i = 0; i < 6; i++) {
        const r = towerNear(game, 'relais', gun.x, gun.y, ['amplificateur', 'overclock', 'singularite'], used);
        used.add(r.slotId);
      }
      const buffed = effectiveTowerStats(gun, game.state.towers, game.map).damage;
      expect(buffed / alone).toBeLessThanOrEqual(1.7 + 1e-6);
    });
  });
});

describe('amélioration de portée', () => {
  it('ajoute de la portée, plafonnée à 3 niveaux, cumulable avec une voie', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    expect(game.apply('strategist', { c: 'build', slotId: map.slots[0].id, type: 'canon' })).toBeNull();
    const t = game.state.towers[0];
    const r0 = effectiveTowerStats(t, game.state.towers, map).range;
    for (let i = 0; i < 3; i++) expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'portee' })).toBeNull();
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'portee' })).toBeTruthy();
    expect(effectiveTowerStats(t, game.state.towers, map).range).toBeCloseTo(r0 + 1.5, 5);
    expect(game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'precision' })).toBeNull();
    expect(effectiveTowerStats(t, game.state.towers, map).range).toBeGreaterThan(6);
  });
  it('élargit l’aura d’un relais', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    game.apply('strategist', { c: 'build', slotId: map.slots[0].id, type: 'relais' });
    const t = game.state.towers[0];
    const a0 = baseTowerStats(t).auraRadius;
    game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: 'portee' });
    expect(baseTowerStats(t).auraRadius).toBeCloseTo(a0 + 0.5, 5);
  });
});

describe('zones de tir et dépôt avancé', () => {
  it('le trait perçant touche tout ce qui est aligné, le cône ce qui est devant', () => {
    expect(onBeam(5, 0.6, 0, 10, 10, 13, 10.4)).toBe(true);
    expect(onBeam(5, 0.6, 0, 10, 10, 13, 11.5)).toBe(false);
    expect(onBeam(5, 0.6, 0, 10, 10, 7, 10)).toBe(false);
    expect(onBeam(5, 0.6, Math.PI / 2, 10, 10, 10, 13)).toBe(true);
    const cone = { shape: 'cone' as const, range: 5, minRange: 0, beamWidth: 0.6, coneHalf: 0.8 };
    expect(inShape(cone, 0, 10, 10, 12, 10.5)).toBe(true);
    expect(inShape(cone, 0, 10, 10, 10.5, 12)).toBe(false);
  });
  it('le canon à rails vise dans toutes les directions et transperce les ennemis alignés', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    const slot = map.slots[0];
    game.apply('strategist', { c: 'build', slotId: slot.id, type: 'baliste' });
    const t = game.state.towers[0];
    const mk = (id: number, x: number, y: number) => ({ ...JSON.parse(JSON.stringify(game.state.enemies[0] ?? {})), id, type: 'grunt', x, y, hp: 1000, maxHp: 1000, shield: 0, d: 0, pathIdx: 0, slowFor: 0, slowFactor: 0, dotFor: 0, dotDps: 0, attackCd: 99, halted: 0, spawnCd: 0 });
    // Trois ennemis alignés derrière la tour (à l'ouest), un à l'écart.
    game.state.enemies = [mk(901, slot.x - 2, slot.y), mk(902, slot.x - 3, slot.y + 0.2), mk(903, slot.x - 4, slot.y - 0.2), mk(904, slot.x, slot.y + 3)] as any;
    (t as any).cooldown = 0;
    t.targeting = 'strong';
    game.state.enemies[3].hp = 500;
    game.state.enemies[0].hp = 2000;
    (game as any).updateTowers(DT); // tir seul, sans déplacer les ennemis
    const hit = game.state.enemies.filter((e) => e.hp < (e.id === 901 ? 2000 : e.id === 904 ? 500 : 1000)).map((e) => e.id).sort();
    expect(hit).toEqual([901, 902, 903]);
    expect(t.facing).toBe(4);
  });
  it('une tour en ligne transperce tous les ennemis alignés et peut être réorientée', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    game.apply('strategist', { c: 'build', slotId: map.slots[0].id, type: 'baliste' });
    const t = game.state.towers[0];
    expect(game.apply('strategist', { c: 'rotate', towerId: t.id, facing: 9 })).toBeTruthy();
    expect(game.apply('strategist', { c: 'rotate', towerId: t.id, facing: 3 })).toBeNull();
    expect(t.facing).toBe(3);
  });
  it('le héros dépose au dépôt avancé sans retourner à la base', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    const slot = map.slots.slice().sort((a, b) => dist(b.x, b.y, map.base.x, map.base.y) - dist(a.x, a.y, map.base.x, map.base.y))[0];
    expect(game.apply('strategist', { c: 'build', slotId: slot.id, type: 'depot' })).toBeNull();
    const h = game.state.hero;
    h.carry = 40;
    h.x = slot.x + 3;
    h.y = slot.y;
    const before = game.state.scrap;
    game.apply('hero', { c: 'task', task: { kind: 'deliver' } });
    for (let i = 0; i < 400 && h.carry > 0; i++) game.step(DT);
    expect(h.carry).toBe(0);
    expect(game.state.scrap).toBeGreaterThanOrEqual(before + 40 - 1);
    expect(dist(h.x, h.y, map.base.x, map.base.y)).toBeGreaterThan(4);
  });
});

describe('économie de fin de vague et IA', () => {
  it('la prime de fin de vague augmente avec la vague et est versée', () => {
    expect(waveEndBonus(10)).toBeGreaterThan(waveEndBonus(1));
    expect(waveEndBonus(20)).toBeGreaterThan(waveEndBonus(10));
    const game = new Game(generateMap(4), 'normal');
    game.state.baseHp = 999;
    game.apply('strategist', { c: 'ready' });
    let got = 0;
    for (let i = 0; i < 20 * 600 && !got; i++) {
      game.step(DT);
      for (const e of game.drainEvents()) if (e.t === 'income') got = e.amount;
    }
    expect(got).toBe(waveEndBonus(1));
  });
  it('l’IA décharge au dépôt quand il est plus proche que la base', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 5000;
    const slot = map.slots.slice().sort((a, b) => dist(b.x, b.y, map.base.x, map.base.y) - dist(a.x, a.y, map.base.x, map.base.y))[0];
    game.apply('strategist', { c: 'build', slotId: slot.id, type: 'depot' });
    const h = game.state.hero;
    h.carry = 60;
    h.x = slot.x + 2;
    h.y = slot.y;
    expect(game.nearestDrop(h.x, h.y)).not.toBe(map.base);
    const task = decideHeroTask(game);
    expect(task?.kind).toBe('deliver');
  });
});

describe('reprise après perte du serveur', () => {
  it('une partie restaurée continue exactement comme l’originale', () => {
    const map = generateMap(7);
    const a = new Game(map);
    a.state.scrap = 2000;
    for (let i = 0; i < 4; i++) botStrategist(a);
    a.apply('strategist', { c: 'ready' });
    for (let i = 0; i < 20 * 30; i++) { botStrategist(a); a.step(DT); }
    const b = Game.restore(generateMap(7), JSON.parse(JSON.stringify(a.state)), JSON.parse(JSON.stringify(a.exportSim())));
    for (let i = 0; i < 20 * 30; i++) { a.step(DT); b.step(DT); }
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
  });
});

describe('IA et dépôt avancé sur la durée', () => {
  it('l’IA décharge au dépôt avancé proche des gisements plutôt qu’à la base', () => {
    const map = generateMap(4);
    const game = new Game(map);
    game.state.scrap = 2000;
    // Dépôt sur l'emplacement le plus proche d'un gisement éloigné de la base.
    const far = map.deposits.slice().sort((a, b) => dist(b.x, b.y, map.base.x, map.base.y) - dist(a.x, a.y, map.base.x, map.base.y))[0];
    const slot = map.slots.slice().sort((a, b) => dist(a.x, a.y, far.x, far.y) - dist(b.x, b.y, far.x, far.y))[0];
    expect(game.apply('strategist', { c: 'build', slotId: slot.id, type: 'depot' })).toBeNull();
    let atDepot = 0;
    let atBase = 0;
    let prev = 0;
    let nearBase = 0;
    game.state.phaseTimer = 1e9; // longue préparation : l'IA récolte tranquillement
    for (let i = 0; i < 20 * 240; i++) {
      // Le héros prend régulièrement de petits coups, comme en partie.
      if (i % 200 === 0) game.state.hero.hp = Math.min(game.state.hero.hp, 75);
      game.step(DT);
      const h = game.state.hero;
      if (prev > 0 && h.carry === 0) {
        if (dist(h.x, h.y, slot.x, slot.y) < dist(h.x, h.y, map.base.x, map.base.y)) atDepot++;
        else atBase++;
      }
      prev = game.state.hero.carry;
      if (dist(h.x, h.y, map.base.x, map.base.y) < 2) nearBase++;
    }
    expect(atDepot).toBeGreaterThan(0);
    expect(atDepot).toBeGreaterThanOrEqual(atBase);
  });
});

describe('bilan de partie', () => {
  it('compte dégâts, victimes, récolte et PV de la base par vague', () => {
    const game = run(2, 900);
    const st = game.state.stats;
    expect(st.kills).toBeGreaterThan(0);
    const total = Object.values(st.bySource).reduce((a, b) => a + b.kills, 0);
    expect(total).toBe(st.kills);
    expect(st.best).not.toBeNull();
    expect(st.towersBuilt).toBeGreaterThan(0);
    expect(st.spent).toBeGreaterThan(0);
    expect(st.baseHpByWave.length).toBeGreaterThan(0);
  });
});

describe('pièges', () => {
    const addEnemy = (game: Game, type: EnemyTypeId, d: number, hp?: number) => {
      const path = game.map.paths[0];
      const def = ENEMIES[type];
      const i = Math.min(path.length - 2, Math.floor(d));
      const e = {
        id: 9000 + game.state.enemies.length, type, pathIdx: 0, d, x: path[i].x, y: path[i].y,
        hp: hp ?? def.hp, maxHp: hp ?? def.hp, shield: def.shield, attack: def.attack, bounty: def.bounty,
        slowFor: 0, slowFactor: 0, dotFor: 0, dotDps: 0, atkCd: 0, spawnCd: def.heals?.every ?? def.spawnEvery ?? 0, halted: 0, dotSrc: 0,
      };
      game.state.enemies.push(e);
      return e;
    };
  const pathCell = (game: Game) => {
    const p = game.map.paths[0];
    for (let i = 3; i < p.length - 3; i++) if (game.trapCellOk(p[i].x, p[i].y)) return { ...p[i], i };
    throw new Error('aucune case');
  };
  it('le stratège pose, l’IA construit, la barricade arrête les ennemis', () => {
    const game = new Game(generateMap(5), 'normal');
    game.state.scrap = 1000;
    const c = pathCell(game);
    expect(game.apply('strategist', { c: 'trap', x: c.x, y: c.y, type: 'barricade' })).toBeNull();
    expect(game.apply('strategist', { c: 'trap', x: c.x, y: c.y, type: 'mine' })).toBeTruthy(); // case occupée
    const trap = game.state.traps[0];
    for (let i = 0; i < 20 * 60 && trap.built < 1; i++) game.step(DT);
    expect(trap.built).toBe(1);
    expect(trap.hp).toBe(trap.maxHp);
    // Un ennemi placé avant la barricade ne la dépasse pas tant qu'elle tient.
    const e = addEnemy(game, 'grunt', c.i - 2, 99999);
    game.state.phase = 'wave';
    for (let i = 0; i < 20 * 8; i++) game.step(DT);
    expect(e.d).toBeLessThan(c.i);
    expect(trap.hp).toBeLessThan(trap.maxHp);
  });
  it('la mine explose une fois puis doit être réarmée', () => {
    const game = new Game(generateMap(5), 'normal');
    game.state.scrap = 1000;
    const c = pathCell(game);
    game.apply('strategist', { c: 'trap', x: c.x, y: c.y, type: 'mine' });
    const trap = game.state.traps[0];
    trap.built = 1;
    trap.hp = 1;
    const e = addEnemy(game, 'grunt', c.i - 1, 40);
    game.state.phase = 'wave';
    for (let i = 0; i < 40 && trap.hp > 0; i++) game.step(DT);
    expect(trap.hp).toBe(0);
    expect(e.hp).toBeLessThanOrEqual(0);
    expect(game.state.stats.bySource.piege?.kills).toBe(1);
  });
});

describe('progression et campagne', () => {
  it('les talents changent le départ, les prix et le héros', () => {
    const base = new Game(generateMap(3), 'normal');
    const g = new Game(generateMap(3), 'normal', { perks: { tresor: 2, remparts: 1, ingenieur: 3, endurance: 3 }, heroPerks: { endurance: 2, bottes: 9 as number } });
    expect(g.state.scrap).toBe(base.state.scrap + 50);
    expect(g.state.baseHp).toBe(base.state.baseHp + 2);
    expect(g.state.perks.endurance).toBeUndefined(); // talent héros ignoré côté stratège
    expect(g.state.hero.hp).toBe(Math.round(100 * 1.24));
    expect(heroStats([], g.state.hero.perks).speed).toBeCloseTo(heroStats([]).speed * 1.18, 5); // rang plafonné à 3
    g.state.scrap = 1000;
    g.apply('strategist', { c: 'build', slotId: 0, type: 'canon' });
    expect(1000 - g.state.scrap).toBe(towerPrice('canon', { ingenieur: 3 }));
  });
  it('une mission se gagne en tenant le nombre de vagues demandé, avec ses contraintes', () => {
    const m = MISSIONS.find((q) => q.id === 'artisans')!;
    const g = new Game(generateMap(m.seed), 'normal', { mission: m.id });
    expect(g.state.difficulty).toBe(m.difficulty);
    g.state.scrap = 5000;
    expect(g.apply('strategist', { c: 'build', slotId: 0, type: 'laser' })).toBeTruthy();
    expect(g.apply('strategist', { c: 'build', slotId: 0, type: 'canon' })).toBeNull();
    g.state.wave = m.waves;
    g.state.phase = 'wave';
    g.state.enemies = [];
    (g as any).spawnQueue = [];
    g.step(DT);
    expect(g.state.won).toBe(true);
    expect(g.state.phase).toBe('over');
    expect(missionStars(true, g.state.baseHp, g.state.stats.baseHpStart)).toBe(3);
    expect(missionStars(true, 1, 15)).toBe(1);
  });
});

describe('directeur de menace', () => {
  it('monte quand rien n’approche, baisse quand la base encaisse, jamais sous le plancher', () => {
    const g = new Game(generateMap(3), 'difficile');
    const s = g.state;
    expect(s.threat).toBe(1);
    s.waveReach = 0.3;
    s.waveLeaked = 0;
    (g as any).adjustThreat();
    expect(s.threat).toBeCloseTo(THREAT.upEasy.difficile, 5);
    s.waveReach = 0.7;
    (g as any).adjustThreat();
    expect(s.threat).toBeCloseTo(THREAT.upEasy.difficile * 1.06, 5);
    s.waveLeaked = 4;
    (g as any).adjustThreat();
    expect(s.threat).toBeCloseTo(THREAT.upEasy.difficile * 1.06 * (1 - 0.14), 5);
    s.waveLeaked = 20;
    (g as any).adjustThreat();
    (g as any).adjustThreat();
    expect(s.threat).toBe(1);
    expect(s.stats.maxThreat).toBeGreaterThan(1.2);
  });
});

describe('IA : récolte', () => {
  it('mine aussi pendant une vague si le gisement est à l’écart des ennemis', () => {
    const g = new Game(generateMap(2), 'normal');
    g.state.phase = 'wave';
    g.state.enemies = [];
    g.state.phaseTimer = 0;
    expect(decideHeroTask(g)?.kind).toBe('harvest');
  });
  it('mine même quand le stratège lance les vagues sans attendre', () => {
    const g = new Game(generateMap(2), 'normal');
    g.state.phaseTimer = 2;
    expect(decideHeroTask(g)?.kind).toBe('harvest');
  });
});

describe('héros : combat et arbre étoffé', () => {
  const addEnemyAt = (game: Game, x: number, y: number) => {
    const def = ENEMIES.grunt;
    const e = { id: 9900, type: 'grunt' as EnemyTypeId, pathIdx: 0, d: 0, x, y, hp: 500, maxHp: 500, shield: 0, attack: def.attack, bounty: def.bounty, slowFor: 0, slowFactor: 0, dotFor: 0, dotDps: 0, atkCd: 99, spawnCd: 0, halted: 0, dotSrc: 0 };
    game.state.enemies.push(e);
    return e;
  };
  it('le blaster tire seul sur un ennemi proche, crédité au héros', () => {
    const g = new Game(generateMap(2), 'normal');
    const h = g.state.hero;
    const e = addEnemyAt(g, h.x + 1, h.y);
    g.state.phase = 'wave';
    (g as any).heroCombat(DT);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(g.state.stats.bySource.hero.damage).toBeGreaterThan(0);
  });
  it('le stratège achète les améliorations quand l’IA pilote, jusqu’au niveau 3', () => {
    const g = new Game(generateMap(2), 'normal');
    g.state.scrap = 2000;
    expect(g.apply('strategist', { c: 'heroUpgrade', nodeId: 'tireur' })).toBeNull();
    expect(g.apply('strategist', { c: 'heroUpgrade', nodeId: 'elite' })).toBeNull();
    expect(g.apply('strategist', { c: 'heroUpgrade', nodeId: 'canon-epaule' })).toBeNull();
    expect(heroStats(g.state.hero.upgrades).attackSplash).toBeGreaterThan(0);
    g.state.heroController = 'human';
    expect(g.apply('strategist', { c: 'heroUpgrade', nodeId: 'sprinteur' })).toBeTruthy();
  });
});

describe('volants, aperçu de vague et contrats', () => {
  const spawn = (game: Game, type: EnemyTypeId, extra = {}) => {
    (game as unknown as { spawn: (e: object) => void }).spawn({ type, pathIdx: 0, at: 0, hpMult: 1, ...extra });
    return game.state.enemies[game.state.enemies.length - 1];
  };
  /** Partie en vague 1, sans autre ennemi que ceux du test. */
  const arena = () => {
    const game = new Game(generateMap(3), 'normal');
    game.apply('strategist', { c: 'ready' });
    game.step(DT);
    (game as unknown as { spawnQueue: unknown[] }).spawnQueue = [];
    game.state.enemies = [];
    return game;
  };

  it('un volant va droit à la base et ignore barricades et mines', () => {
    const game = arena();
    const p = game.map.paths[0];
    const c = p[Math.floor(p.length / 2)];
    game.state.traps.push({ id: 900, type: 'mine', x: c.x, y: c.y, hp: 1, maxHp: 1, built: 1, invested: 10 } as never);
    const e = spawn(game, 'guepe', { hpMult: 1000 });
    const straight = dist(p[0].x, p[0].y, game.map.base.x, game.map.base.y);
    const hp = game.state.baseHp;
    let t = 0;
    while (game.state.enemies.includes(e) && t < 200) {
      const cross = (e.x - p[0].x) * (game.map.base.y - p[0].y) - (e.y - p[0].y) * (game.map.base.x - p[0].x);
      expect(Math.abs(cross)).toBeLessThan(1e-6 * straight * straight + 1e-6);
      game.step(DT);
      t += DT;
    }
    expect(game.state.baseHp).toBe(hp - ENEMIES.guepe.leak);
    // Un peu plus vite que sa vitesse de base : les retardataires d'une vague accélèrent.
    expect(t).toBeLessThanOrEqual(straight / ENEMIES.guepe.speed + 0.1);
    expect(t).toBeGreaterThan((straight / ENEMIES.guepe.speed) * 0.6);
    expect(game.state.traps[0].hp).toBe(1);
  });

  it('le canon de base ne tire pas sur un volant, la voie Rafale si', () => {
    const stats = (path: string[]) => baseTowerStats({ type: 'canon', path, rangeLevel: 0 } as never);
    expect(stats([]).hitsAir).toBe(false);
    expect(stats(['artillerie']).hitsAir).toBe(false);
    expect(stats(['rafale']).hitsAir).toBe(true);
    const game = arena();
    game.state.scrap = 9999;
    game.apply('strategist', { c: 'build', slotId: 0, type: 'canon' });
    const tower = game.state.towers[0];
    const e = spawn(game, 'guepe', { hpMult: 1000 });
    const hold = () => { e.x = tower.x + 1; e.y = tower.y; e.d = 0; e.lockedUntil = 1e9; };
    // placeOnPath replace l'ennemi : on déplace donc la tour à côté de l'entrée.
    hold();
    tower.x = game.map.paths[0][0].x + 1;
    tower.y = game.map.paths[0][0].y;
    tower.maxHpFactor = 1;
    for (let i = 0; i < 60; i++) game.step(DT);
    expect(e.hp).toBe(e.maxHp);
    tower.path = ['rafale'];
    for (let i = 0; i < 60; i++) game.step(DT);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('la vague annoncée est celle qui arrive', () => {
    const game = new Game(generateMap(5), 'difficile');
    const plan = game.state.nextWave!;
    expect(plan.wave).toBe(1);
    const total = plan.groups.reduce((n, g) => n + g.n, 0);
    game.apply('strategist', { c: 'ready' });
    game.step(DT);
    expect(game.state.enemies.length + game.state.toSpawn).toBe(total);
    expect(game.state.nextWave).toBeNull();
  });

  const toContract = () => {
    const game = new Game(generateMap(7), 'normal');
    game.state.wave = 1;
    (game as unknown as { planWave: (w: number) => void }).planWave(3);
    game.state.wave = 2;
    return game;
  };
  it('un contrat accepté durcit la vague et ne paie que sans fuite', () => {
    for (const leak of [0, 2]) {
      const game = toContract();
      const c = game.state.contract!;
      expect(c.accepted).toBe(false);
      expect(game.apply('strategist', { c: 'contract', accept: true })).toBeNull();
      const planned = game.state.nextWave!.groups.reduce((n, g) => n + g.n, 0);
      game.apply('strategist', { c: 'ready' });
      game.step(DT);
      expect(game.state.enemies.length + game.state.toSpawn).toBeGreaterThanOrEqual(planned);
      (game as unknown as { spawnQueue: unknown[] }).spawnQueue = [];
      game.state.enemies = [];
      game.state.waveLeaked = leak;
      game.drainEvents();
      game.step(DT);
      const ev = game.drainEvents().find((e) => e.t === 'contract');
      expect(ev).toEqual({ t: 'contract', won: leak === 0, reward: c.reward });
      expect(game.state.contract).toBeNull();
    }
  });
  it('un contrat refusé disparaît, et lancer en avance rapporte', () => {
    const game = toContract();
    const before = game.state.scrap;
    const wait = game.state.phaseTimer;
    game.apply('strategist', { c: 'ready' });
    expect(game.state.scrap).toBe(before + Math.floor(wait * 0.8));
    game.step(DT);
    expect(game.state.contract).toBeNull();
  });
  it('la vague annoncée et le contrat survivent à une restauration', () => {
    const game = toContract();
    game.apply('strategist', { c: 'contract', accept: true });
    const copy = Game.restore(game.map, JSON.parse(JSON.stringify(game.state)), JSON.parse(JSON.stringify(game.exportSim())));
    for (const g of [game, copy]) {
      g.apply('strategist', { c: 'ready' });
      for (let i = 0; i < 200; i++) g.step(DT);
    }
    expect(copy.state.enemies).toEqual(game.state.enemies);
  });
});

describe('meneur et cible prioritaire', () => {
  type Inner = { spawn: (e: object, at?: { d: number }) => void; spawnQueue: unknown[]; damageEnemy: (e: object, n: number, p: boolean) => void };
  const arena = () => {
    const game = new Game(generateMap(3), 'normal');
    game.apply('strategist', { c: 'ready' });
    game.step(DT);
    (game as unknown as Inner).spawnQueue = [];
    game.state.enemies = [];
    const add = (type: EnemyTypeId, d: number, extra = {}) => {
      (game as unknown as Inner).spawn({ type, pathIdx: 0, at: 0, hpMult: 50, ...extra }, { d });
      return game.state.enemies[game.state.enemies.length - 1];
    };
    return { game, add };
  };

  it('le meneur accélère les ennemis proches, et eux seuls', () => {
    const { game, add } = arena();
    add('grunt', 5, { leader: true });
    const close = add('grunt', 4);
    const far = add('grunt', 0);
    const [a, b] = [close.d, far.d];
    game.step(DT);
    expect((close.d - a) / (far.d - b)).toBeCloseTo(LEADER.haste, 5);
  });

  it('sa mort ralentit sa troupe et rapporte plus', () => {
    const { game, add } = arena();
    const boss = add('grunt', 5, { leader: true });
    const close = add('grunt', 4);
    expect(boss.bounty).toBe(Math.round(ENEMIES.grunt.bounty * LEADER.bounty));
    (game as unknown as Inner).damageEnemy(boss, 1e9, true);
    expect(close.slowFactor).toBe(LEADER.stagger);
    expect(close.slowFor).toBeCloseTo(LEADER.staggerFor);
    expect(close.hp).toBeCloseTo(close.maxHp * (1 - LEADER.shock));
    expect(game.drainEvents().some((e) => e.t === 'leader')).toBe(true);
  });

  it('les tours visent la cible désignée tant qu’elle est à portée, puis l’oublient', () => {
    const { game, add } = arena();
    game.state.scrap = 9999;
    const p = game.map.paths[0];
    const slot = game.map.slots.find((sl) => p.filter((q) => dist(q.x, q.y, sl.x, sl.y) < 3).length >= 4)!;
    game.apply('strategist', { c: 'build', slotId: slot.id, type: 'canon' });
    const near = p.map((q, i) => ({ i, d: dist(q.x, q.y, slot.x, slot.y) })).filter((q) => q.d < 2.8).map((q) => q.i);
    const front = add('grunt', near[near.length - 1] - 0.2);
    const back = add('grunt', near[0] + 0.2);
    expect(game.apply('strategist', { c: 'mark', enemyId: 123456 })).not.toBeNull();
    expect(game.apply('strategist', { c: 'mark', enemyId: back.id })).toBeNull();
    for (let i = 0; i < 25; i++) game.step(DT);
    expect(back.hp).toBeLessThan(back.maxHp);
    expect(front.hp).toBe(front.maxHp);
    (game as unknown as Inner).damageEnemy(back, 1e9, true);
    game.step(DT);
    expect(game.state.markedEnemy).toBeNull();
  });

  it('les meneurs sont annoncés dès la vague prévue, y compris dans l’escorte d’un boss', () => {
    expect([1, 3, 4, 10, 12, 30, 99].map(leaderCount)).toEqual([0, 1, 1, 2, 3, 4, 4]);
    const game = new Game(generateMap(5), 'normal');
    (game as unknown as { planWave: (w: number) => void }).planWave(6);
    expect(game.state.nextWave!.leaders).toBe(1);
  });
});

describe('protection du meneur, cible désignée et adaptation', () => {
  type Inner = { spawn: (e: object, at?: { d: number }) => void; spawnQueue: unknown[]; damageEnemy: (e: object, n: number, p: boolean) => void; planWave: (w: number) => void };
  const arena = () => {
    const game = new Game(generateMap(3), 'difficile');
    game.apply('strategist', { c: 'ready' });
    game.step(DT);
    const inner = game as unknown as Inner;
    inner.spawnQueue = [];
    game.state.enemies = [];
    const add = (type: EnemyTypeId, d: number, extra = {}) => {
      inner.spawn({ type, pathIdx: 0, at: 0, hpMult: 50, ...extra }, { d });
      return game.state.enemies[game.state.enemies.length - 1];
    };
    return { game, inner, add };
  };
  it('la troupe d’un meneur encaisse moins, la cible désignée encaisse plus', () => {
    const { game, inner, add } = arena();
    const lead = add('grunt', 5, { leader: true });
    const near = add('grunt', 4);
    const far = add('grunt', 0);
    game.state.markedEnemy = lead.id;
    for (const e of [lead, near, far]) inner.damageEnemy(e, 100, true);
    expect(near.maxHp - near.hp).toBeCloseTo(100 * (1 - LEADER.guard));
    expect(far.maxHp - far.hp).toBeCloseTo(100);
    expect(lead.maxHp - lead.hp).toBeCloseTo(100 * (1 + MARK_BONUS));
  });
  it('l’essaim envoie plus de volants à une défense qui ne vise pas le ciel, et prévient', () => {
    const flyers = (type: TowerTypeId) => {
      const { game, inner } = arena();
      game.state.scrap = 1e6;
      for (let i = 0; i < 6; i++) game.apply('strategist', { c: 'build', slotId: game.map.slots[i].id, type });
      let n = 0;
      let warned = false;
      for (let k = 0; k < 30; k++) {
        inner.planWave(9);
        for (const g of game.state.nextWave!.groups) if (ENEMIES[g.type].flies) n += g.n;
        warned ||= game.state.nextWave!.adapt === 'air';
      }
      return { n, warned };
    };
    const blind = flyers('canon');
    const ready = flyers('foudre');
    expect(blind.n).toBeGreaterThan(ready.n * 1.4);
    expect(blind.warned).toBe(true);
    expect(ready.warned).toBe(false);
  });
});

describe('départ, mini-boss, chaînes, fusion et attaques ultimes', () => {
  type Inner = { spawn: (e: object, at?: { d: number }) => void; spawnQueue: unknown[]; damageEnemy: (e: object, n: number, p: boolean) => void; planWave: (w: number) => void };
  const arena = () => {
    const game = new Game(generateMap(3), 'difficile');
    game.state.heroController = 'human';
    game.apply('strategist', { c: 'ready' });
    game.step(DT);
    const inner = game as unknown as Inner;
    inner.spawnQueue = [];
    game.state.enemies = [];
    game.state.scrap = 1e6;
    game.state.baseHp = 999;
    const add = (type: EnemyTypeId, d: number, extra = {}) => {
      inner.spawn({ type, pathIdx: 0, at: 0, hpMult: 50, ...extra }, { d });
      return game.state.enemies[game.state.enemies.length - 1];
    };
    return { game, inner, add };
  };

  it('la tourelle offerte ne coûte rien et abat un ennemi en moins de dix secondes de jeu', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const game = new Game(generateMap(seed), 'difficile');
      const scrap = game.state.scrap;
      game.giveStarter();
      expect(game.state.towers.length).toBe(1);
      expect(game.state.scrap).toBe(scrap);
      expect(game.state.stats.towersBuilt).toBe(0);
      while (!game.state.stats.kills && game.state.time < 60) game.step(DT);
      expect(game.state.time).toBeLessThan(20);
    }
  });

  it('un mini-boss mène les vagues 5, 15, 25, et charge quand il est blessé', () => {
    expect([1, 5, 10, 15, 20].map((w) => [isBossWave(w), hasBoss(w)])).toEqual([[false, false], [false, true], [true, true], [false, true], [true, true]]);
    const { game, inner, add } = arena();
    inner.planWave(5);
    expect(game.state.nextWave!.groups[0]).toEqual({ type: 'belier', n: 1 });
    const ram = add('belier', 3);
    ram.slowFactor = 0.9;
    ram.slowFor = 99;
    const slow = ram.d;
    game.step(DT);
    const crawl = ram.d - slow;
    ram.hp = ram.maxHp * 0.6;
    const from = ram.d;
    game.step(DT);
    expect(ram.d - from).toBeGreaterThan(crawl * 10);
    for (let i = 0; i < 60; i++) game.step(DT);
    expect(ram.charge).toBeLessThanOrEqual(0);
    expect(ram.charged).toBe(1);
  });

  it('les éliminations en chaîne paient à chaque palier et retombent à zéro', () => {
    const { game, inner, add } = arena();
    const all = Array.from({ length: 8 }, () => add('grunt', 5));
    for (const e of all) e.bounty = 0;
    const before = game.state.scrap;
    for (const e of all) inner.damageEnemy(e, 1e9, true);
    expect(game.state.chain.n).toBe(8);
    expect(game.state.scrap).toBe(before + CHAIN.tiers[0].bonus);
    add('brute', 0);
    for (let i = 0; i < 40; i++) game.step(DT);
    expect(game.state.chain.n).toBe(0);
    expect(game.state.stats.bestChain).toBe(8);
  });

  it('la fusion garde les deux armes sur un seul emplacement', () => {
    const { game, add } = arena();
    const p = game.map.paths[0];
    const near = game.map.slots.filter((sl) => p.some((q) => dist(q.x, q.y, sl.x, sl.y) < 1.5)).slice(0, 3);
    const types: TowerTypeId[] = ['canon', 'foudre', 'relais'];
    near.forEach((sl, i) => expect(game.apply('strategist', { c: 'build', slotId: sl.id, type: types[i] })).toBeNull());
    const [a, b, relay] = game.state.towers;
    game.apply('strategist', { c: 'upgrade', towerId: b.id, nodeId: 'arc-long' });
    expect(game.apply('strategist', { c: 'fuse', towerId: a.id, fromId: a.id })).not.toBeNull();
    expect(game.apply('strategist', { c: 'fuse', towerId: a.id, fromId: relay.id })).not.toBeNull();
    const alone = effectiveTowerStats(a, [a], game.map).damage;
    expect(game.apply('strategist', { c: 'fuse', towerId: a.id, fromId: b.id })).toBeNull();
    expect(game.state.towers.map((t) => t.id)).toEqual([a.id, relay.id]);
    expect(a.second).toMatchObject({ type: 'foudre', path: ['arc-long'] });
    expect(effectiveTowerStats(a, [a], game.map).damage).toBeCloseTo(alone * FUSION.power);
    expect(game.apply('strategist', { c: 'fuse', towerId: a.id, fromId: relay.id })).not.toBeNull();
    const i = p.findIndex((q) => dist(q.x, q.y, a.x, a.y) < 1.5);
    add('brute', i).lockedUntil = 1e9;
    game.drainEvents();
    for (let k = 0; k < 60; k++) game.step(DT);
    const shots = game.drainEvents().filter((e) => e.t === 'shot');
    expect(new Set(shots.map((e) => e.t === 'shot' && e.kind))).toEqual(new Set(['canon', 'foudre']));
  });

  it('chaque tour qui tire a une attaque ultime à sa dernière évolution', () => {
    for (const type of ['canon', 'givre', 'baliste', 'foudre', 'laser'] as TowerTypeId[]) {
      const { game, add } = arena();
      const p = game.map.paths[0];
      const slot = game.map.slots.find((sl) => p.some((q) => dist(q.x, q.y, sl.x, sl.y) < 1.5))!;
      game.apply('strategist', { c: 'build', slotId: slot.id, type });
      const t = game.state.towers[0];
      for (let k = 0; k < 3; k++) game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: availableUpgrades(t)[0].id });
      expect(t.path.length).toBe(3);
      const i = p.findIndex((q) => dist(q.x, q.y, t.x, t.y) < 1.5);
      const foes = [0, 0.2, 0.4].map((o) => add('brute', i + o));
      game.drainEvents();
      game.step(DT);
      const ev = game.drainEvents().find((e) => e.t === 'ultimate');
      expect(ev, type).toBeTruthy();
      expect(foes.some((e) => e.hp < e.maxHp)).toBe(true);
      expect(t.ult).toBeLessThan(1);
    }
  });
});
