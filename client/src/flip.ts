import type { GameEvent, GameMap, GameState } from '@td/shared';

/**
 * Carte dressée : sur un écran plus haut que large, on échange les axes x et y de tout ce qui s'affiche.
 * La carte de 24 × 16 cases devient 16 × 24 et tient entière sur un téléphone tenu debout.
 * La simulation n'en sait rien : la conversion se fait à l'entrée de la scène, et les appuis sont reconvertis à la sortie.
 */
const at = <T extends { x: number; y: number }>(o: T): T => ({ ...o, x: o.y, y: o.x });

export function flipMap(m: GameMap): GameMap {
  const cell = (i: number) => (i % m.width) * m.height + Math.floor(i / m.width);
  const terrain = new Array(m.terrain.length) as GameMap['terrain'];
  m.terrain.forEach((t, i) => (terrain[cell(i)] = t));
  return {
    ...m,
    width: m.height,
    height: m.width,
    terrain,
    mud: m.mud.map(cell),
    paths: m.paths.map((p) => p.map(at)),
    slots: m.slots.map(at),
    deposits: m.deposits.map(at),
    prospectZones: m.prospectZones.map(at),
    spawns: m.spawns.map(at),
    base: at(m.base),
  };
}

export function flipState(s: GameState): GameState {
  const task = s.hero.task;
  return {
    ...s,
    // Orientation en huitièmes de tour : le symétrique par rapport à la diagonale est 90° − angle.
    towers: s.towers.map((t) => ({ ...at(t), facing: (10 - t.facing) % 8, ...(t.second ? { second: { ...t.second, facing: (10 - t.second.facing) % 8 } } : {}) })),
    enemies: s.enemies.map(at),
    pickups: s.pickups.map(at),
    traps: (s.traps ?? []).map(at),
    hero: { ...at(s.hero), task: task.kind === 'move' ? at(task) : task },
  };
}

export function flipEvent(e: GameEvent): GameEvent {
  if (e.t === 'shot') {
    const chain = e.chain?.map((_, i, a) => a[i % 2 ? i - 1 : i + 1]);
    return { ...e, fx: e.fy, fy: e.fx, tx: e.ty, ty: e.tx, ...(chain ? { chain } : {}) };
  }
  if (e.t === 'ultimate') return { ...at(e), angle: Math.PI / 2 - e.angle, hits: e.hits.map((_, i, a) => a[i % 2 ? i - 1 : i + 1]) };
  return 'x' in e ? at(e) : e;
}
