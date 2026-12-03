# Tractage Romilly

Prototype d'application web, pensée pour le smartphone, pour une équipe de militants à Romilly-sur-Seine :

- **marquer les rues tractées** (en entier ou en partie) sur le plan de la ville ;
- **voir d'un coup d'œil** les rues déjà faites, sur 7 jours, 30 jours ou depuis le début ;
- **signaler les infos données par les habitants** (question, problème dans la rue, demande à recontacter…) et les marquer comme traitées ;
- **suivre le bilan** : pourcentage de rues faites, passages par militant·e.

Le plan vient d'OpenStreetMap. Les rues de la ville sont chargées automatiquement (API Overpass) puis gardées en cache sur le téléphone.

Aucun compte n'est demandé aux militants : ils ouvrent le lien et donnent un prénom ou un pseudo.

## Mise en ligne (GitHub Pages)

Réglages du dépôt > Pages > Source : « Deploy from a branch », branche `main`, dossier `/ (root)`.

Astuce : sur le téléphone, menu du navigateur > « Ajouter à l'écran d'accueil » pour l'ouvrir comme une appli.

## Partager les données entre militants (Firebase, gratuit)

Sans configuration, l'appli tourne en **mode démo** : chaque téléphone garde ses propres données.

Pour partager, la personne qui organise fait ceci une fois, avec un compte Google (formule gratuite « Spark », sans carte bancaire) :

1. Aller sur <https://console.firebase.google.com> > **Créer un projet** (ex. `tractage-romilly`). Google Analytics n'est pas utile.
2. **Build > Authentication** > Commencer > onglet *Sign-in method* > activer **Anonyme**.
3. **Build > Firestore Database** > Créer une base de données > emplacement `europe-west` > mode **production**.
4. Onglet **Règles** de Firestore : remplacer le contenu par celui du fichier [`firestore.rules`](firestore.rules), puis Publier.
5. **Paramètres du projet** (roue dentée) > *Vos applications* > icône Web `</>` > donner un nom > copier les valeurs `apiKey`, `authDomain`, `projectId`, `appId`.
6. Les coller dans [`config.js`](config.js) et remplacer `EQUIPE` par un code difficile à deviner.

Ces valeurs Firebase ne sont pas secrètes : elles sont faites pour être publiques. Ce sont les règles du point 4 qui protègent les données.

## Données personnelles

L'appli rappelle de ne noter ni nom, ni numéro de porte, ni opinion politique d'une personne identifiable. Au regard du RGPD, les opinions politiques sont des données sensibles.

Limite du prototype : toute personne qui a le lien de l'appli peut lire les données de l'équipe. Pour un usage réel, prévoir un accès réservé, par exemple une connexion par lien envoyé par e-mail.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | page de l'appli |
| `app.js` | carte, données, écrans |
| `style.css` | mise en forme |
| `config.js` | configuration Firebase et code d'équipe |
| `firestore.rules` | règles de sécurité à coller dans Firebase |
| `manifest.webmanifest`, `icon.svg` | installation sur l'écran d'accueil |
