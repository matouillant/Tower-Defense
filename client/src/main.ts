import { CONTRACTS, earlyLaunchBonus,
  Command,
  ENEMIES,
  GAME_CONFIG as G,
  GameEvent,
  GameMap,
  GameState,
  HERO_NODES,
  HeroStats,
  MISSIONS,
  MissionId,
  TALENTS,
  TalentId,
  missionById,
  rank,
  towerPrice,
  trapPrice,
  TRAPS,
  TRAP_CONFIG,
  TrapState,
  TrapTypeId,
  DIFFICULTIES,
  Difficulty,
  SimSave,
  RANGE_UPGRADE,
  rangeUpgradeCost,
  LobbyState,
  SKILLS, SkillId, MODULES, synergyLinks, SYNERGIES,
  REWARDS,
  SPEEDS,
  Role,
  ServerMessage,
  TOWERS,
  TowerDef,
  TowerState,
  TowerStats,
  UpgradeNode,
  TowerTypeId,
  availableHeroUpgrades,
  availableUpgrades,
  baseTowerStats,
  effectiveTowerStats,
  heroStats,
  isBossWave,
  normalizeCode,
  repairCost,
  reviveCost,
  salvageValue,
  towerMaxHp,
} from '@td/shared';
import '@fontsource/exo-2/500.css';
import '@fontsource/exo-2/600.css';
import '@fontsource/exo-2/800.css';
import { ART, towerIcon } from './art';
import { Net, loadSession, saveSession } from './net';
import { audio } from './audio';
import { award, buyTalent, missionUnlocked, nextCost, profile, resetTalents } from './profile';
import { saveFxQuality } from './effects';
import { ICON, type IconId } from './icons';
import { GameScene, type Insets, Tap, createGame } from './scene';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ROLE_NAME: Record<Role, string> = { strategist: 'Stratège', hero: 'Héros' };
const PHASE_NAME = { prep: 'Préparation', wave: 'Vague en cours', inter: 'Pause', over: 'Terminé' };

const net = new Net();
let lobby: LobbyState | null = null;
let role: Role | null = null;
let map: GameMap | null = null;
let state: GameState | null = null;
let scene: GameScene | null = null;
let online = true;
/** Ce que montre le panneau contextuel. */
let panel: { kind: 'tower'; id: number } | { kind: 'slot'; id: number } | { kind: 'deposit'; id: number } | { kind: 'trap'; id: number } | { kind: 'path'; x: number; y: number } | { kind: 'heroTree' } | { kind: 'menu' } | { kind: 'wave' } | null = null;
/** Tour en cours de déplacement : le prochain emplacement libre touché la reçoit. */
let movingTower: number | null = null;
let aiPanelOpen = false;
/** Arbre d'amélioration affiché en grand : le type de tour, et la tour concernée (pour montrer sa voie). */
let treeView: { type: TowerTypeId; towerId?: number } | null = null;
/** Action sensible en attente d'une seconde pression pour être confirmée (quitter, relancer). */
let confirming: { act: string; at: number } | null = null;

/** Mêmes conditions que dans game.css : commandes sur les côtés (téléphone couché), panneau en bas (téléphone debout). */
const RAILS = matchMedia('(orientation: landscape) and (max-height: 520px)');
const BOTTOM_SHEET = matchMedia('(max-width: 700px)');

const speedLabel = (v: number) => `x${String(v).replace('.', ',')}`;

const cmd = (c: Command) => {
  net.send({ m: 'cmd', cmd: c });
  if (c.c === 'build') audio.play('build');
  else if (c.c === 'upgrade' || c.c === 'heroUpgrade') audio.play('upgrade');
  else if (c.c === 'sell') audio.play('sell');
};

// ---------------------------------------------------------------- plein écran
const anyDoc = document as Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> };
const anyRoot = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
/** Le plein écran existe sur ordinateur, tablette et Android ; pas sur iPhone (Safari), où l'on installe le jeu sur l'écran d'accueil. */
const canFullscreen = !!(document.fullscreenEnabled || anyDoc.webkitFullscreenEnabled);
const isFullscreen = () => !!(document.fullscreenElement || anyDoc.webkitFullscreenElement);
const isStandalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
const FS_KEY = 'td:fullscreen';
const remember = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* stockage indisponible : le réglage ne vaut que pour cette fois */
  }
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
/** Le passage en plein écran peut faire perdre le focus un instant : ce n'est pas le joueur qui s'en va. */
let fsChangedAt = -9999;
async function setFullscreen(on: boolean, quiet = false) {
  if (!canFullscreen || on === isFullscreen()) return;
  fsChangedAt = performance.now();
  try {
    if (on) await (anyRoot.requestFullscreen?.({ navigationUI: 'hide' }) ?? anyRoot.webkitRequestFullscreen?.());
    else await (document.exitFullscreen?.() ?? anyDoc.webkitExitFullscreen?.());
  } catch {
    if (!quiet) toast('Plein écran indisponible ici.', 'err');
  }
}
function toggleFullscreen() {
  const on = !isFullscreen();
  remember(FS_KEY, on ? 'on' : 'off');
  setFullscreen(on);
}
/** Au lancement d'une partie sur téléphone : plein écran d'office, sauf si le joueur l'a déjà refusé avec le bouton. */
function immerse() {
  const pref = recall(FS_KEY);
  if (pref === 'on' || (pref !== 'off' && matchMedia('(pointer: coarse)').matches)) setFullscreen(true, true);
}
/** Empêche l'écran de s'éteindre pendant la partie (on regarde souvent une vague sans toucher l'écran). */
let wake: { release(): Promise<void> } | null = null;
async function keepAwake(on: boolean) {
  const api = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void>; addEventListener(t: string, f: () => void): void }> } }).wakeLock;
  try {
    if (on && !wake && api && !document.hidden) {
      const lock = await api.request('screen');
      wake = lock;
      lock.addEventListener('release', () => (wake = null));
    } else if (!on && wake) await wake.release();
  } catch {
    /* refusé par le navigateur (économie d'énergie) : sans conséquence */
  }
}
const fsLabel = () => (isFullscreen() ? 'Quitter le plein écran' : 'Plein écran');
const onFullscreenChange = () => {
  fsChangedAt = performance.now();
  if (state) renderGame();
  else renderLobby();
};
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

/** Deux pressions à moins de 4 secondes : évite de quitter ou de relancer une partie par mégarde. */
function confirmed(act: string): boolean {
  const now = performance.now();
  if (confirming && confirming.act === act && now - confirming.at < 4000) {
    confirming = null;
    return true;
  }
  confirming = { act, at: now };
  setTimeout(() => {
    if (confirming && confirming.act === act && performance.now() - confirming.at >= 3900) {
      confirming = null;
      if (state) renderGame();
    }
  }, 4000);
  return false;
}
const confirmLabel = (act: string, label: string) => (confirming?.act === act ? 'Confirmer ?' : label);

/** Message en cours dans le bandeau de vague. */
let ticker: { text: string; cls: string; until: number } | null = null;
let lastToast = '';
let lastToastAt = 0;
/** Téléphone, en portrait comme en paysage (écran étroit ou peu haut). */
const SMALL_SCREEN = window.matchMedia('(max-width: 700px), (max-height: 520px)');
// Rotation du téléphone : on réaffiche la barre et le bouton de lancement au bon endroit.
SMALL_SCREEN.addEventListener('change', () => state && renderGame());
function toast(text: string, cls = '') {
  // Pas de doublon rapproché, et au plus deux messages à l'écran.
  const now = performance.now();
  if (text === lastToast && now - lastToastAt < 4000) return;
  lastToast = text;
  lastToastAt = now;
  // En jeu, les messages passent dans le bandeau de vague : ils ne recouvrent jamais le terrain.
  if (state && !$('game').hidden) {
    ticker = { text, cls, until: now + 2600 };
    renderWaveBox(state);
    setTimeout(() => state && renderWaveBox(state), 2650);
    return;
  }
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.textContent = text;
  $('toasts').append(el);
  // Sur téléphone : un seul message à la fois, court, en bas de l'écran pour ne pas cacher la carte.
  const small = SMALL_SCREEN.matches;
  while ($('toasts').children.length > (small ? 1 : 2)) $('toasts').firstElementChild!.remove();
  setTimeout(() => el.remove(), small ? 2200 : 2800);
}

/** Ne remplace le HTML que s'il a changé : évite de casser un appui en cours. */
const lastHtml = new WeakMap<HTMLElement, string>();
const CD = /<small class="cd">([^<]*)<\/small>/g;
function render(el: HTMLElement, html: string) {
  const prev = lastHtml.get(el);
  if (prev === html) return;
  lastHtml.set(el, html);
  // Seuls les comptes à rebours ont changé : on met à jour leur texte sans recréer les boutons
  // (un bouton recréé sous le doigt fait rater l'appui).
  if (prev !== undefined && prev.replace(CD, '') === html.replace(CD, '')) {
    const values = [...html.matchAll(CD)].map((m) => m[1]);
    el.querySelectorAll('small.cd').forEach((n, i) => (n.textContent = values[i] ?? ''));
    return;
  }
  el.innerHTML = html;
}

// ---------------------------------------------------------------- lobby

function joinUrl(code: string) {
  return `${location.origin}/join/${code}`;
}

async function share(code: string) {
  const url = joinUrl(code);
  try {
    if (navigator.share) await navigator.share({ title: 'Tower Defense coopératif', text: `Rejoins ma partie : code ${code}`, url });
    else {
      await navigator.clipboard.writeText(url);
      toast('Lien copié.');
    }
  } catch {
    toast(`Lien : ${url}`);
  }
}

/** Partie lancée d'un seul appui depuis l'accueil : le salon est créé et démarré tout seul. */
let quick: { difficulty: Difficulty; mission: MissionId | null } | null = null;
type HomeTab = 'duo' | 'campaign' | 'talents' | null;
const invited = /^\/join\/([A-Za-z0-9]{5})/.exec(location.pathname)?.[1]?.toUpperCase() ?? '';
let homeTab: HomeTab = invited ? 'duo' : null;
const LEVEL_KEY = 'td:difficulty';
const NAME_KEY = 'td:name';
const homeLevel = (): Difficulty => {
  const v = recall(LEVEL_KEY) as Difficulty | null;
  return v && v in DIFFICULTIES ? v : 'difficile';
};
const playerName = () => ($<HTMLInputElement>('name')?.value ?? net.session?.name ?? recall(NAME_KEY) ?? '').trim() || 'Joueur';

function playNow(mission: MissionId | null) {
  quick = { difficulty: homeLevel(), mission };
  pendingName = playerName();
  net.connect({ m: 'create', name: pendingName, seed: $<HTMLInputElement>('seed')?.value ?? '' });
  renderLobby();
}

function renderHome(el: HTMLElement) {
  if (quick) return render(el, `<div class="loading"><div class="orbit" aria-hidden="true"><img src="${ART.hero.url}" alt="" /></div><b>Déploiement du Dôme…</b></div>`);
  const level = homeLevel();
  const stars = MISSIONS.reduce((n, m) => n + (profile.stars[m.id] ?? 0), 0);
  const tab = (id: HomeTab, label: string, note: string) => `<button data-act="tab" data-id="${id}" class="${homeTab === id ? 'on' : ''}"><b>${label}</b><small>${note}</small></button>`;
  let sheet = '';
  if (homeTab === 'duo') {
    sheet = `<div class="card"><label>Ton pseudo<input id="name" maxlength="20" value="${esc(recall(NAME_KEY) ?? '')}" placeholder="Joueur" /></label>
      <div class="row"><input id="code" maxlength="5" aria-label="Code de la partie" placeholder="CODE" value="${esc(invited)}" style="text-transform:uppercase" /><button class="primary" data-act="join">Rejoindre</button></div>
      <div class="or">ou</div>
      <button data-act="create">Créer un salon et inviter</button>
      <input id="seed" maxlength="40" aria-label="Graine de carte facultative" placeholder="Graine de carte (facultatif)" /></div>`;
  } else if (homeTab === 'campaign') sheet = `<div class="card"><div class="missions">${missionList(null, 'playMission')}</div></div>`;
  else if (homeTab === 'talents') {
    showTalents = true;
    sheet = talentsCard();
  }
  render(el, `<div class="home-grid ${homeTab ? 'open' : ''}">
    <header class="cover">
      <div class="orbit" aria-hidden="true"><img src="${ART.hero.url}" alt="" /></div>
      <div><h1>Boulon <span>&amp; le Dôme</span></h1>
      <p class="pitch">Pose tes tourelles, protège le Dôme. Boulon répare et ramasse, piloté par l’IA ou par un ami.</p></div>
    </header>
    <div class="console">
      <div class="levels" role="group" aria-label="Difficulté">${(Object.keys(DIFFICULTIES) as Difficulty[]).map((d) => `<button data-act="level" data-id="${d}" class="${d === level ? 'on' : ''}">${DIFFICULTIES[d].name}</button>`).join('')}</div>
      <button class="play" data-act="play">${ICON.play}<span>Jouer</span></button>
      <div class="tabs">${tab('campaign', 'Campagne', `★ ${stars}/${MISSIONS.length * 3}`)}${tab('duo', 'À deux', 'code ou lien')}${tab('talents', 'Talents', `◆ ${profile.shards}`)}</div>
      ${sheet}
      ${online ? '' : '<p class="muted">Connexion au serveur…</p>'}${isIPhone && !isStandalone ? fsButton() : ''}
    </div></div>`);
}

function renderLobby() {
  const el = $('lobby');
  if (!lobby || quick) return renderHome(el);
  const mine = (r: Role) => role === r;
  const slots = lobby.slots
    .map((s) => {
      const who = s.status === 'human' ? esc(s.name ?? '') : s.status === 'ai' ? 'IA' : s.status === 'reconnecting' ? `${esc(s.name ?? '')} (reconnexion…)` : 'Libre';
      const btn = mine(s.role)
        ? `<button data-act="release">Rendre</button>`
        : s.status === 'human' || s.status === 'reconnecting' ? '' : `<button data-act="take" data-role="${s.role}">Prendre</button>`;
      return `<div class="slot"><span><b>${ROLE_NAME[s.role]}</b> · ${who}${mine(s.role) ? ' (toi)' : ''}</span>${btn}</div>`;
    })
    .join('');
  render(
    el,
    `<div class="logo"><img src="${ART.hero.url}" alt="" /><div><h1>Boulon <span>&amp;</span> le Dôme</h1><p>Salon d'avant-partie</p></div></div>
    <div class="card">
      <div class="code">${lobby.code}</div>
      <button data-act="share">Partager le lien d'invitation</button>
      <small>Seed de la carte : ${lobby.seed}</small>
    </div>
    <div class="card"><b>Joueurs</b>${slots}
      <small>Si personne ne prend le héros, l'IA le joue. Un ami peut la remplacer en cours de partie avec le code.</small>
    </div>
    ${modeCard()}
    ${lobby.mission ? '' : `<div class="card"><b>Difficulté</b>${difficultyChips()}</div>`}
    ${talentsCard()}
    ${role === 'strategist' ? '<button class="primary" data-act="start">Lancer la partie</button>' : '<p class="muted">En attente du stratège pour lancer la partie.</p>'}
    <button data-act="home">Quitter ce salon</button>${fsButton()}`,
  );
}

/** Bouton plein écran de l'accueil ; sur iPhone, un conseil pour installer le jeu. */
function fsButton(): string {
  if (canFullscreen) return `<button data-act="fullscreen">${fsLabel()}</button>`;
  if (isIPhone && !isStandalone) return `<p class="muted">Pour jouer en plein écran sur iPhone : bouton Partager, puis « Sur l’écran d’accueil ».</p>`;
  return '';
}

$('lobby').addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const name = playerName();
  if ($<HTMLInputElement>('name')) remember(NAME_KEY, name === 'Joueur' ? '' : name);
  // Le plein écran doit partir directement d'un appui du joueur : on le demande ici, au moment où il lance la partie.
  if (act === 'play' || act === 'playMission' || act === 'start') immerse();
  if (act === 'play') playNow(null);
  else if (act === 'playMission') playNow(btn.dataset.id as MissionId);
  else if (act === 'level') {
    remember(LEVEL_KEY, btn.dataset.id!);
    renderLobby();
  } else if (act === 'tab') {
    homeTab = homeTab === btn.dataset.id ? null : (btn.dataset.id as HomeTab);
    renderLobby();
  } else if (act === 'create') {
    pendingName = name;
    net.connect({ m: 'create', name, seed: $<HTMLInputElement>('seed').value });
  } else if (act === 'join') {
    const code = normalizeCode($<HTMLInputElement>('code').value);
    if (code.length !== 5) return toast('Le code fait 5 caractères.', 'err');
    const saved = loadSession();
    pendingName = name;
    net.connect({ m: 'join', code, name, token: saved?.code === code ? saved.token : undefined });
  } else if (act === 'share' && lobby) share(lobby.code);
  else if (act === 'take') net.send({ m: 'take', role: btn.dataset.role as Role });
  else if (act === 'release') net.send({ m: 'release' });
  else if (act === 'start') net.send({ m: 'start' });
  else if (act === 'mission') net.send({ m: 'mission', id: (btn.dataset.id || null) as MissionId | null });
  else if (act === 'campaign') {
    showCampaign = true;
    const first = [...MISSIONS].reverse().find((m) => missionUnlocked(m.id)) ?? MISSIONS[0];
    net.send({ m: 'mission', id: first.id });
  } else if (act === 'talents') {
    showTalents = !showTalents;
    if (!lobby) homeTab = null;
    renderLobby();
  } else if (act === 'buyTalent') {
    if (buyTalent(btn.dataset.id as TalentId)) net.send({ m: 'profile', talents: profile.talents });
    renderLobby();
  } else if (act === 'resetTalents') {
    resetTalents();
    net.send({ m: 'profile', talents: profile.talents });
    renderLobby();
  }
  else if (act === 'difficulty') net.send({ m: 'difficulty', level: btn.dataset.id as Difficulty });
  else if (act === 'fullscreen') toggleFullscreen();
  else if (act === 'home') goHome();
});
let pendingName = 'Joueur';

function missionList(cur: MissionId | null, act: 'mission' | 'playMission'): string {
  return MISSIONS.map((m) => {
    const open = missionUnlocked(m.id);
    const st = profile.stars[m.id] ?? 0;
    return `<button class="mission ${cur === m.id ? 'on' : ''}" data-act="${act}" data-id="${m.id}" ${open ? '' : 'disabled'}>
      <b>${m.name}</b><span class="stars">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span><small>${open ? `${m.brief} · ${DIFFICULTIES[m.difficulty].name}` : 'Gagne la mission précédente pour la débloquer.'}</small></button>`;
  }).join('');
}

/** Partie libre ou mission de campagne (le stratège choisit ; étoiles et verrous viennent de son appareil). */
function modeCard(): string {
  const cur = missionById(lobby?.mission);
  if (role !== 'strategist') return `<div class="card"><b>Mode</b><div class="muted">${cur ? `Campagne · ${cur.name} — ${cur.brief}` : 'Partie libre'}</div></div>`;
  const list = missionList(cur?.id ?? null, 'mission');
  return `<div class="card"><b>Mode</b><div class="chips"><button data-act="mission" data-id="" class="${cur ? '' : 'on'}">Partie libre</button><button data-act="campaign" class="${cur ? 'on' : ''}">Campagne</button></div>
    ${cur || showCampaign ? `<div class="missions">${list}</div>` : ''}</div>`;
}
let showCampaign = false;

/** Talents : achetés avec les éclats gagnés en jouant, appliqués à chaque nouvelle partie. */
function talentsCard(): string {
  if (!showTalents) return `<div class="card"><div class="row"><b>Talents</b><span class="shards">◆ ${profile.shards} éclats</span><button data-act="talents">Voir</button></div><small>Gagne des éclats à chaque partie pour renforcer durablement ton jeu.</small></div>`;
  const group = (side: 'strategist' | 'hero', title: string) =>
    `<div class="section">${title}</div>${(Object.keys(TALENTS) as TalentId[])
      .filter((id) => TALENTS[id].side === side)
      .map((id) => {
        const t = TALENTS[id];
        const r = rank(profile.talents, id);
        const cost = nextCost(id);
        return `<div class="talent"><div><b>${t.name}</b> <span class="pips">${'●'.repeat(r)}${'○'.repeat(t.costs.length - r)}</span><small>${r ? t.desc(r) : t.desc(1)}</small></div>
          ${cost === null ? '<span class="muted small">max</span>' : `<button class="mini" data-act="buyTalent" data-id="${id}" ${profile.shards < cost ? 'disabled' : ''}>◆ ${cost}</button>`}</div>`;
      })
      .join('')}`;
  return `<div class="card"><div class="row"><b>Talents</b><span class="shards">◆ ${profile.shards} éclats</span><button data-act="talents">Fermer</button></div>
    <small>Les talents du stratège viennent du joueur stratège, ceux du héros du joueur qui le tient (ou du stratège si l'IA joue).</small>
    ${group('strategist', 'Stratège')}${group('hero', 'Héros')}
    <button class="mini" data-act="resetTalents">Réinitialiser (rend tous les éclats)</button></div>`;
}
let showTalents = false;

/** Choix de la difficulté : le stratège choisit, les autres voient le niveau retenu. */
function difficultyChips(): string {
  const cur = lobby?.difficulty ?? 'difficile';
  if (role !== 'strategist') return `<div class="muted">${DIFFICULTIES[cur].name} · ${DIFFICULTIES[cur].desc}</div>`;
  return `<div class="chips">${(Object.keys(DIFFICULTIES) as Difficulty[])
    .map((d) => `<button data-act="difficulty" data-id="${d}" class="${cur === d ? 'on' : ''}">${DIFFICULTIES[d].name}</button>`)
    .join('')}</div><small>${DIFFICULTIES[cur].desc}</small>`;
}

// ---------------------------------------------------------------- accueil et nouvelle partie

/** Retour à l'écran d'accueil : on quitte le salon (le héros repasse à l'IA) et on repart de zéro. */
function goHome() {
  net.send({ m: 'leave' });
  net.disconnect();
  saveSession(null);
  state = null;
  lobby = null;
  role = null;
  panel = null;
  movingTower = null;
  aiPanelOpen = false;
  treeView = null;
  confirming = null;
  quick = null;
  homeTab = null;
  scene?.reset();
  keepAwake(false);
  $('game').hidden = true;
  $('modal').hidden = true;
  $('lobby').hidden = false;
  history.replaceState(null, '', '/');
  renderLobby();
}

/** Les types d'ennemis déjà rencontrés (mémorisés sur l'appareil) : le premier de chaque type est présenté à l'écran. */
const SEEN_KEY = 'td:seenEnemies';
const seenEnemies = new Set<string>((() => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
})());
/** Le premier meneur d'une partie est annoncé avec le geste à faire. */
let leaderTold = false;
function announceLeader(s: GameState) {
  if (s.wave === 0) leaderTold = false;
  if (leaderTold || role !== 'strategist' || !s.enemies.some((e) => e.leader)) return;
  leaderTold = true;
  toast('Un meneur accélère sa troupe : touche-le pour le désigner aux tours', 'info');
}
/** Nombre d'ennemis de la vague en cours, pour la jauge d'avancement (elle ne recule pas si un boss en fait naître). */
let waveTotal = 0;
let waveSeen = -1;
function announceNewEnemies(s: GameState) {
  for (const e of s.enemies) {
    if (seenEnemies.has(e.type)) continue;
    seenEnemies.add(e.type);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seenEnemies]));
    } catch {
      /* stockage indisponible : on annoncera de nouveau la prochaine fois */
    }
    const d = ENEMIES[e.type];
    if (e.type !== 'grunt') toast(`${d.boss ? 'Boss' : 'Nouveau'} : ${d.name}${d.flies ? ' (vole)' : ''}`, 'info');
  }
}

// ---------------------------------------------------------------- réseau

net.onStatus = (ok) => {
  online = ok;
  // Une reconnexion rapide (le serveur renouvelle les connexions régulièrement) reste silencieuse.
  if (!ok && state) setTimeout(() => !online && toast('Connexion perdue, reconnexion…', 'err'), 2500);
  if (!state) renderLobby();
};

/** Dernière sauvegarde reçue : si le serveur perd la partie (redémarrage), on la lui renvoie. */
let lastSim: SimSave | null = null;
let restoring = false;

net.onMessage = (msg: ServerMessage) => {
  switch (msg.m) {
    case 'joined':
      lobby = msg.lobby;
      role = msg.role;
      net.session = { code: lobby.code, token: msg.token, name: pendingName };
      saveSession(net.session);
      history.replaceState(null, '', `/join/${lobby.code}`);
      net.send({ m: 'profile', talents: profile.talents });
      if (quick && !lobby.started) {
        if (quick.mission) net.send({ m: 'mission', id: quick.mission });
        else net.send({ m: 'difficulty', level: quick.difficulty });
        net.send({ m: 'start' });
      }
      renderLobby();
      break;
    case 'lobby':
      lobby = msg.lobby;
      if (role !== msg.role) panel = null;
      role = msg.role;
      if (!lobby.started) renderLobby();
      else renderGame();
      break;
    case 'started':
      quick = null;
      map = msg.map;
      // Nouvelle partie (première, ou relancée dans le même salon) : on repart d'un affichage vierge.
      state = null;
      lastThreat = 0;
      panel = null;
      movingTower = null;
      aiPanelOpen = false;
      treeView = null;
      confirming = null;
      scene?.reset();
      $('lobby').hidden = true;
      $('game').hidden = false;
      // Un champ du salon resté actif garderait le clavier (et sa barre de presse-papiers) ouvert sur mobile.
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (!scene) {
        const created = createGame($('canvas'), map);
        scene = created.scene;
        scene.onTap = onTap;
        // Banc de test local : position à l'écran d'une case.
        if (location.hostname === 'localhost') Object.assign(window, { __td: { at: (x: number, y: number) => scene!.screenOf(x, y), map: () => map, state: () => state, panel: () => panel } });
        syncInsets();
        // La zone de jeu change de taille quand le bandeau ou la barre se remplissent : on recale le canvas.
        new ResizeObserver(([entry]) => created.resize(entry.contentRect.width, entry.contentRect.height)).observe($('stage'));
      } else scene.setMap(map);
      keepAwake(true);
      break;
    case 'state':
      if (msg.sim) lastSim = msg.sim;
      restoring = false;
      state = msg.state;
      announceNewEnemies(msg.state);
      announceLeader(msg.state);
      scene?.pushState(msg.state, msg.events);
      for (const e of msg.events) onEvent(e);
      soundState(msg.state);
      announceThreat(msg.state);
      renderGame();
      break;
    case 'error':
      quick = null;
      if (msg.code === 'noroom' && state && map && lastSim && net.session && state.phase !== 'over' && !restoring) {
        // Le serveur a redémarré et perdu la partie : on la lui renvoie, elle reprend là où elle en était.
        restoring = true;
        net.send({ m: 'restore', code: net.session.code, name: net.session.name, token: net.session.token, role, seed: map.requestedSeed, paused: !!lobby?.paused, state, sim: lastSim });
        toast('Le serveur a redémarré : reprise de la partie…');
        break;
      }
      if (msg.code === 'noroom' && state) {
        toast('La partie a été perdue par le serveur.', 'err');
        goHome();
        break;
      }
      toast(msg.text, 'err');
      audio.play('error');
      if (!lobby) saveSession(null);
      break;
  }
};

/** Bruitages de la partie, d'après les événements de la simulation. */
function soundOf(e: GameEvent) {
  switch (e.t) {
    case 'shot':
      if (e.hero) audio.play('laser', 0.5);
      else if (e.splash >= 1.2) audio.play('explosion', 0.6);
      else if (e.kind !== 'relais' && e.kind !== 'depot') audio.play(e.kind, 0.8);
      break;
    case 'skill': audio.play(e.id === 'emp' ? 'thunder' : e.id === 'drone' ? 'heal' : 'laser'); break;
    case 'death': audio.play(e.boss ? 'bossDeath' : 'death', 0.7); break;
    case 'blast': audio.play('explosion'); break;
    case 'hit': audio.play(e.target === 'hero' ? 'heroHit' : 'explosion', e.target === 'hero' ? 0.8 : 0.35); break;
    case 'heal': audio.play('heal'); break;
    case 'wave': audio.play(e.boss ? 'bossWave' : 'wave'); break;
    case 'income': audio.play('coins'); break;
    case 'ability': audio.play(e.id === 'foudre' ? 'thunder' : e.id === 'ralentir' ? 'slowField' : 'upgrade'); break;
    case 'over': audio.play('over'); break;
  }
}

let lastThreat = 0;
/** Le directeur de menace a réagi : on le dit au joueur, sobrement. */
function announceThreat(s: GameState) {
  const k = s.threat ?? 1;
  if (lastThreat && Math.abs(k - lastThreat) > 0.005 && s.phase !== 'over') {
    toast(k > lastThreat ? `Défense solide : la menace monte (×${k.toFixed(2)})` : `La base souffre : la menace se calme (×${k.toFixed(2)})`, 'info');
  }
  lastThreat = k;
}

let lastBaseHpSound = -1;
/** Ambiance musicale selon la phase ; alerte quand la base encaisse. */
function soundState(s: GameState) {
  if (lastBaseHpSound >= 0 && s.baseHp < lastBaseHpSound) audio.play('baseHit');
  lastBaseHpSound = s.baseHp;
  const boss = s.phase === 'wave' && s.enemies.some((e) => ENEMIES[e.type].boss);
  audio.setMood(s.phase === 'over' ? 'off' : boss ? 'boss' : s.phase === 'wave' ? 'wave' : 'calm');
  audio.duck(!!lobby?.paused);
}

function onEvent(e: GameEvent) {
  soundOf(e);
  // Les messages de l'IA ne s'affichent pas en surimpression : ils vont dans la petite bulle du bas de carte.
  if (e.t === 'msg' && e.from === 'jeu') toast(e.text);
  else if (e.t === 'income') toast(`Vague ${e.wave} tenue : +${e.amount} ressources`, 'info');
  else if (e.t === 'contract') toast(e.won ? `Contrat rempli : +${e.reward} ressources` : 'Contrat manqué : le Dôme a été touché.', e.won ? 'info' : 'err');
  else if (e.t === 'wave') toast(e.boss ? `Vague ${e.wave} : un boss approche !` : `Vague ${e.wave}`);
}

// ---------------------------------------------------------------- interactions sur la carte

/** Aperçu de portée avant la pose : id de la tour survolée (souris) ou touchée une première fois (tactile). */
let previewType: TowerTypeId | null = null;
let previewByTouch = false;
function setPreview(id: TowerTypeId | null) {
  previewType = id;
  if (!scene) return;
  scene.previewType = id;
}

function select(next: typeof panel) {
  setPreview(null);
  if (next && JSON.stringify(next) !== JSON.stringify(panel)) panelOpenedAt = performance.now();
  armedBuy = null;
  panel = next;
  aiPanelOpen = false;
  if (scene) {
    scene.selectedTower = next?.kind === 'tower' ? next.id : null;
    scene.selectedSlot = next?.kind === 'slot' ? next.id : null;
    scene.selectedCell = next?.kind === 'path' ? { x: next.x, y: next.y } : next?.kind === 'trap' ? (state?.traps.find((t) => t.id === next.id) ?? null) : null;
    // Sur petit écran, on décale la carte pour que la cible ne soit pas cachée par le panneau.
    const target = next?.kind === 'tower' ? state?.towers.find((t) => t.id === next.id) : next?.kind === 'slot' ? map?.slots[next.id] : next?.kind === 'deposit' ? map?.deposits[next.id] : next?.kind === 'path' ? next : next?.kind === 'trap' ? state?.traps.find((t) => t.id === next.id) : null;
    // Grand écran : le panneau se range du côté opposé à la cible, pour ne pas cacher sa zone de tir.
    if (target && map) $('panel').dataset.side = target.x < map.width / 2 ? 'right' : 'left';
    renderGame();
    syncCover();
    if (target) scene.focusOn(target.x, target.y);
    return;
  }
  renderGame();
}

function onTap(tap: Tap, x: number, y: number) {
  if (!state || !map || state.phase === 'over') return;
  if (role === 'strategist') {
    if (movingTower !== null) {
      if (tap.kind === 'slot') cmd({ c: 'moveTower', towerId: movingTower, slotId: tap.id });
      else toast('Déplacement annulé.');
      movingTower = null;
      return select(null);
    }
    if (tap.kind === 'enemy') {
      // Toucher un ennemi en fait la cible prioritaire de toutes les tours ; le toucher encore annule.
      const e = state.enemies.find((q) => q.id === tap.id);
      const off = state.markedEnemy === tap.id;
      cmd({ c: 'mark', enemyId: off ? null : tap.id });
      if (e) toast(off ? 'Cible libérée' : `Cible prioritaire : ${ENEMIES[e.type].name}`);
      return select(null);
    }
    if (tap.kind === 'tower' || tap.kind === 'slot' || tap.kind === 'trap' || tap.kind === 'path') return select(tap);
    if (tap.kind === 'deposit' && state.heroController === 'ai') return select(tap);
    return select(null);
  }
  if (role === 'hero') {
    if (tap.kind === 'tower' || tap.kind === 'trap') return select(tap);
    select(null);
    if (tap.kind === 'deposit') cmd({ c: 'task', task: { kind: 'harvest', depositId: tap.id } });
    else if (tap.kind === 'prospect') cmd({ c: 'task', task: { kind: 'prospect', zoneId: tap.id } });
    else {
      const p = tap.kind === 'slot' ? map.slots[tap.id] : tap.kind === 'enemy' ? { x, y } : tap;
      cmd({ c: 'task', task: { kind: 'move', x: p.x, y: p.y } });
    }
  }
}

// ---------------------------------------------------------------- affichage du jeu

function renderGame() {
  if (!state || !map || !lobby) return;
  const s = state;
  const hs = heroStats(s.hero.upgrades, s.hero.perks);
  const revive = reviveCost(s.wave);
  const heroDown = s.hero.waitingRevive || s.hero.respawnIn > 0;
  const heroLine = s.hero.waitingRevive
    ? `<span class="warn"><span class="l">à terre · </span>il faut ${revive}</span>`
    : s.hero.respawnIn > 0
      ? `<span class="warn"><span class="l">à terre · </span>${Math.ceil(s.hero.respawnIn)} s<span class="l"> · ${revive}</span></span>`
      : `<b>${Math.ceil(s.hero.hp)}</b><span class="l"> PV · ${s.hero.carry}/${hs.carryCap}</span>`;
  const pill = (cls: string, icon: string, html: string) => `<span class="pill ${cls}">${icon}${html}</span>`;
  const bolt = `<img src="${ART.bolt.url}" alt="" />`;
  // Vitesse : celle appliquée est en surbrillance ; la mienne, si elle attend l'accord de l'autre, est en pointillés.
  const mySpeed = lobby.slots.find((sl) => sl.role === role)?.speed ?? null;
  const asked = Math.max(...lobby.slots.map((sl) => sl.speed ?? 0));
  const speedBtns = SPEEDS.map((v) => {
    const cls = v === lobby!.speed ? 'on' : v === mySpeed ? 'wait' : v === asked && asked > lobby!.speed ? 'asked' : '';
    return `<button data-act="speed" data-id="${v}" class="${cls}" ${role ? '' : 'disabled'}>${speedLabel(v)}</button>`;
  }).join('');
  // Sur téléphone, un seul bouton qui fait défiler les vitesses : le bandeau tient sur une ligne.
  const pending = mySpeed !== null && mySpeed > lobby.speed ? ` <small>→${speedLabel(mySpeed)} ?</small>` : asked > lobby.speed ? ' <small>?</small>' : '';
  const speedCycle = `<button data-act="speedCycle" class="speed-cycle ${asked > lobby.speed ? 'asked' : ''}" ${role ? '' : 'disabled'}>${speedLabel(lobby.speed)}${pending}</button>`;
  render(
    $('hud'),
    `<div class="stats">${pill('wave', '', `<span class="l">Vague </span><span class="s">V</span><b>${s.wave}</b>${s.mission ? `<span>/${s.mission.waves}</span>` : ''}`)}
     ${pill(s.baseHp <= s.stats.baseHpStart * 0.3 ? 'heart critical' : 'heart', '<i>♥</i>', `<b>${s.baseHp}</b><meter aria-label="Intégrité du Dôme" min="0" max="${s.stats.baseHpStart}" value="${s.baseHp}"></meter>`)}
     ${pill('scrap', bolt, `<b>${Math.floor(s.scrap)}</b>`)}
     ${pill(`threat ${(s.threat ?? 1) >= 2 ? 'hot' : (s.threat ?? 1) >= 1.3 ? 'warm' : ''}`, '<i>☠</i>', `<span class="l">Menace </span><b>×${(s.threat ?? 1).toFixed(1)}</b>`)}
     ${pill(`hero ${heroDown ? 'down' : ''}`, `<img src="${ART.hero.url}" alt="" />`, `<span class="l">${s.heroController === 'ai' ? 'IA · ' : ''}</span>${heroLine}`)}</div>
     <div class="sys">${canFullscreen && !isFullscreen() ? `<button data-act="fullscreen" class="sq" title="Plein écran (touche F)" aria-label="Plein écran">${ICON.full}</button>` : ''}${role ? `<button data-act="pause" class="sq ${lobby.paused ? 'on' : ''}" title="Pause (touche P ou Espace)" aria-label="Pause">${lobby.paused ? ICON.play : ICON.pause}</button>` : ''}<span class="speed">${speedBtns}</span>${speedCycle}</div>`,
  );
  let over = '';
  if (!online) over = `<span class="tag bad">hors ligne</span>`;
  $('game').classList.toggle('paused', !!lobby.paused && s.phase !== 'over');
  render($('overlay'), over);
  if (scene) scene.follow = role === 'hero';
  renderBar(s);
  renderPanel(s);
  applyArmed();
  renderAiPanel(s);
  renderModal(s);
}

/**
 * L'interface est posée sur la carte, qui occupe tout l'écran. On mesure la place qu'elle prend pour que la carte
 * se cadre dans ce qui reste : aucun bouton ne recouvre le terrain.
 */
function syncInsets() {
  if ($('game').hidden) return;
  const hud = $('hud').getBoundingClientRect();
  const bar = $('bar').getBoundingClientRect();
  const W = window.innerWidth;
  const H = window.innerHeight;
  document.documentElement.style.setProperty('--hud-h', `${Math.round(hud.height)}px`);
  document.documentElement.style.setProperty('--bar-h', `${Math.round(bar.height)}px`);
  document.documentElement.style.setProperty('--bar-w', `${Math.round(bar.width)}px`);
  insets = RAILS.matches ? { l: hud.right + 4, r: W - bar.left + 4, t: 0, b: 0 } : { l: 0, r: 0, t: hud.bottom + 4, b: H - bar.top + 4 };
  scene?.setInsets(insets);
  syncCover();
}
let insets: Insets = { l: 0, t: 0, r: 0, b: 0 };
/** Place prise par le panneau ouvert, en plus de l'interface : la carte peut se décaler d'autant. */
function syncCover() {
  const el = [$('panel'), $('ai-panel')].find((e) => !e.hidden);
  if (!el) return scene?.setCover(null);
  const q = el.getBoundingClientRect();
  if (BOTTOM_SHEET.matches && !RAILS.matches) scene?.setCover({ l: 0, r: 0, t: 0, b: window.innerHeight - q.top - insets.b });
  else if (RAILS.matches || q.left > window.innerWidth / 2) scene?.setCover({ l: 0, r: window.innerWidth - q.left - insets.r, t: 0, b: 0 });
  else scene?.setCover({ l: q.right - insets.l, r: 0, t: 0, b: 0 });
}
const layoutWatch = new ResizeObserver(syncInsets);
for (const id of ['hud', 'bar', 'stage', 'panel', 'ai-panel']) layoutWatch.observe($(id));

/** Compte à rebours du bouton de lancement, avec la prime gagnée si on n'attend pas. */
function launchNote(s: GameState): string {
  const bonus = s.wave > 0 ? earlyLaunchBonus(s.phaseTimer) : 0;
  return `${Math.ceil(s.phaseTimer)} s${bonus > 0 ? ` · +${bonus}` : ''}`;
}

/**
 * Bandeau de vague, seul endroit où le jeu parle au joueur : message du moment, sinon le boss, le nombre d'ennemis restants,
 * ou la prochaine vague pendant la préparation (un appui ouvre le détail).
 */
function waveStrip(s: GameState): string {
  const small = SMALL_SCREEN.matches;
  const c = s.contract;
  if (ticker && performance.now() < ticker.until) return `<div class="strip say ${ticker.cls}"><span>${esc(ticker.text)}</span></div>`;
  const aiText = s.heroController === 'ai' && role === 'strategist' ? s.ai.message : '';
  const ai = aiText ? `<em>IA · ${esc(aiText)}</em>` : '';
  if (s.phase === 'wave') {
    const boss = s.enemies.find((e) => e.hp > 0 && ENEMIES[e.type].boss);
    const n = s.enemies.length + s.toSpawn;
    if (waveSeen !== s.wave) waveTotal = 0;
    waveSeen = s.wave;
    waveTotal = Math.max(waveTotal, n, 1);
    const deal = c?.accepted ? `<span class="deal ${(s.waveLeaked ?? 0) > 0 ? 'lost' : 'on'}">${(s.waveLeaked ?? 0) > 0 ? 'Contrat manqué' : `Contrat +${c.reward}`}</span>` : '';
    if (boss) {
      return `<div class="strip boss"><div class="line"><b>☠ ${ENEMIES[boss.type].name}</b><span>${boss.shield > 0 ? `◈ ${Math.ceil(boss.shield)} · ` : ''}${Math.ceil(boss.hp)}</span></div>
        <progress value="${boss.hp}" max="${boss.maxHp}"></progress></div>`;
    }
    return `<div class="strip running"><div class="line"><b>${n}</b>&nbsp;ennemi${n > 1 ? 's' : ''}${deal}</div><i class="gauge"><i style="width:${Math.round(100 * (1 - n / waveTotal))}%"></i></i>${ai}</div>`;
  }
  if (!s.nextWave) return '<div class="strip"></div>';
  if (!s.towers.length && s.wave === 0 && role === 'strategist' && !panel) return '<div class="strip say"><span>Touche un + près de la route pour poser une tourelle</span></div>';
  const max = RAILS.matches ? 3 : (small ? 3 : 6) - (c ? (small ? 1 : 2) : 0);
  const icons = s.nextWave.groups.slice(0, max).map((g) => `<span class="foe ${ENEMIES[g.type].flies ? 'fly' : ''} ${ENEMIES[g.type].boss ? 'boss' : ''}"><img src="${ART[g.type].url}" alt="${ENEMIES[g.type].name}" />${g.n}</span>`).join('');
  const more = s.nextWave.groups.length - max;
  const deal = c ? `<span class="deal ${c.accepted ? 'on' : ''}">${small ? '' : 'Contrat '}+${c.reward}${c.accepted ? ' ✓' : ''}</span>` : '';
  return `<button class="strip next ${panel?.kind === 'wave' ? 'on' : ''}" data-act="nextWave" title="Détail de la prochaine vague">${icons}${more > 0 ? `<span class="foe">+${more}</span>` : ''}${deal}</button>`;
}

/** Bandeau de vague et bouton de lancement. */
function renderWaveBox(s: GameState) {
  // En pause, le terrain reste visible : on construit au calme, et le bouton de lancement devient « Reprendre ».
  if (lobby?.paused && s.phase !== 'over') {
    return render($('wavebox'), `<div class="strip say pause"><span><b>Pause</b>${role === 'strategist' ? ' · tu peux construire' : ''}</span></div>${role ? `<button class="launch" data-act="resume">${ICON.play}<span>Reprendre</span></button>` : ''}`);
  }
  let html = s.phase === 'over' ? '' : waveStrip(s);
  if (s.phase !== 'wave' && s.phase !== 'over') {
    const label = `Vague ${s.wave + 1}${isBossWave(s.wave + 1) ? ' ☠' : ''}`;
    html += role === 'strategist'
      ? `<button class="launch" data-act="ready">${ICON.play}<span>${label}</span><small class="cd">${launchNote(s)}</small></button>`
      : `<span class="launch idle"><span>${label}</span><small class="cd">${Math.ceil(s.phaseTimer)} s</small></span>`;
  }
  render($('wavebox'), html);
}

/** Panneau « prochaine vague » : contrat éventuel, puis chaque type d'ennemi avec ce qu'il faut savoir. */
function wavePanel(s: GameState): string {
  const w = s.nextWave!;
  const c = s.contract;
  let deal = '';
  if (c) {
    const d = CONTRACTS[c.id];
    deal = `<div class="contract ${c.accepted ? 'on' : ''}"><div><b>Contrat : ${d.name}</b> <em>+${c.reward}</em></div><small>${d.desc} Prime versée seulement si le Dôme ne perd aucun PV.</small>${
      role === 'strategist' ? `<button data-act="contract" data-id="${c.accepted ? 'no' : 'yes'}" class="${c.accepted ? '' : 'primary'}">${c.accepted ? 'Annuler' : 'Accepter'}</button>` : c.accepted ? '<small>Accepté par le stratège.</small>' : ''}</div>`;
  }
  const many = (w.leaders ?? 0) > 1;
  const lead = w.leaders ? `<div class="hint"><b>${many ? `${w.leaders} meneurs` : 'Un meneur'}</b> (chevrons dorés) : ${many ? 'ils accélèrent' : 'il accélère'} les ennemis proches, et sa mort les fait chanceler. Touche ${many ? 'un meneur' : 'le meneur'} pendant la vague pour que toutes les tours le visent.</div>` : '';
  let air = '';
  if (w.groups.some((g) => ENEMIES[g.type].flies) || (c?.accepted && c.id === 'raid')) {
    const guns = s.towers.filter((t) => t.hp > 0 && baseTowerStats(t).damage > 0);
    const n = guns.filter((t) => baseTowerStats(t).hitsAir).length;
    air = `<div class="hint ${n ? '' : 'alert'}">Volants : ils coupent droit vers le Dôme et ignorent les pièges. ${n} de tes ${guns.length} tours peuvent les toucher.</div>`;
  }
  const rows = w.groups.map((g) => {
    const d = ENEMIES[g.type];
    return `<div class="foe-row ${d.boss ? 'boss' : ''}"><img src="${ART[g.type].url}" alt="" /><div><b>${d.name}</b> ×${g.n}${d.flies ? ' <span class="chip air">vole</span>' : ''}${d.armor ? ' <span class="chip down">armure</span>' : ''}${d.shield ? ' <span class="chip air">bouclier</span>' : ''}<small>${d.desc}</small></div></div>`;
  }).join('');
  return `<div class="panel-head"><h3>Vague ${w.wave}${isBossWave(w.wave) ? ' · Boss' : ''}</h3><button data-act="close">✕</button></div>${deal}${lead}${air}${rows}`;
}

function renderBar(s: GameState) {
  renderWaveBox(s);
  const tool = (act: string, icon: string, label: string, on = false, badge = '', cls = '') =>
    `<button class="tool ${cls} ${on ? 'on' : ''}" data-act="${act}" title="${label}">${icon}<span>${label}</span>${badge}</button>`;
  const pilot = role === 'hero' || (role === 'strategist' && s.heroController === 'ai');
  render($('skills'), !pilot ? '' : (Object.keys(SKILLS) as SkillId[]).map((id) => {
    const skill = SKILLS[id];
    const cd = Math.ceil(s.skills[id]);
    return `<button class="tool skill" data-act="skill" data-id="${id}" title="${skill.desc} Recharge ${skill.cooldown} s" ${cd || s.hero.respawnIn > 0 ? 'disabled' : ''}>${ICON[id as IconId]}<span>${skill.name}</span><small class="cd">${cd || ''}</small></button>`;
  }).join(''));
  let html = '';
  if (role === 'strategist' && s.heroController === 'ai') html += tool('ai', ICON.ai, 'Ordres', aiPanelOpen, '', 'ai');
  if (role === 'hero') html += tool('deliver', ICON.base, 'Base') + tool('stop', ICON.stop, 'Stop');
  if (pilot) {
    const n = availableHeroUpgrades(s.hero.upgrades).filter((u) => u.cost <= s.scrap).length;
    html += tool('heroTree', `<img src="${ART.hero.url}" alt="" />`, 'Héros', panel?.kind === 'heroTree', n ? `<i class="dot">${n}</i>` : '');
  }
  const near = !!scene?.canPan();
  html += tool('overview', near ? ICON.zoomOut : ICON.zoomIn, near ? 'Tout voir' : 'Zoom');
  html += tool('menu', ICON.menu, 'Menu', panel?.kind === 'menu');
  render($('tools'), html);
}

const pct = (v: number) => `${Math.round(v * 100)} %`;
const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

/** Les caractéristiques utiles d'une tour, en une phrase : dégâts, effets spéciaux, aura, production. */
const SHAPE_NAME = { circle: 'circulaire', line: 'circulaire, tir perçant', cone: 'en cône' } as const;
function zoneLabel(b: TowerStats): string {
  if (b.range > 0) return `portée ${b.range} (${SHAPE_NAME[b.shape]})${b.hitsAir ? '' : ', sol uniquement'}`;
  if (b.auraRadius > 0) return `aura ${b.auraRadius} cases`;
  return '';
}

const FACING_ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];

function statBits(st: TowerStats): string[] {
  const bits: string[] = [];
  if (st.damage > 0) bits.push(`dégâts ${fmt(st.damage)}`, `portée ${st.range.toFixed(1)} (${SHAPE_NAME[st.shape]})`, `un tir toutes les ${st.cooldown.toFixed(2)} s`);
  if (st.splash > 0) bits.push(`zone ${st.splash.toFixed(1)}`);
  if (st.chain > 0) bits.push(`${st.chain} rebond${st.chain > 1 ? 's' : ''}`);
  if (st.ramp > 0) bits.push(`monte jusqu’à +${Math.round(st.ramp * st.rampMax * 100)} % sur une même cible`);
  if (st.critChance > 0) bits.push(`${pct(st.critChance)} de critiques (×${fmt(st.critMult)})`);
  if (st.pierceShield) bits.push('perce boucliers et armures');
  if (st.slow > 0) bits.push(`ralentit de ${pct(st.slow)}`);
  if (st.dot > 0) bits.push(`brûlure ${fmt(st.dot)}/s`);
  if (st.auraRadius > 0) {
    const a: string[] = [];
    if (st.auraDamage > 0) a.push(`dégâts +${pct(st.auraDamage)}`);
    if (st.auraRate > 0) a.push(`cadence +${pct(st.auraRate)}`);
    if (st.auraReach > 0) a.push(`portée +${fmt(st.auraReach)}`);
    if (st.auraHeal > 0) a.push(`répare ${fmt(st.auraHeal)} PV/s`);
    if (a.length) bits.push(`voisines (${fmt(st.auraRadius)} cases) : ${a.join(', ')}`);
  }
  if (st.dropOff) bits.push('le héros y dépose ses ressources');
  if (st.income > 0) bits.push(`produit ${st.income.toFixed(1)} ressource/s`);
  return bits;
}

type DeltaDef = [keyof TowerStats, string, (v: number) => string, boolean?];
const DELTAS: DeltaDef[] = [
  ['damage', 'Dégâts', fmt], ['range', 'Portée', (v) => v.toFixed(1)], ['cooldown', 'Délai de tir', (v) => `${v.toFixed(2)} s`, true],
  ['splash', 'Zone', (v) => v.toFixed(1)], ['slow', 'Ralentit', pct], ['dot', 'Brûlure', (v) => `${fmt(v)}/s`], ['chain', 'Rebonds', (v) => String(v)],
  ['critChance', 'Critiques', pct], ['ammo', 'Munitions', (v) => String(v)], ['maxHp', 'PV', fmt], ['auraDamage', 'Aura dégâts', pct],
  ['auraRate', 'Aura cadence', pct], ['auraHeal', 'Réparation', (v) => `${fmt(v)}/s`], ['income', 'Revenu', (v) => `${v.toFixed(1)}/s`], ['auraRadius', 'Rayon d’aura', fmt],
];
/** Ce que change une amélioration : « Dégâts 55 → 110 », en vert si c'est un gain, en rouge si c'est un prix à payer. */
function deltaChips(cur: TowerStats, next: TowerStats): string {
  const out: string[] = [];
  for (const [k, label, f, lowerBetter] of DELTAS) {
    const a = cur[k] as number;
    const b = next[k] as number;
    if (Math.abs(a - b) < 1e-9) continue;
    const good = lowerBetter ? b < a : b > a;
    out.push(`<span class="chip ${good ? 'up' : 'down'}">${label} ${f(a)} → ${f(b)}</span>`);
  }
  if (cur.shape !== next.shape) out.push(`<span class="chip up">Zone ${SHAPE_NAME[next.shape]}</span>`);
  if (cur.pierceShield !== next.pierceShield && next.pierceShield) out.push('<span class="chip up">Perce armures</span>');
  return out.slice(0, 5).join('');
}

function statTile(value: string, label: string): string {
  return `<div class="tile"><b>${value}</b><span>${label}</span></div>`;
}

function upgradeSection(s: GameState, t: TowerState, def: (typeof TOWERS)[TowerTypeId], st: TowerStats): string {
  const ups = availableUpgrades(t);
  const cur = baseTowerStats(t);
  const level = t.path.length + 1;
  const card = (id: string, name: string, cost: number, desc: string, chips: string, extra = '') => {
    const poor = s.scrap < cost;
    return `<button class="up" data-act="upgrade" data-id="${id}" ${poor ? 'disabled' : ''}>
      <span class="uphead"><b>${name}</b><em class="${poor ? 'poor' : ''}">${cost}</em></span>
      <small>${desc}</small><span class="deltas">${chips}</span>${poor ? `<small class="need">Il manque ${Math.ceil(cost - s.scrap)}</small>` : ''}${extra}</button>`;
  };
  let html = `<div class="section">Améliorer · niveau ${level}/4 <button class="mini" data-act="tree" data-id="${t.type}">Voir l’arbre</button></div>`;
  if (ups.length) {
    html += ups.length > 1 ? `<div class="hint">Choisis une voie : les autres seront fermées pour cette tour.</div>` : '';
    html += `<div class="ups">${ups.map((n) => card(n.id, n.name, n.cost, n.desc, deltaChips(cur, baseTowerStats({ type: t.type, path: [...t.path, n.id], rangeLvl: t.rangeLvl })))).join('')}</div>`;
  } else html += `<div class="muted">Arbre terminé.</div>`;
  if (def.base.range > 0 || def.base.auraRadius > 0) {
    const lvl = t.rangeLvl;
    const pips = '●'.repeat(lvl) + '○'.repeat(RANGE_UPGRADE.maxLevel - lvl);
    const label = def.base.range > 0 ? 'Portée' : 'Rayon d’aura';
    if (lvl < RANGE_UPGRADE.maxLevel) {
      const price = rangeUpgradeCost(t.type, lvl);
      const next = baseTowerStats({ type: t.type, path: t.path, rangeLvl: lvl + 1 });
      html += `<div class="section">${label} <span class="pips">${pips}</span></div><div class="ups">${card('portee', `${label} +${RANGE_UPGRADE.bonus}`, price, 'Se cumule avec n’importe quelle voie.', deltaChips({ ...cur }, next))}</div>`;
    } else html += `<div class="section">${label} <span class="pips">${pips}</span></div><div class="muted">Au maximum.</div>`;
  }
  void st;
  return html;
}

const combos: Partial<Record<TowerTypeId, string>> = {
  canon: 'Sur cible givrée, éclats de zone à 35 %. Une marque laser permet de traverser blindage et bouclier.',
  givre: 'Le givre déclenche les éclats du plasma, un rebond Tesla ou une portée prolongée des rails.',
  laser: 'Marque la cible pendant 2 s pour le prochain tir de plasma.',
  foudre: 'Sur cible givrée, un rebond supplémentaire.',
  baliste: 'Sur cible givrée, le trait se prolonge de 1,5 case.',
};

function towerPanel(s: GameState, t: TowerState): string {
  const def = TOWERS[t.type];
  const st = effectiveTowerStats(t, s.towers, map!, s.modules);
  const links = [...new Set(synergyLinks(t, s.towers).map(l => l.syn.desc))];
  const max = towerMaxHp(t);
  const names = t.path.map((id) => def.nodes.find((n) => n.id === id)?.name ?? id);
  const ammoMax = baseTowerStats(t).ammo;
  const bits = statBits(st);
  const tiles = [statTile(`${Math.ceil(t.hp)}/${Math.ceil(max)}`, t.maxHpFactor < 1 ? `PV (usure ${pct(1 - t.maxHpFactor)})` : 'PV')];
  if (st.damage > 0) tiles.push(statTile(fmt(st.damage), 'dégâts'), statTile(st.range.toFixed(1), `portée ${SHAPE_NAME[st.shape]}`), statTile((1 / st.cooldown).toFixed(1), 'tirs / s'));
  if (ammoMax > 0) tiles.push(statTile(`${t.ammo}/${ammoMax}`, 'munitions'));
  let html = `<div class="panel-head"><h3>${def.name} <span class="pips">${'●'.repeat(t.path.length + 1)}${'○'.repeat(3 - t.path.length)}</span></h3><button data-act="close">✕</button></div>
    ${links.map(text => `<div class="link-note">◆ ${text}</div>`).join('')}
    ${combos[t.type] ? `<small>${combos[t.type]}</small>` : ''}
    ${names.length ? `<div class="crumbs">${names.join(' › ')}</div>` : ''}
    <div class="tiles">${tiles.join('')}</div>
    <div class="muted small">${(st.damage > 0 ? bits.slice(3) : bits).join(' · ')}</div>`;

  if (role === 'hero') {
    const cap = s.phase === 'wave' ? max * G.quickRepairCap : max;
    const missing = Math.max(0, cap - t.hp);
    const cost = Math.ceil(repairCost(t, missing, heroStats(s.hero.upgrades, s.hero.perks).repairCostMult));
    html += `<div class="grid">
      <button data-act="task" data-kind="repair" ${missing < 1 ? 'disabled' : ''}>Réparer<small>${missing < 1 ? (t.hp >= max - 1 ? 'En bon état' : 'Maximum en pleine vague') : `environ ${cost} ressources`}</small></button>
      ${ammoMax > 0 ? `<button data-act="task" data-kind="reload" ${t.ammo >= ammoMax ? 'disabled' : ''}>Recharger<small>${Math.ceil(def.cost * G.reloadCostRatio * (1 - t.ammo / ammoMax))} ressources</small></button>` : ''}
      ${def.base.dropOff ? '<button data-act="deliver">Aller déposer<small>au dépôt le plus proche</small></button>' : ''}
      <button class="danger" data-act="task" data-kind="recycle">Recycler<small>+${salvageValue(t, G.recycleRatio)} ressources</small></button></div>`;
    return html;
  }

  const ups = availableUpgrades(t);
  if (def.base.dropOff) {
    html += `<div class="muted">Le héros y dépose ses ressources, sans retourner à la base (la base reste nécessaire pour se soigner).</div>`;
    html += `<div class="section">Actions</div><div class="chips"><button class="danger" data-act="sell">Vendre (+${salvageValue(t, G.sellRatio)})</button>
      <button data-act="move">Déplacer (-${Math.ceil(t.invested * G.moveCostRatio)})</button></div>`;
    return html;
  }
  html += upgradeSection(s, t, def, st);
  if (st.shape === 'cone' && st.range > 0) {
    html += `<div class="section">Orientation (le cône vise cette direction)</div><div class="chips">
      <button data-act="rotate" data-id="${(t.facing + 7) % 8}">⟲</button>
      ${FACING_ARROWS.map((a, i) => `<button data-act="rotate" data-id="${i}" class="${t.facing === i ? 'on' : ''}">${a}</button>`).join('')}
      <button data-act="rotate" data-id="${(t.facing + 1) % 8}">⟳</button></div>`;
  }
  const modes = [['first', 'Le plus avancé'], ['strong', 'Le plus fort'], ['weak', 'Le plus faible'], ['fast', 'Le plus rapide']];
  // Un relais ne tire pas : le choix de cible n'a pas de sens pour lui.
  if (st.damage > 0) html += `<div class="section">Cible</div><div class="chips">${modes.map(([m, l]) => `<button data-act="targeting" data-id="${m}" class="${t.targeting === m ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (s.heroController === 'ai') {
    const prios = [['high', 'Prioritaire'], ['normal', 'Normale'], ['sacrifice', 'À sacrifier']];
    html += `<div class="section">Consigne pour l'IA</div><div class="chips">${prios.map(([p, l]) => `<button data-act="priority" data-id="${p}" class="${t.aiPriority === p ? 'on' : ''}">${l}</button>`).join('')}
      <button data-act="orderRepair" ${s.ai.orderCooldown > 0 ? 'disabled' : ''}>Ordre : répare-la</button></div>`;
  }
  const spent = t.path.reduce((sum, id) => sum + (def.nodes.find((n) => n.id === id)?.cost ?? 0), 0);
  html += `<div class="section">Actions</div><div class="chips">
    <button class="danger" data-act="sell">Vendre (+${salvageValue(t, G.sellRatio)})</button>
    ${t.path.length ? `<button data-act="respec">Respécialiser (${Math.floor(spent * G.respecRefund) - G.respecCost >= 0 ? '+' : ''}${Math.floor(spent * G.respecRefund) - G.respecCost})</button>` : ''}
    <button data-act="move">Déplacer (-${Math.ceil(t.invested * G.moveCostRatio)})</button></div>`;
  return html;
}

const HERO_DELTAS: [keyof HeroStats, string, (v: number) => string, boolean?][] = [
  ['maxHp', 'PV', fmt], ['speed', 'Vitesse', (v) => v.toFixed(1)], ['carryCap', 'Charge', fmt], ['repairRate', 'Réparation', (v) => `${fmt(v)}/s`],
  ['repairRange', 'Portée de réparation', (v) => v.toFixed(1)], ['harvestMult', 'Récolte', (v) => `×${v}`], ['repairCostMult', 'Coût des réparations', (v) => `×${v}`, true],
  ['wearMult', 'Usure', (v) => `×${v}`, true], ['damage', 'Blaster', fmt], ['attackRange', 'Portée de tir', (v) => v.toFixed(1)],
  ['attackCooldown', 'Délai de tir', (v) => `${v.toFixed(2)} s`, true], ['attackSplash', 'Zone', (v) => v.toFixed(1)], ['regen', 'Régénération', (v) => `${v}/s`],
];
function heroTreePanel(s: GameState): string {
  const owned = s.hero.upgrades.map((id) => HERO_NODES.find((n) => n.id === id)?.name ?? id);
  const ups = availableHeroUpgrades(s.hero.upgrades);
  const cur = heroStats(s.hero.upgrades, s.hero.perks);
  const tiles = [statTile(fmt(cur.maxHp), 'PV'), statTile(cur.speed.toFixed(1), 'vitesse'), statTile(fmt(cur.carryCap), 'charge'), statTile(`${fmt(cur.damage)}`, `blaster · ${cur.attackRange.toFixed(1)}`)];
  const cards = ups.map((n) => {
    const next = heroStats([...s.hero.upgrades, n.id], s.hero.perks);
    const chips = HERO_DELTAS.filter(([k]) => Math.abs((cur[k] as number) - (next[k] as number)) > 1e-9)
      .map(([k, label, f, low]) => `<span class="chip ${(low ? next[k] < cur[k] : next[k] > cur[k]) ? 'up' : 'down'}">${label} ${f(cur[k] as number)} → ${f(next[k] as number)}</span>`).join('');
    const poor = s.scrap < n.cost;
    return `<button class="up" data-act="heroUpgrade" data-id="${n.id}" ${poor ? 'disabled' : ''}><span class="uphead"><b>${n.name}</b><em class="${poor ? 'poor' : ''}">${n.cost}</em></span><small>${n.desc}</small><span class="deltas">${chips}</span>${poor ? `<small class="need">Il manque ${Math.ceil(n.cost - s.scrap)}</small>` : ''}</button>`;
  }).join('');
  return `<div class="panel-head"><h3>Améliorations du héros <span class="pips">${'●'.repeat(s.hero.upgrades.length)}${'○'.repeat(3 - s.hero.upgrades.length)}</span></h3><button data-act="close">✕</button></div>
    ${owned.length ? `<div class="crumbs">${owned.join(' › ')}</div>` : ''}
    <div class="tiles">${tiles.join('')}</div>
    <div class="hint">${ups.length > 1 ? 'Choisis une voie : les autres seront fermées. ' : ''}Payé sur le stock commun.${role === 'strategist' ? ' L’IA utilise le héros amélioré.' : ''}</div>
    ${ups.length ? `<div class="ups">${cards}</div>` : '<div class="muted">Arbre terminé.</div>'}`;
}

const LEVELS: [number, string][] = [[0, 'Coupé'], [0.35, 'Bas'], [0.7, 'Moyen'], [1, 'Fort']];
/** Son, musique et qualité des effets visuels (enregistrés sur l'appareil). */
function settingsHtml(): string {
  const row = (key: 'sfx' | 'music', label: string) =>
    `<div class="setrow"><span>${label}</span><div class="chips">${LEVELS.map(([v, n]) => `<button class="mini ${Math.abs(audio.settings[key] - v) < 0.01 ? 'on' : ''}" data-act="vol" data-kind="${key}" data-id="${v}">${n}</button>`).join('')}</div></div>`;
  const q = scene?.effects?.quality ?? 'high';
  return `${row('sfx', 'Bruitages')}${row('music', 'Musique')}
    <div class="setrow"><span>Effets visuels</span><div class="chips"><button class="mini ${q === 'high' ? 'on' : ''}" data-act="fxq" data-id="high">Élevés</button><button class="mini ${q === 'low' ? 'on' : ''}" data-act="fxq" data-id="low">Réduits</button></div></div>`;
}

function menuPanel(s: GameState): string {
  const slots = lobby!.slots
    .map((sl) => {
      const who = sl.status === 'human' ? esc(sl.name ?? '') : sl.status === 'ai' ? 'IA' : sl.status === 'reconnecting' ? 'reconnexion…' : 'libre';
      const btn = role === sl.role
        ? `<button data-act="release">${sl.role === 'hero' ? "Rendre la main à l'IA" : 'Quitter ce rôle'}</button>`
        : sl.status === 'ai' || sl.status === 'open' ? `<button data-act="take" data-id="${sl.role}">${sl.status === 'ai' ? "Remplacer l'IA" : 'Prendre'}</button>` : '';
      return `<div class="field"><span><b>${ROLE_NAME[sl.role]}</b> · ${who}</span>${btn}</div>`;
    })
    .join('');
  // Relancer : le stratège à tout moment, les autres joueurs seulement une fois la base tombée.
  const canRestart = role !== null && (role === 'strategist' || s.phase === 'over');
  return `<div class="panel-head"><h3>Menu · partie ${lobby!.code}</h3><button data-act="close">✕</button></div>
    <details class="guide"><summary>Modules (${s.modules.length}) et compétences</summary>
      ${s.modules.map(id => `<p><b>${MODULES[id].name}</b> · ${id === 'shield' && s.shieldSpent ? 'Utilisé' : MODULES[id].desc}</p>`).join('')}
      ${Object.values(SKILLS).map(k => `<p><b>${k.name} · ${k.cooldown} s</b> · ${k.desc}</p>`).join('')}
    </details>
    ${slots}<div class="chips"><button data-act="share">Inviter un joueur</button>${canFullscreen ? `<button data-act="fullscreen">${fsLabel()}</button>` : ''}</div>
    <div class="section">Partie</div>
    <div class="chips">
      ${canRestart && !s.mission ? `<div class="section">Difficulté de la prochaine partie</div>${difficultyChips()}` : ''}
      ${canRestart ? (s.mission ? `<button data-act="restartSame">${confirmLabel('restartSame', 'Rejouer la mission')}</button>` : `<button data-act="restart">${confirmLabel('restart', 'Rejouer · nouvelle carte')}</button><button data-act="restartSame">${confirmLabel('restartSame', 'Rejouer · même carte')}</button>`) : ''}
      <button class="danger" data-act="home">${confirmLabel('home', 'Quitter vers l’accueil')}</button>
    </div>
    <div class="section">Réglages</div>${settingsHtml()}
    ${isIPhone && !isStandalone ? '<small>Plein écran sur iPhone : bouton Partager de Safari, puis « Sur l’écran d’accueil ».</small>' : ''}
    <small>Seed de la carte : ${lobby!.seed} · score : vague ${s.wave}</small>`;
}

/** Arbre d'amélioration complet d'un type de tour. Avec une tour précise, on voit sa voie et ce qu'elle peut encore acheter. */
function treeModal(type: TowerTypeId, towerId?: number): string {
  const def: TowerDef = TOWERS[type];
  const tower = towerId !== undefined ? state?.towers.find((t) => t.id === towerId && t.type === type) : undefined;
  const path = tower?.path ?? [];
  const last = path.length ? path[path.length - 1] : null;
  const pathTo = (id: string): string[] => {
    const out: string[] = [];
    for (let n: UpgradeNode | undefined = def.nodes.find((x) => x.id === id); n; n = n.parent ? def.nodes.find((x) => x.id === n!.parent) : undefined) out.unshift(n.id);
    return out;
  };
  const branch = (parent: string | null, depth: number): string => {
    const kids = def.nodes.filter((n) => n.parent === parent);
    if (!kids.length) return '';
    return `<ul>${kids
      .map((n) => {
        const cls = !tower ? '' : path.includes(n.id) ? 'chosen' : n.parent === last ? 'next' : 'locked';
        const bits = statBits(baseTowerStats({ type, path: pathTo(n.id) })).join(' · ');
        return `<li class="${cls}"><div class="n"><span class="lv">N${depth + 1}</span><b>${n.name}</b> <i>${n.cost}</i><small>${n.desc}</small><small class="bits">${bits}</small></div>${branch(n.id, depth + 1)}</li>`;
      })
      .join('')}</ul>`;
  };
  const baseBits = statBits(def.base).join(' · ');
  return `<div class="box tree"><div class="panel-head"><h3>${def.name}</h3><button data-act="treeClose">✕</button></div>
    <p class="muted">${def.desc} Une seule voie par tour : choisir une branche ferme les autres du même niveau.${tower ? ' <b>Vert</b> : ta voie · <b>jaune</b> : prochain achat · <b>grisé</b> : fermé.' : ''}</p>
    <div class="root"><span class="lv">N1</span><b>${def.name}</b> <i>${def.cost}</i><small class="bits">${baseBits}</small></div>
    <div class="tree-scroll">${branch(null, 1)}</div></div>`;
}

const ROLE: Record<TowerTypeId, string> = {
  canon: 'Polyvalent', givre: 'Ralentit en cône', baliste: 'Perce en ligne', foudre: 'Éclairs en chaîne', laser: 'Rayon qui monte', relais: 'Renforce les voisines', depot: 'Dépôt du héros',
};

function buildPanel(s: GameState, high: boolean): string {
  const allowed = missionById(s.mission?.id)?.towers;
  const ids = (Object.keys(TOWERS) as TowerTypeId[]).filter((id) => !allowed || allowed.includes(id));
  const cards = ids
    .map((id) => {
      const d = TOWERS[id];
      const price = towerPrice(id, s.perks);
      const poor = s.scrap < price;
      return `<button class="card build ${previewType === id ? 'previewing' : ''} ${poor ? 'poor' : ''}" data-act="build" data-id="${id}">
        <img src="${towerIcon(id)}" alt="" /><b>${d.name}</b><em>${price}</em><small>${ROLE[id]}</small></button>`;
    })
    .join('');
  let detail = '<div class="detail muted">Survole ou touche une tourelle pour voir sa zone de tir et ses détails.</div>';
  if (previewType) {
    const d = TOWERS[previewType];
    const b = d.base;
    const tiles = [statTile(String(b.maxHp), 'PV')];
    if (b.damage > 0) tiles.push(statTile(fmt(b.damage), 'dégâts'), statTile((high ? b.range * 1.2 : b.range).toFixed(1), `portée ${SHAPE_NAME[b.shape]}`), statTile((1 / b.cooldown).toFixed(1), 'tirs / s'));
    else if (b.auraRadius > 0) tiles.push(statTile(fmt(b.auraRadius), 'rayon d’aura'));
    const roots = d.nodes.filter((n) => n.parent === null).map((n) => n.name);
    const price = towerPrice(previewType, s.perks);
    const poor = s.scrap < price;
    detail = `<div class="detail"><div class="dhead"><img src="${towerIcon(previewType)}" alt="" /><div><b>${d.name}</b><div class="muted small">${d.desc}</div></div></div>
      <div class="tiles">${tiles.join('')}</div>
      <small>${combos[previewType] ?? ''} ${SYNERGIES.filter(x => x.tower === previewType).map(x => x.desc).join(' ')}</small>
      ${roots.length ? `<div class="muted small">Voies d’amélioration : ${roots.join(' · ')} <button class="mini" data-act="tree" data-id="${previewType}">Voir l’arbre</button></div>` : ''}
      <button class="primary" data-act="build" data-id="${previewType}" ${poor ? 'disabled' : ''}>${poor ? `Il manque ${Math.ceil(price - s.scrap)}` : `Poser · ${price}`}</button></div>`;
  }
  return `<div class="panel-head"><h3>Construire${high ? ' <span class="muted small">point haut : +20 % de portée</span>' : ''}</h3><button data-act="close">✕</button></div>
    <div class="cards">${cards}</div>${detail}`;
}

function renderPanel(s: GameState) {
  const el = $('panel');
  let html = '';
  if (panel?.kind === 'tower') {
    const t = s.towers.find((q) => q.id === (panel as { id: number }).id);
    if (t) html = towerPanel(s, t);
    else panel = null;
  } else if (panel?.kind === 'slot' && role === 'strategist') {
    if (s.towers.some((t) => t.slotId === (panel as { id: number }).id)) panel = null;
    else {
      html = buildPanel(s, map!.slots[panel.id].high);
    }
  } else if (panel?.kind === 'deposit') {
    html = `<div class="panel-head"><h3>Gisement (${s.deposits[panel.id]} restant)</h3><button data-act="close">✕</button></div>
      <button data-act="orderHarvest" ${s.ai.orderCooldown > 0 || s.deposits[panel.id] <= 0 ? 'disabled' : ''}>Ordre à l'IA : récolte ici</button>`;
  } else if (panel?.kind === 'path' && role === 'strategist') html = trapBuildPanel(s);
  else if (panel?.kind === 'trap') {
    const pid = panel.id;
    const t = s.traps.find((q) => q.id === pid);
    html = t ? trapPanel(s, t) : '';
    if (!t) panel = null;
  } else if (panel?.kind === 'heroTree') html = heroTreePanel(s);
  else if (panel?.kind === 'menu') html = menuPanel(s);
  else if (panel?.kind === 'wave') {
    if (s.nextWave && s.phase !== 'wave' && s.phase !== 'over') html = wavePanel(s);
    else panel = null;
  }
  if (movingTower !== null) html = `<div class="panel-head"><h3>Touche un emplacement libre pour y déplacer la tour</h3><button data-act="close">✕</button></div>`;
  el.hidden = html === '' || aiPanelOpen;
  render(el, html);
}

/** Pièges : choix sur une case du chemin (stratège). */
function trapBuildPanel(s: GameState): string {
  const head = `<div class="panel-head"><h3>Piège sur le chemin</h3><button data-act="close">✕</button></div>`;
  const ok = s.traps.length < TRAP_CONFIG.maxTraps;
  const cards = (Object.keys(TRAPS) as TrapTypeId[])
    .map((id) => {
      const d = TRAPS[id];
      const price = trapPrice(id, s.perks);
      const poor = s.scrap < price;
      return `<button class="up" data-act="buildTrap" data-id="${id}" ${poor || !ok ? 'disabled' : ''}><span class="uphead"><b>${d.name}</b><em class="${poor ? 'poor' : ''}">${price}</em></span><small>${d.desc}</small>${poor ? `<small class="need">Il manque ${Math.ceil(price - s.scrap)}</small>` : ''}</button>`;
    })
    .join('');
  return `${head}<div class="hint">Le héros (ou l'IA) va le construire sur place. ${s.traps.length}/${TRAP_CONFIG.maxTraps} pièges.</div><div class="ups">${cards}</div>
`;
}

function trapPanel(s: GameState, t: TrapState): string {
  const d = TRAPS[t.type];
  const status = t.built < 1 ? `En attente de construction · ${Math.round(t.built * 100)} %` : t.hp <= 0 ? 'Épuisé : le héros doit le réarmer' : t.type === 'barricade' ? `${Math.ceil(t.hp)}/${t.maxHp} PV` : t.type === 'pieux' ? `Usure : ${Math.round((1 - t.hp / t.maxHp) * 100)} %` : 'Armée';
  const rearm = Math.ceil(d.cost * d.rearmRatio);
  const refund = Math.floor(t.invested * (t.built >= 1 ? TRAP_CONFIG.sellRatio : 1));
  const heroBtn = role === 'hero' && (t.built < 1 || t.hp < t.maxHp)
    ? `<button class="primary" data-act="workTrap">${t.built < 1 ? 'Construire' : t.hp <= 0 ? `Réarmer (${rearm})` : 'Réparer'}</button>`
    : '';
  return `<div class="panel-head"><h3>${d.name}</h3><button data-act="close">✕</button></div>
    <div class="muted small">${d.desc}</div><div class="tiles">${statTile(status, 'état')}</div>${heroBtn}
    ${role === 'strategist' ? `<div class="chips"><button class="danger" data-act="removeTrap">Démonter (+${refund})</button></div><small>Réarmement : ${rearm} ressources, par le héros.</small>` : ''}`;
}

/** Panneau de commandement de l'IA. Construit une seule fois pour ne pas gêner les curseurs. */
function renderAiPanel(s: GameState) {
  const el = $('ai-panel');
  const show = aiPanelOpen && role === 'strategist' && s.heroController === 'ai';
  el.hidden = !show;
  if (!show) return;
  if (!el.dataset.built) {
    el.dataset.built = '1';
    el.innerHTML = `<div class="panel-head"><h3>Piloter l'IA du héros</h3><button data-act="ai">✕</button></div>
      <div class="field"><span>Budget de réparation</span><b id="ai-budget-v"></b><input id="ai-budget" type="range" min="0" max="100" step="5" /></div>
      <small id="ai-spent"></small>
      <div class="field"><span>Réparer sous</span><b id="ai-thr-v"></b><input id="ai-thr" type="range" min="10" max="100" step="5" /></div>
      <div class="section">Posture</div>
      <div class="chips" id="ai-posture"></div>
      <div class="section">Ordres directs</div>
      <div class="chips"><button data-act="orderRetreat" id="ai-retreat">Recule à la base</button></div>
      <small>Pour « répare » ou « récolte ici », touche une tour ou un gisement.</small>`;
    $<HTMLInputElement>('ai-budget').addEventListener('change', (e) => cmd({ c: 'aiSettings', settings: { repairBudgetPct: Number((e.target as HTMLInputElement).value) / 100 } }));
    $<HTMLInputElement>('ai-thr').addEventListener('change', (e) => cmd({ c: 'aiSettings', settings: { repairThreshold: Number((e.target as HTMLInputElement).value) / 100 } }));
    for (const id of ['ai-budget', 'ai-thr']) $<HTMLInputElement>(id).addEventListener('input', (e) => ($(`${id}-v`).textContent = `${(e.target as HTMLInputElement).value} %`));
  }
  const sync = (id: string, value: number) => {
    const input = $<HTMLInputElement>(id);
    if (document.activeElement === input) return;
    input.value = String(Math.round(value * 100));
    $(`${id}-v`).textContent = pct(value);
  };
  sync('ai-budget', s.ai.repairBudgetPct);
  sync('ai-thr', s.ai.repairThreshold);
  $('ai-spent').textContent = `Dépensé depuis le début de la phase : ${Math.round(s.ai.spent)} / ${s.ai.allowance}. Au-delà, l'IA attend ton ordre.`;
  const postures = [['prudente', 'Prudente'], ['equilibree', 'Équilibrée'], ['agressive', 'Agressive']];
  render($('ai-posture'), postures.map(([p, l]) => `<button data-act="posture" data-id="${p}" class="${s.ai.posture === p ? 'on' : ''}">${l}</button>`).join(''));
  $<HTMLButtonElement>('ai-retreat').disabled = s.ai.orderCooldown > 0;
}

const SOURCE_NAME: Record<string, string> = { boom: 'Réaction en chaîne', hero: 'Héros', competence: 'Compétences', piege: 'Pièges' };
const sourceName = (k: string) => SOURCE_NAME[k] ?? TOWERS[k as TowerTypeId]?.name ?? k;
const duration = (sec: number) => `${Math.floor(sec / 60)} min ${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Courbe des PV de la base, vague après vague. */
function hpCurve(values: number[], max: number): string {
  if (values.length < 2) return '';
  const W = 280;
  const H = 70;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - (v / max) * (H - 6) - 3).toFixed(1)}`).join(' ');
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="0,${H} ${pts} ${W},${H}" fill="#35e0ff22" stroke="none"/><polyline points="${pts}" fill="none" stroke="#35e0ff" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
}

/** Bilan de fin de partie : chiffres clés, meilleure tour, dégâts par source, courbe de la base. */
function summaryHtml(s: GameState): string {
  const st = s.stats;
  const waves = Math.max(0, s.wave - (s.won ? 0 : 1));
  const srcs = Object.entries(st.bySource).filter(([, v]) => v.damage > 0).sort((a, b) => b[1].damage - a[1].damage);
  const top = srcs[0]?.[1].damage || 1;
  const best = st.best;
  const bestNames = best ? best.path.map((id) => TOWERS[best.type].nodes.find((n) => n.id === id)?.name ?? id) : [];
  const maxHp = Math.max(G.baseHp, ...st.baseHpByWave);
  const gain = lobby && map ? award(`${lobby.code}:${map.requestedSeed}:${Math.round(s.time)}`, s) : null;
  const mission = missionById(s.mission?.id);
  return `<h2>${s.won ? 'Victoire !' : 'La base est tombée'}</h2>
    ${mission ? `<div class="mission-res"><b>${mission.name}</b><span class="stars big">${'★'.repeat(gain?.stars ?? 0)}${'☆'.repeat(3 - (gain?.stars ?? 0))}</span><small>${s.won ? (gain && gain.stars < 3 ? 'Base intacte pour 3 étoiles.' : 'Mission parfaite !') : `Objectif : ${mission.waves} vagues.`}</small></div>` : ''}
    ${gain ? `<div class="gain">◆ +${gain.shards} éclats${gain.newStars ? ` (dont ${gain.newStars * 5} pour les étoiles)` : ''} · total ${profile.shards}</div>` : ''}
    <div class="tiles">${statTile(String(waves), waves > 1 ? 'vagues tenues' : 'vague tenue')}${statTile(String(st.kills), 'ennemis éliminés')}${statTile(String(s.bossesKilled), 'boss')}${statTile(duration(s.time), 'durée')}</div>
    ${best ? `<div class="mvp"><img src="${towerIcon(best.type)}" alt="" /><div><small>Meilleure tour</small><b>${TOWERS[best.type].name}</b>${bestNames.length ? `<div class="crumbs">${bestNames.join(' › ')}</div>` : ''}<span class="muted small">${fmt(best.dealt)} dégâts · ${best.kills} éliminations</span></div></div>` : ''}
    <div class="section">Dégâts par source</div>
    <div class="bars">${srcs.map(([k, v]) => `<div class="barrow"><span>${sourceName(k)}</span><i style="width:${Math.max(3, (v.damage / top) * 100).toFixed(0)}%"></i><b>${fmt(v.damage)}</b></div>`).join('') || '<div class="muted">Aucun dégât.</div>'}</div>
    <div class="section">Base</div>${hpCurve([maxHp, ...st.baseHpByWave], maxHp)}
    <div class="muted small">Héros : ${fmt(st.harvested)} ressources rapportées · ${st.towersBuilt} tours construites · ${fmt(st.spent)} dépensées · ${st.leaks} ennemis passés · menace max ×${(st.maxThreat ?? 1).toFixed(2)} · ${DIFFICULTIES[s.difficulty ?? 'difficile'].name} · seed ${lobby?.seed ?? '?'}</div>`;
}

function nextMissionBtn(s: GameState): string {
  if (role !== 'strategist' || !s.won || !s.mission) return '';
  const i = MISSIONS.findIndex((m) => m.id === s.mission!.id);
  const next = MISSIONS[i + 1];
  return next ? `<button class="primary" data-act="nextMission" data-id="${next.id}">Mission suivante : ${next.name}</button>` : '';
}

function summaryText(s: GameState): string {
  const st = s.stats;
  const best = st.best ? `${TOWERS[st.best.type].name} (${fmt(st.best.dealt)} dégâts)` : '—';
  return `Boulon & le Dôme · ${s.won ? 'Victoire' : `${Math.max(0, s.wave - 1)} vagues tenues`} en ${DIFFICULTIES[s.difficulty ?? 'difficile'].name} · ${st.kills} ennemis · ${s.bossesKilled} boss · meilleure tour : ${best} · ${location.origin}`;
}

function renderModal(s: GameState) {
  const el = $('modal');
  let html = '';
  if (s.phase === 'over') {
    html = `<div class="box summary">${summaryHtml(s)}
      <div class="stack">${nextMissionBtn(s)}<button data-act="shareSummary">Partager le bilan</button>${role ? (s.mission ? `<button data-act="restartSame">Rejouer la mission</button>` : `<button class="primary" data-act="restart">Rejouer · nouvelle carte</button><button data-act="restartSame">Rejouer · même carte</button>`) : '<p class="muted">Un joueur du salon peut relancer la partie.</p>'}
      <button data-act="home">Retour à l’accueil</button></div></div>`;
  } else if (s.rewardChoices && role === 'strategist') {
    html = `<div class="box draft"><div class="genre">Vague ${s.wave} terminée</div><h2>Choisis un bonus</h2><p>Premier choix automatique dans <small class="cd">${Math.ceil(s.phaseTimer)} s</small></p><div class="draft-options">${s.rewardChoices
      .map((id) => `<button data-act="reward" data-id="${id}"><span>${id in MODULES ? 'Module · cette partie' : id === 'tactique' ? 'Entraînement' : 'Immédiat'}</span><b>${REWARDS[id].name}</b><small>${REWARDS[id].desc}</small></button>`)
      .join('')}</div></div>`;
  }
  else if (treeView) html = treeModal(treeView.type, treeView.towerId);
  el.hidden = html === '';
  render(el, html);
}

// Souris : survoler un bouton de construction montre sa portée sur l'emplacement choisi.
$('game').addEventListener('mouseover', (ev) => {
  if (panel?.kind !== 'slot') return;
  const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button.build.card');
  const id = btn?.dataset.id as TowerTypeId | undefined;
  // On garde l'aperçu tant que la souris reste dans le panneau : le détail et le bouton « Poser » restent atteignables.
  if (!id || id === previewType) return;
  previewByTouch = false;
  setPreview(id);
  renderGame();
});

// Garde-fou d'affichage : si le navigateur a fait défiler la page (clavier, zoom), on la remet en place
// pour que le bandeau du haut et la barre du bas restent visibles.
function unscroll() {
  for (const el of [document.scrollingElement, document.body, $('game'), $('stage')]) {
    if (el && (el.scrollTop || el.scrollLeft)) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  }
}
setInterval(() => !$('game').hidden && unscroll(), 500);
window.visualViewport?.addEventListener('resize', () => !$('game').hidden && unscroll());
window.addEventListener('scroll', () => !$('game').hidden && unscroll());
// iOS ignore « user-scalable=no » : on bloque le zoom de la page au pincement.
document.addEventListener('gesturestart', (e) => e.preventDefault());

// Quand on quitte l'onglet ou la fenêtre, la partie se met en pause aussitôt.
function autoPause() {
  if (!state || state.phase === 'over' || !lobby || lobby.paused) return;
  net.send({ m: 'pause', on: true });
}
document.addEventListener('visibilitychange', () => (document.hidden ? autoPause() : state && state.phase !== 'over' && keepAwake(true)));
// Une perte de focus due au passage en plein écran n'est pas un départ.
window.addEventListener('blur', () => performance.now() - fsChangedAt > 1500 && autoPause());
window.addEventListener('pagehide', autoPause);

// ---------------------------------------------------------------- appuis fiables sur écran tactile
// Souris : l'action part à l'appui (réactif). Tactile : elle part au relâchement, seulement si le doigt n'a presque
// pas bougé — commencer à faire défiler un panneau avec le doigt posé sur un bouton n'achète plus rien.
let touchStart: { btn: HTMLButtonElement; x: number; y: number; at: number; id: number } | null = null;
/** Achats et ventes : sur écran tactile, il faut toucher deux fois le même bouton (le premier appui l'arme). */
const NEEDS_CONFIRM = new Set(['upgrade', 'heroUpgrade', 'sell', 'removeTrap', 'buildTrap', 'respec']);
let armedBuy: { key: string; at: number } | null = null;
const buyKey = (btn: HTMLElement) => `${btn.dataset.act}|${btn.dataset.id ?? ''}|${panel ? JSON.stringify(panel) : ''}`;
/** Juste après l'ouverture d'un panneau, on ignore les appuis dedans (le doigt qui l'a ouvert, un rebond). */
let panelOpenedAt = 0;

function applyArmed() {
  document.querySelectorAll('.armed').forEach((el) => el.classList.remove('armed'));
  if (!armedBuy || performance.now() - armedBuy.at > 4000) return;
  for (const el of document.querySelectorAll<HTMLElement>('#panel [data-act]')) if (buyKey(el) === armedBuy.key) el.classList.add('armed');
}

$('game').addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'mouse') return gameAction(ev, (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-act]'));
  const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
  touchStart = btn ? { btn, x: ev.clientX, y: ev.clientY, at: performance.now(), id: ev.pointerId } : null;
});
$('game').addEventListener('pointermove', (ev) => {
  if (touchStart && ev.pointerId === touchStart.id && Math.hypot(ev.clientX - touchStart.x, ev.clientY - touchStart.y) > 10) touchStart = null;
});
$('game').addEventListener('pointercancel', () => (touchStart = null));
$('game').addEventListener('pointerup', (ev) => {
  const t = touchStart;
  touchStart = null;
  if (!t || ev.pointerType === 'mouse' || ev.pointerId !== t.id) return;
  if (Math.hypot(ev.clientX - t.x, ev.clientY - t.y) > 10 || performance.now() - t.at > 900) return;
  // Le bouton a pu être redessiné entre-temps : on reprend celui qui est sous le doigt, s'il fait la même chose.
  const now = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLButtonElement>('[data-act]');
  const btn = now && now.dataset.act === t.btn.dataset.act && now.dataset.id === t.btn.dataset.id ? now : t.btn.isConnected ? t.btn : null;
  gameAction(ev, btn);
});

// Un seul gestionnaire pour toutes les actions de l'interface de jeu.
function gameAction(ev: PointerEvent, btn: HTMLButtonElement | null) {
  if (!btn || btn.disabled || !state) return;
  const touch = ev.pointerType !== 'mouse';
  if (touch && btn.closest('#panel') && performance.now() - panelOpenedAt < 350) return;
  if (touch && NEEDS_CONFIRM.has(btn.dataset.act ?? '')) {
    const key = buyKey(btn);
    if (!armedBuy || armedBuy.key !== key || performance.now() - armedBuy.at > 4000) {
      armedBuy = { key, at: performance.now() };
      audio.play('click');
      applyArmed();
      setTimeout(() => state && applyArmed(), 4100);
      return;
    }
    armedBuy = null;
    applyArmed();
  }
  // Le plein écran exige un « vrai » geste : il est traité sur le clic, pas sur l'appui.
  if (btn.dataset.act === 'fullscreen') return;
  ev.preventDefault();
  if (!['build', 'upgrade', 'sell', 'vol'].includes(btn.dataset.act ?? '')) audio.play('click');
  const id = btn.dataset.id ?? '';
  const towerId = panel?.kind === 'tower' ? panel.id : -1;
  switch (btn.dataset.act) {
    case 'close': movingTower = null; return select(null);
    case 'skill': cmd({ c: 'skill', id: id as SkillId }); break;
    case 'ready': cmd({ c: 'ready' }); break;
    case 'speed': net.send({ m: 'speed', speed: Number(id) }); break;
    case 'pause': net.send({ m: 'pause', on: !lobby!.paused }); break;
    case 'resume': net.send({ m: 'pause', on: false }); break;
    case 'speedCycle': {
      const mine = lobby!.slots.find((sl) => sl.role === role)?.speed ?? lobby!.speed;
      net.send({ m: 'speed', speed: SPEEDS[(SPEEDS.indexOf(mine) + 1) % SPEEDS.length] });
      break;
    }
    case 'ai': aiPanelOpen = !aiPanelOpen; break;
    case 'overview': scene?.toggleOverview(); break;
    case 'nextWave': return select(panel?.kind === 'wave' ? null : { kind: 'wave' });
    case 'contract': cmd({ c: 'contract', accept: id === 'yes' }); break;
    case 'menu': return select(panel?.kind === 'menu' ? null : { kind: 'menu' });
    case 'heroTree': return select(panel?.kind === 'heroTree' ? null : { kind: 'heroTree' });
    case 'deliver': cmd({ c: 'task', task: { kind: 'deliver' } }); break;
    case 'stop': cmd({ c: 'task', task: { kind: 'idle' } }); break;
    case 'build':
      // Sur écran tactile, un premier appui montre la portée ; le second pose la tour.
      if (panel?.kind === 'slot' && ev.pointerType !== 'mouse' && previewType !== id) { previewByTouch = true; setPreview(id as TowerTypeId); break; }
      if (panel?.kind === 'slot' && state.scrap < towerPrice(id as TowerTypeId, state.perks)) { previewByTouch = ev.pointerType !== 'mouse'; setPreview(id as TowerTypeId); toast(`Il manque ${Math.ceil(towerPrice(id as TowerTypeId, state.perks) - state.scrap)} ressources.`); break; }
      if (panel?.kind === 'slot') cmd({ c: 'build', slotId: panel.id, type: id as TowerTypeId });
      return select(null);
    case 'upgrade': cmd({ c: 'upgrade', towerId, nodeId: id }); break;
    case 'rotate': cmd({ c: 'rotate', towerId, facing: Number(id) }); break;
    case 'targeting': cmd({ c: 'targeting', towerId, mode: id as TowerState['targeting'] }); break;
    case 'priority': cmd({ c: 'aiPriority', towerId, priority: id as TowerState['aiPriority'] }); break;
    case 'orderRepair': cmd({ c: 'aiOrder', kind: 'repair', targetId: towerId }); break;
    case 'orderRetreat': cmd({ c: 'aiOrder', kind: 'retreat' }); break;
    case 'orderHarvest': if (panel?.kind === 'deposit') cmd({ c: 'aiOrder', kind: 'harvest', targetId: panel.id }); return select(null);
    case 'posture': cmd({ c: 'aiSettings', settings: { posture: id as GameState['ai']['posture'] } }); break;
    case 'sell': cmd({ c: 'sell', towerId }); return select(null);
    case 'respec': cmd({ c: 'respec', towerId }); break;
    case 'move': movingTower = towerId; toast('Touche un emplacement libre.'); break;
    case 'task': cmd({ c: 'task', task: { kind: btn.dataset.kind as 'repair' | 'reload' | 'recycle', towerId } }); return select(null);
    case 'heroUpgrade': cmd({ c: 'heroUpgrade', nodeId: id }); break;
    case 'reward': cmd({ c: 'reward', id: id as keyof typeof REWARDS }); break;
    case 'take': net.send({ m: 'take', role: id as Role }); return select(null);
    case 'release': net.send({ m: 'release' }); return select(null);
    case 'share': share(lobby!.code); break;
    case 'tree': treeView = { type: id as TowerTypeId, towerId: panel?.kind === 'tower' ? panel.id : undefined }; break;
    case 'treeClose': treeView = null; break;
    case 'restart':
    case 'vol':
      audio.settings[btn.dataset.kind as 'sfx' | 'music'] = Number(id);
      audio.save();
      audio.play('click');
      break;
    case 'fxq':
      if (scene?.effects) {
        scene.effects.quality = id === 'low' ? 'low' : 'high';
        saveFxQuality(scene.effects.quality);
        scene.applyFxQuality();
      }
      break;
    case 'buildTrap':
      if (panel?.kind === 'path') cmd({ c: 'trap', x: panel.x, y: panel.y, type: id as TrapTypeId });
      return select(null);
    case 'removeTrap':
      if (panel?.kind === 'trap') cmd({ c: 'removeTrap', trapId: panel.id });
      return select(null);
    case 'workTrap':
      if (panel?.kind === 'trap') cmd({ c: 'task', task: { kind: 'trap', trapId: panel.id } });
      return select(null);
    case 'nextMission':
      net.send({ m: 'mission', id: id as MissionId });
      net.send({ m: 'restart' });
      break;
    case 'shareSummary': {
      const text = summaryText(state);
      (navigator.share ? navigator.share({ title: 'Boulon & le Dôme', text }) : navigator.clipboard.writeText(text).then(() => toast('Bilan copié.'))).catch(() => toast(text));
      break;
    }
    case 'difficulty': net.send({ m: 'difficulty', level: id as Difficulty }); break;
    case 'restartSame':
      // En cours de partie, il faut confirmer ; une fois la base tombée, c'est direct.
      if (state.phase !== 'over' && !confirmed(btn.dataset.act)) break;
      net.send({ m: 'restart', sameMap: btn.dataset.act === 'restartSame' });
      return select(null);
    case 'home':
      if (state.phase !== 'over' && !confirmed('home')) break;
      return goHome();
  }
  renderGame();
}

$('game').addEventListener('click', (ev) => {
  if ((ev.target as HTMLElement).closest('[data-act="fullscreen"]')) toggleFullscreen();
});

// Clavier (ordinateur) : P ou Espace pour la pause, F pour le plein écran, Échap pour fermer un panneau.
window.addEventListener('keydown', (ev) => {
  if (!state || !lobby?.started || (ev.target as HTMLElement).tagName === 'INPUT') return;
  if (ev.key === 'p' || ev.key === 'P' || ev.key === ' ') {
    ev.preventDefault();
    if (role) net.send({ m: 'pause', on: !lobby.paused });
  } else if (ev.key === 'f' || ev.key === 'F') {
    if (canFullscreen) toggleFullscreen();
  } else if (ev.key === 'Escape') {
    treeView = null;
    movingTower = null;
    if (scene) scene.armed = null;
    select(null);
  }
});

// ---------------------------------------------------------------- démarrage

renderLobby();
// Rechargement de page en cours de partie : on revient dedans avec le même rôle.
const saved = loadSession();
const urlCode = /^\/join\/([A-Za-z0-9]{5})/.exec(location.pathname)?.[1]?.toUpperCase();
if (saved && urlCode === saved.code) {
  pendingName = saved.name;
  net.connect({ m: 'join', code: saved.code, name: saved.name, token: saved.token });
}
