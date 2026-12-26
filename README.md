# Boulon & le Dôme

Tower defense coopératif de science-fiction, vu de dessus.

Tower defense coopératif à 2 joueurs, jouable dans le navigateur (ordinateur et mobile).

- **Stratège** : pose les tours, choisit leurs voies d'amélioration et les pièges, pilote l'IA.
- **Héros-réparateur** : répare, ramasse, récolte, recharge, recycle. Joué par un humain **ou par l'IA**.
- **Une seule ressource** pour construire, améliorer et réparer.
- **Cartes aléatoires** à partir d'une seed, **vagues infinies**, un mini-boss (le Bélier, qui charge à deux reprises) aux vagues 5, 15, 25… et un boss toutes les 10 vagues.
- **6 tourelles** (Canon, Givre, Baliste, Bobine Tesla, Rayon focalisé, Relais tactique) + le Dépôt avancé, chacune avec un arbre d'amélioration à 4 niveaux et des voies exclusives ; le bouton « Voir l'arbre » les détaille.
- **Zones de tir variées** : circulaires ; le Canon à rails pivote à 360° et son trait transperce tous les ennemis alignés ; la zone s'affiche au clic sur une tour et avant la pose.
- **Campagne** : 6 missions à objectifs (vagues à tenir, budget serré, base fragile, tourelles imposées), notées de 1 à 3 étoiles ; chaque mission débloque la suivante.
- **Progression** : chaque partie rapporte des éclats qui achètent des talents (stratège et héros), gardés sur l'appareil du joueur.
- **Pièges** : barricade, mine et pieux posés sur le chemin par le stratège, construits, réparés et réarmés par le héros (ou l'IA).
- **Bilan de fin de partie** : meilleure tour, dégâts par source, courbe des PV de la base, partage.
- **Son et musique** synthétisés dans le navigateur (aucun fichier), musique qui suit l'intensité de la partie ; effets visuels (éclat, particules, chiffres de dégâts, tremblements) réglables dans le menu.
- **Tourelles, héros et ennemis plus expressifs** : chaque niveau d'amélioration change l'apparence de la tourelle (blindage, canons, bobines, dorures au niveau 4), le héros s'équipe au fil de ses améliorations, les ennemis se dandinent, givrent ou brûlent, et une aura signale boss et élites quand la menace monte. Les compétences du stratège (ralentir, foudre, surcharge) ont été retirées.
- **Héros combattant** : blaster automatique, arbre de 4 voies sur 3 niveaux (vitesse, réparation, récolte, combat) ; quand l'IA pilote, le stratège achète ses améliorations (bouton « Héros »).
- **Mobile** : actions au relâchement du doigt (faire défiler un panneau n'achète plus rien), achats et ventes confirmés par un second appui, lancement de vague dans la barre du bas.
- **Directeur de menace** : tant que la défense ne laisse rien approcher, les vagues suivantes grossissent (affiché « ☠ ×1,4 » dans le bandeau) ; quand la base encaisse, la pression redescend, jamais sous le plancher du niveau choisi.
- **4 biomes** selon la carte (prairie alien, désert, toundra, volcan) : sol nuancé, route continue aux bords lumineux, lisière de végétation, halos, ombres de nuages et poussières en suspension.
- **3 niveaux de difficulté** (Normal, Difficile par défaut, Cauchemar), choisis par le stratège dans le salon ou pour la partie suivante.
- **Prime de fin de vague** croissante ; la partie se met en pause dès qu'on quitte l'onglet ou la fenêtre.
- **Dépôt avancé** : bâtiment où le héros décharge ses ressources sans retourner à la base.
- **Plein écran** : la carte occupe tout l'écran et l'interface se range autour du terrain, sans le recouvrir. Téléphone couché : informations à gauche, commandes à droite. Téléphone debout : la carte se dresse à la verticale (`client/src/flip.ts` échange les axes à l'affichage seulement). Le plein écran se lance avec la partie sur les écrans tactiles, sauf si le joueur l'a quitté avec le bouton.
- **Solo sur l'appareil** : une partie solo tourne dans le navigateur (`Net.connectLocal`), avec le même code que le serveur (`shared/src/room.ts`). Aucun réseau en jeu, reprise après fermeture. « Inviter un ami » envoie la partie en cours au serveur, qui la continue en ligne.
- **Accueil** : posé sur le terrain de la prochaine partie, avec une bataille de démonstration (`client/src/demo.ts`). « Jouer » y entre sans redessiner le décor.
- **L'essaim s'adapte** (dès la vague 5) : la composition des vagues penche vers ce que la défense gère mal, et le jeu prévient. Réglages : `ADAPT` dans `enemies.ts`.
- **Cible prioritaire** : toucher un ennemi le désigne à toutes les tours qui peuvent l'atteindre ; le toucher encore annule.
- **Départ immédiat** : une tourelle est offerte et la première vague part seule au bout de 4 s. Rythme : `gameSpeed`, `firstPrep`, `interDuration` dans `game.ts` ; les retardataires d'une vague pressent le pas (`rush` dans `enemies.ts`).
- **Fusion** : glisser une tourelle sur une autre (ou « Gérer › Fusionner avec »). La tour restante garde les deux armes, +25 % de dégâts, 15 combinaisons nommées. Définitif. Réglages : `FUSION` dans `fusion.ts`.
- **Évolution finale** (niveau 4) : la tourelle lance seule une attaque ultime propre à son type, au plus toutes les 10 s. Réglages : `ULTIMATE`.
- **Chaînes d'éliminations** : les éliminations rapprochées rapportent des ressources aux paliers 8, 15, 25, 40 et 60. Réglages : `CHAIN`.
- **Sensations** : ralenti et coup de zoom à la mort d'un boss, vibrations sur Android (désactivables dans les réglages ; Safari sur iPhone ne les propose pas).
- **Meneurs** (dès la vague 3) : ils accélèrent leur troupe et lui épargnent la moitié des dégâts ; leur mort la foudroie et la ralentit. La cible désignée subit 50 % de dégâts en plus. Réglages : `LEADER` et `MARK_BONUS` dans `enemies.ts`.
- **Ennemis volants** (Guêpe dès la vague 4, Frelon dès la vague 9) : ils vont droit vers la base, ignorent la route et les pièges. Le Canon à plasma ne les touche qu'en voie Précision ou Rafale ; les autres tourelles les touchent.
- **Prochaine vague annoncée** : icônes et nombres avant le lancement, détail d'un appui. **Contrats** une vague sur trois (hors boss) : vague durcie contre une prime, versée si le Dôme ne perd aucun PV. **Prime de lancement anticipé** : 0,8 ressource par seconde d'attente abandonnée.
- **Fluidité** : décor dessiné une seule fois à la finesse utile, chiffres de dégâts en police bitmap, et allègement automatique (éclat, résolution, effets) si l'appareil passe sous 38 images par seconde.
- **Unités animées** : pattes, chenilles, ailes, rotors et réacteurs, 8 images par cycle ; ombres au sol indépendantes de la rotation ; les ennemis se répartissent sur la largeur de la route. Vues de loin, elles sont dessinées un peu plus grandes que leur case.
- **15 types d'ennemis** variés en vitesse, taille, blindage et attaque (essaim, artilleur qui s'arrête pour tirer, sapeur kamikaze, soigneur, blindé, golem…) et 3 boss.
- **Menu de partie** : rejouer (nouvelle carte ou même carte), quitter vers l'accueil, plein écran (touche F).
- **Code de partie** à 5 caractères : on rejoint avant le lancement, ou en cours de partie pour remplacer l'IA.

## Modules, synergies et compétences

Toutes les deux vagues, hors fin de mission, le stratège choisit une carte parmi trois. Le premier choix est appliqué si le compte à rebours expire. Les sept modules durent jusqu’à la fin de la partie. Une fois la réserve presque épuisée, les anciennes récompenses complètent le tirage. Le menu indique les modules actifs et les compétences.

| Action de Boulon | Effet | Recharge |
| --- | --- | --- |
| Dash | Triple la vitesse sur le trajet en cours pendant 0,6 s | 5 s |
| IEM | Immobilise les ennemis dans un rayon de 3 cases pendant 2 s. Ils peuvent toujours tirer. | 25 s |
| Drone | Répare la tour non détruite ayant perdu le plus de PV dans un rayon de 3 cases, à 12 PV/s pendant 10 s | 45 s |

Le pilote humain de Boulon déclenche les compétences. Quand l’IA pilote, le stratège les contrôle. La recharge est conservée lors d’un changement de pilote.

Les liens verts sur une tour sélectionnée indiquent les bonus des voisines actives à 1,5 case ou moins. Un relais voisin offre un rebond Tesla supplémentaire. Les effets suivants dépendent de la cible et fonctionnent même si les tours sont éloignées.

- Le givre permet au plasma de projeter des éclats (35 % des dégâts à 1,2 case), à la Tesla de gagner un rebond ou aux rails de prolonger leur tir de 1,5 case. Le plasma consomme le givre pour les combos sans annuler le ralentissement.
- Le rayon marque sa cible pendant deux secondes. Le prochain tir de plasma ignore alors le blindage et le bouclier et consomme la marque.

## Lancer en local

Il faut Node.js 20 ou plus.

```bash
npm install
npm run build     # compile le client
npm start         # serveur + client sur http://localhost:3000
```

En développement, avec rechargement automatique (deux terminaux) :

```bash
npm run dev:server   # serveur de jeu, port 3000
npm run dev:client   # client Vite, http://localhost:5173
```

Tests et vérification des types :

```bash
npm test
npm run typecheck
```

## Déployer

Un seul service à héberger : le serveur Node sert aussi le client compilé et les WebSockets (`/ws`).

- **Sur Vercel** : `vercel.json` est prêt. Le client est servi en statique et les WebSockets passent par la fonction `api/ws.js`, générée par `npm run build:api` à partir de `server/src/vercel.ts`. Limites propres à Vercel : les parties vivent dans la mémoire d'une instance de fonction ; si Vercel en démarre une autre, le client renvoie automatiquement la dernière sauvegarde reçue et la partie reprend, et chaque connexion est renouvelée au bout de la durée maximale de la fonction (le client se reconnecte tout seul).
- **Avec Docker** (Railway, Fly.io, Render, VPS) : c'est l'option la plus fiable pour des parties longues. : le `Dockerfile` à la racine suffit. Le port vient de la variable `PORT` (3000 par défaut).
- **Sans Docker** : `npm ci && npm run build && npm start`.

À savoir : les parties sont en mémoire, donc **une seule instance** (pas de répartition de charge), et un redémarrage du serveur termine les parties en cours. Derrière un proxy, il faut laisser passer les WebSockets.

## Organisation du code

| Dossier | Rôle |
| --- | --- |
| `shared/` | Simulation déterministe, génération et validation de carte, IA du héros, protocole, **données d'équilibrage** |
| `server/` | Parties à plusieurs : WebSocket et boucle à 20 ticks/s autour des salons de `shared/src/room.ts` |
| `client/` | Phaser 3 pour la carte, HTML pour le lobby, le bandeau et les panneaux |

Le serveur fait autorité : les clients envoient des intentions, la simulation les valide. Humain et IA envoient les mêmes commandes, ce qui les rend interchangeables : remplacer l'IA revient à changer qui commande le héros, son état ne bouge pas.

## Équilibrage

Tout se règle dans `shared/src/config/`, sans toucher au code :

| Fichier | Contenu |
| --- | --- |
| `towers.ts` | Tours, arbres d'amélioration à branches exclusives, synergies |
| `fusion.ts` | Fusions, attaques ultimes, chaînes d'éliminations |
| `enemies.ts` | Ennemis, boss, formules de montée en puissance des vagues |
| `game.ts` | Économie, réparation et usure, héros et son arbre, pièges, récompenses |
| `contracts.ts` | Contrats, primes, prime de lancement anticipé |
| `map.ts` | Taille de carte, chemins, emplacements, gisements, critères de validité |
| `sim/ai.ts` | Réglages des trois postures de l'IA (`POSTURES`) |

Valeurs de départ, à ajuster en jouant :

- Budget de la vague n : `28 × 1,11^(n-1)`, plafonné à 60 ennemis (le surplus devient des PV).
- PV des ennemis : `×1,07` par vague jusqu'à la vague 40, puis `×1,035`.
- Attaque des ennemis : `×1,03` par vague, plafonnée à ×6. Primes : `×1,04`, plafonnées à ×5.
- Boss toutes les 10 vagues, PV `×1,9` à chaque apparition, avec une barre de vie dédiée.
- Réparer 100 % d'une tour coûte 80 % de ce qui a été investi dedans, et retire 6 % de ses PV max.
- Pendant une vague, la réparation plafonne à 70 % des PV ; entre deux vagues, elle est complète.
- 40 % de la prime va directement au stock, 60 % tombe au sol et doit être ramassée par le héros.

Ces chiffres n'ont pas encore été réglés par des parties réelles. Le jeu tourne de base à 1,2 fois le temps réel (`gameSpeed`). Les vitesses x1,5, x2 et x3 s'ajoutent par-dessus, et ne s'appliquent que si tous les joueurs humains les demandent.
- Remise en route du héros après sa chute : 8 s, puis `30 + 5 × vague` ressources sur le stock commun ; sans les moyens, il attend.

## Limites connues du prototype

- Pas de pause ni de ralenti à l'arrivée d'un nouveau joueur.
- Le « changement de mode » d'une tour se limite au choix de la cible.
- Le chemin des ennemis n'est pas modifiable par les joueurs.
- Illustrations originales en SVG (`client/src/art/`). Les planches d'animation (`client/src/art/anim/`) sont générées : après avoir modifié un dessin d'unité, lancer `node tools/art/animate.mjs`.
- Plein écran : indisponible sur iPhone (limite de Safari) ; ajouter le jeu à l'écran d'accueil (PWA) donne le même effet.
- Sur téléphone : glisser pour déplacer la carte, pincer pour zoomer.
