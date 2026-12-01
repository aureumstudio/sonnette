# Sonnette en ligne — brief du projet

> Document de passation pour Claude Code. Il décrit le projet de A à Z : le but, ce qui existe déjà, les choix de design validés, et la prochaine fonctionnalité à développer (**sons aléatoires**).
> Langue du projet : **français** (interface, textes, commentaires).

---

## 1. Le concept

Un site web avec **un seul gros bouton**.
- **N'importe quel visiteur** qui ouvre le site peut appuyer sur le bouton.
- À chaque appui, **la personne connectée en admin est prévenue en temps réel** : un son se joue sur sa page admin et elle reçoit une notification push sur son téléphone ou son ordinateur, même onglet fermé.
- **Nouveau (à développer) :** le son joué est **tiré au hasard parmi une trentaine de bruits**.

En résumé : une sonnette en ligne où chaque appui déclenche un bruit aléatoire chez l'admin.

---

## 2. Stack technique

- **Node.js** (testé en v22), sans framework front, en HTML/CSS/JS vanilla.
- **Express 5** pour servir les fichiers statiques.
- **Socket.io 4** pour le temps réel entre visiteurs, serveur et admin.
- **web-push** pour les notifications push (protocole Web Push, clés VAPID).
- **Stockage** : fichiers JSON dans `data/`, sans base de données.
- Lancement : `npm install` puis `ADMIN_PASSWORD=xxx npm start`, sur le port 3000 par défaut.

### Arborescence actuelle
```
sonnette/
├── server.js            # serveur Express + Socket.io + Web Push
├── package.json         # dépendances : express, socket.io, web-push
├── README.md            # instructions de lancement / déploiement
├── CLAUDE.md            # ce document
├── data/                # (créé au lancement, ignoré par git)
│   ├── vapid.json       # clés VAPID générées si absentes des variables d'env
│   └── subscriptions.json  # appareils abonnés au push
└── public/
    ├── index.html       # page VISITEUR : le bouton
    ├── admin.html       # page ADMIN : connexion, son, push, historique
    ├── sw.js            # service worker (réception des push)
    ├── manifest.json    # PWA (nécessaire pour le push sur iPhone)
    ├── icon-192.png, icon-512.png, apple-touch-icon.png, badge-96.png
    └── sounds/          # dossier des sons (à remplir, voir §6)
```

---

## 3. Fonctionnement actuel (déjà codé et testé)

### Page visiteur `/` (`public/index.html`)
- Fond **blanc** uni, et un seul **bouton rond jaune** au centre. Aucun texte à part un petit indicateur en bas.
- Indicateur en bas : un point vert « En ligne » si au moins un admin écoute (onglet ouvert ou appareil abonné au push), sinon un point gris « Absent ».
- À l'appui :
  - le bouton s'enfonce (effet de touche physique : il descend et son ombre s'écrase) ;
  - deux ondes gris clair partent autour du bouton ;
  - le téléphone vibre légèrement (`navigator.vibrate(30)`) ;
  - un **anneau gris clair** fait le tour du bouton pendant 3 secondes, le temps du délai anti-spam.
- Le visiteur n'a **pas de champ prénom** (il a été retiré), donc les sonneries sont anonymes.
- Le visiteur **n'entend aucun son** : le son est uniquement côté admin.

### Page admin `/admin` (`public/admin.html`)
- Connexion par **mot de passe** (variable d'env `ADMIN_PASSWORD`, `admin123` par défaut). Le mot de passe est mémorisé dans `localStorage` pour la reconnexion automatique.
- Bouton **« Activer le son »** à cliquer une fois : les navigateurs bloquent l'audio sans geste de l'utilisateur.
- **Compteur** des sonneries reçues et **historique** (nom ou « Anonyme », heure).
- **Choix du son**, actuellement : « Son du site » (`public/sounds/notification.mp3`), des sons synthétisés en Web Audio (ding-dong, cloche, buzzer, bip triple) et « Fichier perso ». Le fichier perso est envoyé depuis l'appareil et gardé dans `localStorage` s'il fait moins de 2 Mo. → **Ce menu sera remplacé par le mode aléatoire (§6).**
- **Volume** réglable.
- **Alerte plein écran** à chaque sonnerie :
  - une pastille jaune qui tremble, avec trois ondes qui s'en échappent ;
  - le texte « Ça sonne », l'heure et un badge « ×N » si plusieurs sonneries arrivent en 2 minutes ;
  - fermeture au toucher, ou automatique au bout de 8 secondes.
- **Titre d'onglet qui clignote** (« (2) Ça sonne ! ») tant que l'onglet est en arrière-plan.
- Vibration `[120, 60, 120, 60, 320]`.
- Bloc **Notifications push** avec les boutons Activer / Tester / Désactiver, et un message d'aide pour iPhone (ajout à l'écran d'accueil obligatoire).

### Serveur (`server.js`)
Événements Socket.io :

| Événement | Sens | Rôle |
|---|---|---|
| `status` | serveur → tous | `{ adminsOnline }` = admins connectés + appareils abonnés au push |
| `admin:login` | admin → serveur | mot de passe → rejoint la room `admins` ; réponse `{ ok, total }` |
| `ring` | visiteur → serveur | appui. Anti-spam **par IP** (`COOLDOWN_MS`, 3000 ms par défaut). Réponse `{ ok, adminsOnline }` ou `{ ok:false, wait }` |
| `ring` | serveur → room `admins` | `{ at, name, total, burst, sound }`. `burst` = nombre de sonneries dans les 2 dernières minutes ; `sound` = fichier tiré au sort (`null` si dossier vide) |
| `push:subscribe` / `push:unsubscribe` | admin → serveur | enregistre ou supprime un abonnement push (admin connecté uniquement) |
| `push:test` | admin → serveur | envoie une notification de test |

- Notification push envoyée à chaque appui. Elle contient le titre « Ça sonne ! » (ou « Ça sonne ! (×N) »), l'heure (fuseau `Europe/Paris`, réglable avec `TZ_DISPLAY`), un TTL de 60 s et une urgence haute.
- Les abonnements expirés (codes 404 et 410) sont supprimés automatiquement.
- Route `GET /vapid-public-key` pour l'abonnement côté navigateur.
- Route `GET /sounds.json` : liste des fichiers audio de `public/sounds/` (relue automatiquement).

### Service worker (`public/sw.js`)
- Affiche la notification avec l'icône, le badge, le `tag: "sonnette"` et `renotify: true` (regroupe les notifications mais re-sonne à chaque fois), `requireInteraction: true` et une vibration.
- Au clic, il ouvre ou remet au premier plan la page `/admin`.

---

## 4. Design validé par le client (à respecter)

- **Fond blanc partout.** Pas de mode sombre : la page reste blanche même si le téléphone est en mode sombre.
- **Bouton** : un rond plat **jaune `#FFFC00`**, avec :
  - un contour **gris très clair** (`#ededed`, 6 px) ;
  - une ombre portée nette **gris clair** en dessous (`0 14px 0 #d9d9d9`) et une ombre douce ;
  - un petit reflet blanc ovale en haut à gauche.
- **Aucune icône au centre du bouton.** Ni cloche, ni ✓, ni logo.
- **Pas de noir** dans les éléments décoratifs : ondes, anneau et contours en gris clair (`#d6d6d6` / `#cfcfcf`).
- **Aucun logo de marque.** Le client avait demandé le logo Snapchat, ce qui a été refusé pour des raisons de marque déposée. Seule la couleur jaune est reprise.
- **Minimum de texte.**
- Les icônes PWA (`icon-*.png`) reprennent ce bouton jaune à contour gris clair.
- Animations courtes, avec respect de `prefers-reduced-motion`.

---

## 5. Déploiement

- **HTTPS obligatoire** pour le push (localhost accepté en dev).
- L'hébergeur doit gérer les **WebSockets** : Render, Railway, Fly.io ou un VPS conviennent, mais **pas** un hébergement PHP mutualisé type OVH Perso.
- Variables d'environnement :
  - `ADMIN_PASSWORD` (obligatoire) ;
  - `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (recommandé, à générer avec `npx web-push generate-vapid-keys`) ;
  - `VAPID_CONTACT` (ex. `mailto:…`) ;
  - `COOLDOWN_MS` ;
  - `DATA_DIR` (dossier persistant) ;
  - `TZ_DISPLAY`.
- `data/` doit être sur un **disque persistant**. Sinon, les abonnements push et les clés VAPID sont perdus à chaque redéploiement.
- Sur **iPhone (iOS 16.4+)** : il faut ajouter le site à l'écran d'accueil et l'ouvrir depuis l'icône pour pouvoir activer le push.

### Limites connues
- Un navigateur **ne peut pas imposer un son personnalisé à une notification push** : le téléphone joue son son de notification habituel. Les sons du site ne se jouent que si la page admin est **ouverte**.
- L'anti-spam se fait par IP, en mémoire, et repart de zéro à chaque redémarrage.
- Le compteur `totalRings` est en mémoire et se remet à zéro à chaque redémarrage.

---

## 6. ✅ Sons aléatoires (livré le 01/12/2026)

> Implémenté : `/sounds.json`, sac mélangé côté serveur (`pickSound`), préchargement + décodage côté admin, mode aléatoire / son fixe, pré-écoute, nom lisible dans l’historique, l’alerte et le push. Seul le point 6 (le visiteur entend-il le son ?) reste à confirmer avec le client : pour l’instant, non.

### Besoin
Chaque appui sur le bouton doit déclencher **un bruit tiré au hasard parmi une trentaine de sons** (environ 30 fichiers audio).

### Spécification proposée
1. **Fichiers** : les sons sont dans `public/sounds/` (mp3, ou ogg/m4a si besoin), avec des noms libres. Les fichiers sont courts, idéalement moins de 3 secondes et moins de 200 Ko chacun.
2. **Liste automatique** : le serveur lit le dossier `public/sounds/` au démarrage (et le relit s'il change, avec `fs.watch` ou à chaque requête) et expose `GET /sounds.json` → `["prout.mp3", "klaxon.mp3", …]`. Ajouter un son = déposer un fichier, sans toucher au code.
3. **Tirage au sort côté serveur** : à chaque `ring`, le serveur choisit l'index aléatoire et l'envoie dans l'événement : `{ at, name, total, burst, sound: "klaxon.mp3" }`. Ainsi :
   - tous les admins connectés entendent **le même son** ;
   - l'historique peut afficher quel son a été joué.
   - **Éviter de rejouer le même son deux fois de suite.** Bonus : un tirage sans remise (« sac mélangé ») pour que les 30 sons passent tous avant de se répéter.
4. **Côté admin** :
   - **précharger et décoder tous les sons** (Web Audio `decodeAudioData`) au clic sur « Activer le son », pour une lecture instantanée sans latence ;
   - jouer le son reçu dans l'événement `ring`, avec le volume réglé par l'admin ;
   - remplacer le menu « Son » par : **Mode aléatoire** (par défaut) / un son fixe choisi dans la liste. Ajouter un bouton « Écouter un son au hasard » et une liste pour pré-écouter chaque son ;
   - afficher le nom du son dans l'historique et dans l'alerte plein écran, sous la forme d'un nom lisible : `klaxon-voiture.mp3` → « Klaxon voiture ».
5. **Repli** : si le dossier est vide ou qu'un fichier ne se charge pas, jouer le ding-dong synthétisé existant.
6. **Option à confirmer avec le client** : le **visiteur** entend-il aussi le bruit au moment de l'appui ? Par défaut, non : seul l'admin l'entend.

### Critères d'acceptation
- [x] Déposer 30 fichiers dans `public/sounds/` suffit : ils sont tous détectés sans modifier le code.
- [x] 10 appuis successifs → 10 sons, jamais deux fois le même d'affilée.
- [x] Deux admins connectés entendent le même son pour une même sonnerie.
- [x] Aucune latence perceptible entre la réception et le son, grâce au préchargement.
- [x] L'historique et l'alerte affichent le nom du son.
- [x] Le design du §4 reste inchangé.

### ⚠️ Droits sur les sons
Le site est public. Il faut utiliser des sons **libres de droits** (par exemple Pixabay Sounds, Freesound en licence CC0, Mixkit) ou créés soi-même. Les sons tirés de myinstants proviennent souvent de films, de séries ou d'applications et ne sont **pas** libres. Le client fournira les fichiers.

---

## 7. Idées pour plus tard (non demandées)
- Compteur et historique persistants (fichier JSON ou SQLite).
- Plusieurs sonnettes, avec un lien par admin.
- Animation côté visiteur différente selon le son tiré.
- Envoi du son en pièce jointe sur Telegram ou Discord en plus du push.
