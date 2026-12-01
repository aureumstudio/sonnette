# Sonnette en ligne

N'importe qui peut appuyer sur le bouton de la page d'accueil : l'admin est prévenu en temps réel
(son dans l'onglet ouvert + notification push même onglet fermé / téléphone verrouillé).

## Lancer en local
    npm install
    ADMIN_PASSWORD=monmotdepasse npm start
Public : http://localhost:3000  —  Admin : http://localhost:3000/admin

## Ton son
Dépose tes sons (mp3, ogg, m4a, wav…) dans `public/sounds/` : à chaque appui, l’un d’eux est tiré au hasard (tous passent avant de se répéter, jamais deux fois le même d’affilée). Le nom du fichier sert de nom affiché (`klaxon-voiture.mp3` → « Klaxon voiture »). Aucun code à modifier. Dossier vide → ding-dong synthétisé.

## Mise en ligne (Render, Railway, VPS…)
- Build : `npm install` — Start : `npm start`
- HTTPS obligatoire pour les notifications push (Render/Railway le fournissent).
- Variables d'environnement :
  - `ADMIN_PASSWORD` (obligatoire)
  - `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (recommandé, voir ci-dessous)
  - `VAPID_CONTACT` (ex : mailto:toi@domaine.fr)
  - `COOLDOWN_MS` (anti-spam, défaut 3000)
- L'hébergeur doit accepter les WebSockets (pas d'hébergement PHP mutualisé type OVH Perso).

### Clés VAPID
Générer une fois :  `npx web-push generate-vapid-keys`
et les mettre en variables d'environnement. Sans ça, elles sont créées dans `data/vapid.json` :
si l'hébergeur efface le disque à chaque redéploiement, il faudra réactiver les notifications.
Les appareils abonnés sont stockés dans `data/subscriptions.json` (même remarque : utilise un disque
persistant ou `DATA_DIR` pointant vers un volume).

## Côté admin
1. Ouvrir /admin, se connecter.
2. « Activer le son » (pour l'onglet ouvert) et « Activer » dans Notifications push.
3. iPhone (iOS 16.4+) : Safari → Partager → « Sur l'écran d'accueil », puis ouvrir depuis l'icône et activer.

## En ligne

- Site : https://sonnette-20pm.onrender.com — admin : https://sonnette-20pm.onrender.com/admin
- Hébergé sur Render (offre gratuite, Francfort). Variables : `ADMIN_PASSWORD`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.
- Le service a été créé depuis l'URL publique du dépôt : **pas de redéploiement automatique**. Après un `git push`, cliquer sur « Manual Deploy → Deploy latest commit » dans Render.
- `.github/workflows/anti-veille.yml` visite le site toutes les 10 min pour éviter la mise en veille.
- Disque non persistant : après un redémarrage, ouvrir la page admin réabonne l'appareil au push.
