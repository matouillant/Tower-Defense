import { Game, GAME_CONFIG, TOWERS, availableUpgrades, dist, type GameMap, type GameState, type TowerTypeId } from '@td/shared';

/** Bataille de démonstration derrière le menu : une vraie partie, jouée sur place par un petit automate, sans fin et sans enjeu. */
export function startDemo(map: GameMap, show: (s: GameState) => void): () => void {
  let game = setup(map);
  const step = 1 / GAME_CONFIG.tickRate;
  let last = performance.now();
  let pending = 0;
  const timer = window.setInterval(() => {
    const now = performance.now();
    pending = Math.min(0.4, pending + (now - last) / 1000);
    last = now;
    while (pending >= step) {
      game.step(step);
      pending -= step;
    }
    const s = game.state;
    if (s.phase === 'over' || s.wave > 9) game = setup(map);
    else if (s.phase !== 'wave') game.apply('strategist', { c: 'ready' });
    game.drainEvents().length = 0;
    show(structuredClone(game.state));
  }, 100);
  return () => clearInterval(timer);
}

function setup(map: GameMap): Game {
  const game = new Game(map, 'normal');
  const s = game.state;
  s.scrap = 1e5;
  const road = map.paths[0];
  const at = [0.25, 0.4, 0.5, 0.6, 0.7, 0.8].map((f) => road[Math.floor(road.length * f)]);
  const types: TowerTypeId[] = ['canon', 'foudre', 'givre', 'baliste', 'laser', 'foudre', 'canon', 'relais'];
  types.forEach((type, i) => {
    const p = at[i % at.length];
    const used = new Set(s.towers.map((t) => t.slotId));
    const slot = map.slots.filter((q) => !used.has(q.id)).sort((a, b) => dist(a.x, a.y, p.x, p.y) - dist(b.x, b.y, p.x, p.y))[0];
    if (!slot || !TOWERS[type]) return;
    game.apply('strategist', { c: 'build', slotId: slot.id, type });
    const t = s.towers[s.towers.length - 1];
    for (let k = 0; k <= i % 3; k++) {
      const n = availableUpgrades(t);
      if (n.length) game.apply('strategist', { c: 'upgrade', towerId: t.id, nodeId: n[(i + k) % n.length].id });
    }
  });
  s.scrap = 300;
  s.wave = 5;
  s.baseHp = s.stats.baseHpStart = 99;
  // On entre dans la bataille quand elle a déjà commencé.
  game.apply('strategist', { c: 'ready' });
  for (let i = 0; i < 20 * 8; i++) game.step(1 / GAME_CONFIG.tickRate);
  game.drainEvents();
  return game;
}
