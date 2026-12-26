/**
 * Fabrique les planches d'animation des unités (8 images, 4 colonnes × 2 lignes) à partir des dessins SVG de client/src/art.
 * Usage : node tools/art/animate.mjs   → écrit client/src/art/anim/*.svg
 * Le dessin source reste l'icône des menus. L'ombre qu'il contient est retirée : le jeu la dessine au sol, sans rotation.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ART = join(dirname(fileURLToPath(import.meta.url)), '../../client/src/art');
const N = 8;
const INK = '#0d1220';
const r1 = (v) => Math.round(v * 10) / 10;

/** Remplace, en exigeant que le motif existe : un dessin source modifié ne casse pas l'animation en silence. */
const swap = (s, re, to) => {
  if (!(typeof re === 'string' ? s.includes(re) : re.test(s))) throw new Error(`Motif introuvable : ${re}`);
  return s.replace(re, to);
};
/** Trait encré : contour sombre, couleur, reflet. */
const inked = (d, color, w, ink = w + 4) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${ink}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

/**
 * Pattes articulées : hanches [x, y] côté haut, symétriques par rapport à l'axe `c`. Une patte sur deux est en opposition.
 * `reach` : longueur vers l'extérieur, `swing` : amplitude avant/arrière.
 */
function legs(p, { hips, c, reach, swing, color, w, foot = 0, footColor = color }) {
  let d = '';
  let feet = '';
  hips.forEach(([hx, hy], i) => {
    for (const side of [-1, 1]) {
      const ph = p + ((i % 2 === 0) === (side > 0) ? 0 : Math.PI);
      const fwd = Math.sin(ph) * swing;
      const lift = Math.max(0, Math.cos(ph)) * reach * 0.16; // la patte se replie quand elle revient vers l'avant
      const y0 = c + side * (c - hy);
      const kx = hx - reach * 0.12 + fwd * 0.55, ky = y0 + side * (reach * 0.62 - lift * 0.3);
      const fx = hx - reach * 0.3 + fwd, fy = y0 + side * (reach - lift);
      d += `M${r1(hx)} ${r1(y0)} ${r1(kx)} ${r1(ky)} ${r1(fx)} ${r1(fy)}`;
      if (foot) feet += `<circle cx="${r1(fx)}" cy="${r1(fy)}" r="${foot}" fill="${footColor}" stroke="${INK}" stroke-width="${r1(w * 0.45)}"/>`;
    }
  });
  return inked(d, color, w) + feet;
}
/** Patins de chenille qui défilent. */
const tread = (i, { x0, x1, gap, rows, h, w = 2.4 }) => {
  let d = '';
  for (let x = x0 + ((i / N) * gap); x < x1; x += gap) for (const y of rows) d += `M${r1(x)} ${y}v${h}`;
  return `<path d="${d}" stroke="${INK}" stroke-width="${w}"/>`;
};
/** Place un morceau juste après le premier repère (donc sous le reste du corps). */
const under = (s, piece) => piece + s;

const LEG_PATHS = /<path d="M\d+ \d+ \d+ \d+ \d+ \d+M[^"]*" fill="none"[^>]*\/>/g;

const UNITS = {
  grunt: (s, p) => under(s.replace(LEG_PATHS, ''), legs(p, { hips: [[34, 36], [48, 33], [62, 36]], c: 48, reach: 23, swing: 8, color: '#8a4be0', w: 3.6 })),
  bouclier: (s, p) => under(s.replace(LEG_PATHS, ''), legs(p, { hips: [[34, 34], [47, 31], [60, 34]], c: 48, reach: 21, swing: 7, color: '#4db524', w: 3.8 })),
  artilleur: (s, p) => under(s, legs(p, { hips: [[36, 32], [58, 32]], c: 48, reach: 20, swing: 7, color: '#c76a1c', w: 5, foot: 4, footColor: '#1d2438' })),
  sapeur: (s, p, i) => {
    const on = i % 4 < 2;
    s = swap(s, /<circle cx="22" cy="48" r="8" fill="#ff3b2e"/, `${on ? '<circle cx="22" cy="48" r="14" fill="#ff3b2e" opacity=".45"/>' : ''}<circle cx="22" cy="48" r="8" fill="${on ? '#ff6a4d' : '#7a1a16'}"`);
    return under(s, legs(p, { hips: [[42, 34], [58, 34]], c: 48, reach: 20, swing: 10, color: '#d6362a', w: 4.2 }));
  },
  runner: (s, p) => {
    const k = 1 + 0.35 * Math.sin(p * 2);
    s = swap(s, '<ellipse cx="14" cy="48" rx="14" ry="9" fill="url(#f)"/>', `<ellipse cx="${r1(16 - 4 * k)}" cy="48" rx="${r1(14 * k)}" ry="${r1(9.5 - k)}" fill="url(#f)"/><ellipse cx="16" cy="48" rx="${r1(7 * k)}" ry="4" fill="#fff"/>`);
    const a = r1(Math.sin(p) * 7);
    return swap(s, /<path d="M30 30 10 20l8 18zM30 66 10 76l8-18z"([^>]*)\/>/, `<path d="M30 30 10 20l8 18z"$1 transform="rotate(${a} 28 34)"/><path d="M30 66 10 76l8-18z"$1 transform="rotate(${-a} 28 62)"/>`);
  },
  essaim: (s, p) => {
    const k = 0.55 + 0.45 * Math.cos(p * 2), a = r1(25 + 16 * Math.sin(p * 2));
    s = swap(s, 'rx="17" ry="9" fill="#e6ffb3" opacity=".7" stroke="#0d1220" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" transform="rotate(-25 36 26)"', `rx="18" ry="${r1(4 + 7 * k)}" fill="#e6ffb3" opacity=".7" stroke="${INK}" stroke-width="2" transform="rotate(${-a} 36 26)"`);
    return swap(s, 'rx="17" ry="9" fill="#e6ffb3" opacity=".7" stroke="#0d1220" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" transform="rotate(25 36 70)"', `rx="18" ry="${r1(4 + 7 * k)}" fill="#e6ffb3" opacity=".7" stroke="${INK}" stroke-width="2" transform="rotate(${a} 36 70)"`);
  },
  brute: (s, _p, i) => swap(s, /<path d="M22 12v14[^>]*\/>/, tread(i, { x0: 15, x1: 73, gap: 12, rows: [12, 70], h: 14 })),
  blinde: (s, _p, i) => swap(s, /<path d="M20 10v16[^>]*\/>/, tread(i, { x0: 12, x1: 73, gap: 12, rows: [10, 70], h: 16 })),
  soigneur: (s, p, i) => {
    s = swap(s, 'stroke-dasharray="4 7"', `stroke-dasharray="4 7" stroke-dashoffset="${r1((-11 * i) / N)}"`);
    // Trois orbes de soin en orbite, sur un tiers de tour par cycle : la boucle est invisible.
    s = s.replace(/<circle cx="(78|82|70)" cy="(30|52|70)" r="\d" fill="url\(#o\)"[^>]*\/>/g, '');
    let orbs = '';
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + p / 3;
      orbs += `<circle cx="${r1(48 + 38 * Math.cos(a))}" cy="${r1(48 + 38 * Math.sin(a))}" r="6" fill="url(#o)" stroke="${INK}" stroke-width="2.2"/>`;
    }
    return s + orbs;
  },
  golem: (s, p) => {
    const f = Math.sin(p) * 7;
    s = swap(s, /<path d="M44 52 22 34 36 24 58 38zM44 144 22 162 36 172 58 158z"([^>]*)\/>/, `<path d="M44 52 22 34 36 24 58 38z"$1 transform="translate(${r1(f)} 0)"/><path d="M44 144 22 162 36 172 58 158z"$1 transform="translate(${r1(-f)} 0)"/>`);
    s = s.replace(/stroke="#fff2c8" stroke-width="2"/, `stroke="#fff2c8" stroke-width="${r1(2.4 + 1.4 * Math.sin(p))}"`);
    // Poings de roche qui avancent à tour de rôle.
    s = s.replace(/<circle cx="168" cy="(70|126)" r="(22|9)"/g, (_m, cy, r) => `<circle cx="${r1(160 + (cy === '70' ? -f : f))}" cy="${cy}" r="${r}"`);
    return s;
  },
  colosse: (s, p) => under(s.replace(/<path d="M60 96 30 40[^>]*\/>/g, ''), legs(p, { hips: [[56, 62], [92, 54], [132, 60]], c: 96, reach: 39, swing: 13, color: '#c9342a', w: 9, foot: 7, footColor: '#6e0f0a' })),
  sentinelle: (s, p) => under(
    s.replace(/<path d="M62 70 30 30[^>]*\/>/g, '').replace(/<circle cx="(14|82)" cy="\d+" r="8" fill="#2a2f66"[^>]*\/>/g, ''),
    legs(p, { hips: [[52, 60], [112, 58]], c: 98, reach: 39, swing: 13, color: '#6d73dd', w: 9, foot: 9, footColor: '#2a2f66' })),
  reine: (s, p) => {
    const k = 0.5 + 0.5 * Math.cos(p * 2), a = 24 + 12 * Math.sin(p * 2);
    s = swap(s, 'ry="22" transform="rotate(-24 74 42)"', `ry="${r1(12 + 13 * k)}" transform="rotate(${r1(-a)} 74 42)"`);
    return swap(s, 'ry="22" transform="rotate(24 74 150)"', `ry="${r1(12 + 13 * k)}" transform="rotate(${r1(a)} 74 150)"`);
  },
  guepe: (s, p) => {
    const k = 0.5 + 0.5 * Math.cos(p * 2), a = 24 + 16 * Math.sin(p * 2);
    s = swap(s, 'rx="11" ry="22" transform="rotate(-24 42 24)"', `rx="${r1(6 + 7 * k)}" ry="22" transform="rotate(${r1(-a)} 46 36)"`);
    return swap(s, 'rx="11" ry="22" transform="rotate(24 42 72)"', `rx="${r1(6 + 7 * k)}" ry="22" transform="rotate(${r1(a)} 46 60)"`);
  },
  belier: (s, _p, i) => swap(s, /<path d="M34 24v26[^>]*\/>/, tread(i, { x0: 24, x1: 130, gap: 22, rows: [24, 142], h: 26, w: 5 })),
  frelon: (s, _p, i) => {
    const a = (90 * i * 3) / N; // trois quarts de tour par cycle : la croix à quatre pales boucle sans saut
    return swap(s, /<path d="M24 16h28M38 2v28M24 80h28M38 66v28"([^>]*)\/>/, `<path d="M24 16h28M38 2v28"$1 transform="rotate(${r1(a)} 38 16)"/><path d="M24 80h28M38 66v28"$1 transform="rotate(${r1(-a)} 38 80)"/>`);
  },
  hero: (s, _p, i) => heroTracks(s, i),
  hero_2: (s, _p, i) => heroTracks(s, i),
  hero_3: (s, _p, i) => heroTracks(s, i),
};
function heroTracks(s, i) {
  return swap(s, /<path d="M30 12v13[^>]*\/>/, tread(i, { x0: 22, x1: 65, gap: 11, rows: [12, 71], h: 13, w: 2.5 }));
}

mkdirSync(join(ART, 'anim'), { recursive: true });
for (const [name, animate] of Object.entries(UNITS)) {
  const src = readFileSync(join(ART, `${name}.svg`), 'utf8');
  const size = Number(/viewBox="0 0 (\d+)/.exec(src)[1]);
  const defs = /<defs>[\s\S]*<\/defs>/.exec(src)[0];
  // Corps du dessin, sans l'ombre portée (premier disque noir translucide).
  const body = src.replace(/^[\s\S]*<\/defs>/, '').replace(/<\/svg>\s*$/, '').replace(/<circle [^>]*fill="#000"[^>]*\/>/, '').trim();
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="512" viewBox="0 0 ${size * 4} ${size * 2}">${defs}`;
  for (let i = 0; i < N; i++) {
    out += `<svg x="${(i % 4) * size}" y="${Math.floor(i / 4) * size}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${animate(body, (i / N) * Math.PI * 2, i)}</svg>`;
  }
  writeFileSync(join(ART, 'anim', `${name}.svg`), out.replace(/\n/g, '') + '</svg>\n');
}
console.log(`${Object.keys(UNITS).length} planches écrites.`);
