import { describe, expect, it } from 'vitest';
import { Game, generateMap, effectiveTowerStats, towerMaxHp, MODULES, SKILLS, TowerTypeId, ModuleId } from '../src';

const dt = 0.05;
function setup(...types: TowerTypeId[]) {
  const g = new Game(generateMap(42));
  g.state.heroController = 'human';
  g.state.scrap = 5000;
  types.forEach((type, slotId) => expect(g.apply('strategist', { c: 'build', type, slotId })).toBeNull());
  return g;
}

function finish(g: Game, wave: number) {
  g.state.phase = 'wave';
  g.state.wave = wave;
  g.step(dt);
  return g.state.rewardChoices;
}

function enemy(g: Game) {
  g['spawn']({ type: 'grunt', hpMult: 20, pathIdx: 0, at: 0 });
  return g.state.enemies[g.state.enemies.length - 1];
}

describe('Modules du Dôme', () => {
  it('propose trois options toutes les deux vagues sans dupliquer les modules', () => {
    const g = setup();
    expect(finish(g, 3)).toBeNull();
    for (let wave = 2; wave <= 20; wave += 2) {
      const offer = finish(g, wave)!;
      expect(new Set(offer).size).toBe(3);
      expect(g.apply('hero', { c: 'reward', id: offer[0] })).toBeTruthy();
      expect(g.apply('strategist', { c: 'reward', id: offer[0] })).toBeNull();
      expect(g.apply('strategist', { c: 'reward', id: offer[0] })).toBeTruthy();
    }
    expect(new Set(g.state.modules).size).toBe(Object.keys(MODULES).length);
  });

  it('reprend le tirage après sauvegarde et attribue la première carte à expiration', () => {
    const g = setup();
    const [first] = finish(g, 6)!;
    const restored = Game.restore(g.map, structuredClone(g.state), g.exportSim());
    restored.state.phaseTimer = dt;
    restored.step(dt);
    expect(restored.state.modules).toEqual([first]);
    expect(restored.state.rewardChoices).toBeNull();
  });

  it('sauve le Dôme une seule fois', () => {
    const g = setup();
    g.state.modules.push('shield');
    g.state.baseHp = 1;
    for (const phase of ['prep', 'over']) {
      enemy(g).d = g.map.paths[0].length;
      g.step(dt);
      expect(g.state.phase).toBe(phase);
    }
  });

  it('cumule les rebonds du module et un seul bonus de relais fonctionnel', () => {
    const g = setup('foudre', 'relais', 'relais');
    const [t, a, b] = g.state.towers;
    Object.assign(a, { x: t.x + 1, y: t.y });
    Object.assign(b, { x: t.x - 1, y: t.y });
    const chain = () => effectiveTowerStats(t, g.state.towers, g.map, ['arc']).chain;
    expect(chain()).toBe(5);
    a.hp = 0;
    b.disabledFor = 3;
    expect(chain()).toBe(4);
  });

  it('déclenche les éclats sur les voisins et consomme la marque du laser', () => {
    const g = setup('givre', 'laser', 'canon');
    const e = enemy(g), near = enemy(g);
    near.x += 0.2;
    e.d = 1;
    for (const t of g.state.towers) Object.assign(t, { x: e.x + 1, y: e.y });
    g['updateTowers'](dt);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(e.markedUntil).toBe(0);
    expect(g.drainEvents().filter(ev => ev.t === 'combo')).toHaveLength(2);
  });

  it('augmente les dégâts sur cible givrée et les primes', () => {
    const g = setup();
    g.state.modules.push('zero', 'scrap');
    const e = enemy(g);
    e.frozenUntil = 2;
    e.bounty = 100;
    g['damageEnemy'](e, 10, true);
    expect(e.maxHp - e.hp).toBe(13);
    g['damageEnemy'](e, e.hp, true);
    expect(g.state.scrap + g.state.pickups[0].value).toBe(5120);
  });
});

describe('Boulon', () => {
  it('IEM locale, sans coût à vide et sans deuxième activation immédiate', () => {
    const g = setup();
    const emp = () => g.apply('hero', { c: 'skill', id: 'emp' });
    expect(emp()).toBeTruthy();
    const e = enemy(g);
    Object.assign(g.state.hero, { x: e.x, y: e.y });
    expect(emp()).toBeNull();
    expect(emp()).toBeTruthy();
    for (let i = 0; i < 40; i++) g.step(dt);
    expect(e.d).toBe(0);
    g.step(dt);
    expect(e.d).toBeGreaterThan(0);
  });

  it('le drone cible la tour blessée, sans ressusciter une épave', () => {
    const g = setup('canon', 'canon');
    const [a,b] = g.state.towers;
    Object.assign(g.state.hero, { x: a.x, y: a.y });
    a.hp -= 20;
    b.hp = 0;
    g.state.modules.push('nano');
    expect(g.apply('hero', { c: 'skill', id: 'drone' })).toBeNull();
    g.step(dt);
    expect(a.hp).toBeCloseTo(towerMaxHp(a) - 20 + 13 * dt);
    expect(b.hp).toBe(0);
    expect(g.state.droneTarget).toBe(a.id);
    expect(g.state.skills.drone).toBeCloseTo(SKILLS.drone.cooldown - dt);
  });

  it('le dash et le turbo accélèrent un trajet réel', () => {
    function distance(dash: boolean, modules: ModuleId[]) {
      const g = setup();
      g.state.modules = modules;
      const h = g.state.hero;
      const {x,y} = h;
      g.setHeroTask({kind:'move', x:g.map.spawns[0].x, y:g.map.spawns[0].y});
      if (dash) expect(g.apply('hero', { c: 'skill', id: 'dash' })).toBeNull();
      g.step(dt);
      return Math.hypot(h.x-x,h.y-y);
    }
    const base = distance(false, []);
    expect(base).toBeGreaterThan(0);
    expect(distance(true, ['turbo'])).toBeCloseTo(base * 3 * 1.35);
  });
});
