# Shootareas

Annuaire MVP de lieux pour préparer des shootings photo, vidéo et contenus créatifs.

## Repérages Macojaune

Lancer `bun run series` sur le Mac et ouvrir [le carnet privé](http://127.0.0.1:3847/).
Le catalogue est lu au démarrage depuis `origin/main` du dépôt Macojaune local.
Pour l’actualiser, récupérer la branche de production dans ce dépôt, puis relancer
la commande. `MACOJAUNE_REPO` et `MACOJAUNE_REF` permettent de changer le chemin
et la révision. `bun run series --check` vérifie les séries publiées et le manifeste.
Les images viennent du CDN public, sans copie des originaux dans Shootareas.

- Les souvenirs et sélections sont enregistrés dans `~/.local/share/shootareas/series.json`
  ou le répertoire `SHOOTAREAS_NOTES_DIR`. Le serveur écoute uniquement sur la boucle
  locale. `bun run series --notes` permet à l’agent local de relire les notes.
- Une série peut couvrir plusieurs lieux. Les pistes sont tirées des légendes et titres,
  à confirmer sur place ou sur Maps. Un centre de carte n’est pas une position de lieu.
- Après validation, télécharger la fiche du lieu et l’ouvrir dans le formulaire connecté
  `/nouveau-lieu?import=serie`. Les notes privées restent sur le Mac. Les lieux privés
  ne sont pas exportables. L’import préremplit un brouillon sans rien publier.
- Le bouton Notes télécharge une copie **privée** de tout le carnet. Ne pas la partager
  ni l’ajouter au dépôt. En cas de conflit, conserver cette copie avant de recharger.

Pour proposer un lieu pendant la saisie, écrire dans `pistes.json` à côté de
`series.json`, sans modifier les notes. Le carnet relit ce fichier toutes les 15 secondes.
La clé associe le slug au numéro du lieu à partir de 1. Exemple fictif
`{"serie-test:1":{"title":"Parc exemple","city":"Commune","country":"Territoire","detail":"Entrée à confirmer."}}`.
Seul « Reprendre » remplit les champs vides. Les pistes ne fixent aucune coordonnée.

Voir [la modération](./ADMIN.md), [le contact et les données fictives](./CONTACT.md)
et [les points et ZIKAK](./POINTS.md).

## Stack

- TanStack Start
- React
- Clerk
- Drizzle
- Turso/libSQL
- Tailwind CSS
- shadcn/ui-inspired components
- Bun

## Développement

```bash
bun install
bun run db:migrate
bun run db:seed
bun run dev
```

Le serveur utilise `http://localhost:3000`. Le seed est idempotent : il ajoute
uniquement les catégories manquantes. Les migrations versionnées constituent le
schéma de référence ; ne pas importer les anciennes bases de démonstration.

## Configuration

Copier `.env.example` vers `.env`. `DATABASE_URL=file:shootareas.db` crée une base
locale ; une URL Turso distante utilise `TURSO_TOKEN` ou `TURSO_AUTH_TOKEN`.
Utiliser une base locale dédiée pour les données fictives de recette.

`VITE_CLERK_PUBLISHABLE_KEY` et `CLERK_SECRET_KEY` activent la connexion. Les pages
publiques restent disponibles sans Clerk ; la publication, le profil, les avis
et les favoris nécessitent une session. Ne jamais placer de clé secrète dans une
variable `VITE_`. Pour la recette, utiliser uniquement l’instance Clerk de test.

## Parcours disponibles

- `/` : découverte et derniers spots.
- `/spots` : recherche, filtres, tris et carte des spots géolocalisés.
- `/lieux/$slug` : détails, galerie créditée, retours terrain et favoris.
- `/nouveau-lieu` : création connectée, avec publication immédiate.
- `/profil` : bio, liens publics, contributions et favoris personnels.
- `/eclaireurs/$userId` : identité publique et contributions d’un membre.

La connexion conserve la destination demandée. Les favoris sont privés ; la bio,
les réseaux sociaux, les contributions et leurs crédits sont publics.

## Studio Maco'misyon

`GET /api/macomisyon/studio?offset=0&limit=48` est public. Chaque photo de lieu ou d’avis visible donne une entrée dans `photos`, avec son crédit. Seules les images HTTPS WebP et JPEG de `cdn.macojaune.com` ou de l’hôte de `R2_PUBLIC_URL` sont retenues. `total` compte ces photos. Reprendre à `nextOffset` jusqu’à obtenir `null`. Par défaut, la première page contient au plus 12 photos. Un décalage négatif ou une limite hors de 1 à 48 renvoie une erreur 400.

Dans `counts`, `accounts` vaut `null` si Clerk est indisponible. `reviews` et `spots` comptent les avis et les lieux visibles hors administrateurs et valent `null` si `ADMIN_CLERK_USER_IDS` est vide. La réponse peut être mise en cache 60 secondes.

## Communes

La saisie d’une commune propose jusqu’à huit résultats de l’API officielle
[Découpage administratif](https://geo.api.gouv.fr/decoupage-administratif),
filtrés par territoire. Aucun compte API n’est nécessaire. Les centres et codes
officiels sont conservés dans la table `communes` ; les résultats déjà connus
peuvent être proposés explicitement depuis le cache si le service est indisponible.

Choisir une commune centre la carte. Cela ne renseigne pas la position exacte du
spot : celle-ci reste facultative et peut être placée sur la carte, géolocalisée
ou saisie manuellement. La saisie libre reste disponible pour les autres pays ou
en cas d’indisponibilité du service.

## Vérification et démarrage de production

```bash
bun run test
bun run typecheck
bun run build
git diff --check
```

Les tests métier utilisent des bases SQLite temporaires. Les appels Clerk sont
simulés dans ces tests ; leur succès ne remplace pas une recette connectée dans
le navigateur. Consulter `QA.md` pour les résultats et limites de la dernière passe.

`bun run start` applique les migrations et les catégories puis démarre
`node .output/server/index.mjs`. Ne pas remplacer ce démarrage par `db:push`.
La branche de déploiement documentée est `develop` sur Coolify `vps2`, application
`shootareas-web`, domaine `https://dev-shootareas.marvinl.com`. Vérifier à chaque
livraison la correspondance branche/commit/runtime ; une PR seule ne déploie pas.

## Analytics PostHog

Dans Coolify, fournir les deux variables publiques **au build Vite**. Le HTML
et le navigateur utilisent cette même configuration dès le premier chargement.
Une modification exige de reconstruire l’application.

- `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN`
- `VITE_PUBLIC_POSTHOG_HOST=https://eu.i.posthog.com`

Le serveur lit au démarrage les valeurs du même projet pour les publications.

- `POSTHOG_PROJECT_TOKEN`
- `POSTHOG_HOST=https://eu.i.posthog.com`

Le projet PostHog est commun à DEV et PROD. Filtrer sur `environment` pour
isoler `dev` ou `prod`. Ce champ vient du domaine côté navigateur et de
`COOLIFY_FQDN` côté serveur. Les autres hôtes sont marqués `other`.

Le navigateur mesure les pages, les fiches (`spot_viewed`), les filtres
(`spots_filtered`), les itinéraires et les liens sortants. Le lien du pied de page
vers Maco’misyon envoie uniquement `macomisyon_clicked`. La mesure exclut les saisies,
les URL complètes, les identifiants Clerk, les profils et les relectures de session.
L’identifiant aléatoire du navigateur reste en mémoire. Le refus PostHog, Do Not
Track ou Global Privacy Control désactive aussi la mesure des contributions.

Après validation en base, le serveur regroupe par action avec un identifiant
aléatoire neuf les événements `account_created` (première connexion d’un nouveau
compte), `spot_created_server` ou `review_submitted_server`, `image_added`
(somme de `image_count` pour compter les photos publiées) et `zikak_earned`
(gain positif du journal local, en amont de la synchronisation).

## Images R2

Les images sont envoyées directement du navigateur vers le bucket R2 à l'aide
d'une URL signée de cinq minutes. Configure les variables suivantes dans
l'environnement local et dans Coolify :

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET=shootareas-media`
- `R2_PUBLIC_URL`
- `R2_ENVIRONMENT=dev` (ou `prod` pour la production)
- `META_APP_ACCESS_TOKEN` (optionnel, pour l'aperçu des nouveaux posts Instagram)

Crée une paire de clés S3 R2 limitée à la lecture et l'écriture des objets du
bucket `shootareas-media`. La politique CORS utilisée par le bucket est versionnée
dans `config/r2-cors.json` et autorise uniquement le serveur local et le domaine
public de Shootareas.

Un bucket est dédié au projet : `shootareas-media`. Les environnements utilisent
des préfixes dans ce même bucket : `dev/spots/<membre>/<identifiant>.<extension>`
et `prod/spots/<membre>/<identifiant>.<extension>`. R2 représente les dossiers
par des préfixes de clés ; aucun bucket supplémentaire par environnement n'est
nécessaire. Les URL déjà enregistrées restent inchangées.

`R2_ENVIRONMENT` est obligatoire, validé côté serveur et indépendant de
`NODE_ENV` : l'application déployée depuis `develop` utilise `dev`, même si
Node fonctionne en mode production. Le navigateur ne choisit ni l'environnement,
ni l'identifiant du membre, ni la clé objet. Une valeur absente ou différente de
`dev`/`prod` désactive l'upload au lieu d'écrire dans un emplacement implicite.

Dans Coolify, conserver toutes les variables R2 **uniquement au runtime**, sans
préfixe `VITE_` et sans disponibilité au build. Les credentials doivent être
limités aux objets du bucket du projet. Les préfixes organisent les environnements ;
ils ne sont pas une barrière d'accès entre détenteurs des credentials du bucket.
Le domaine `r2.dev` existant sert la recette DEV ; préparer un domaine dédié avant
un lancement en production, conformément aux
[recommandations Cloudflare](https://developers.cloudflare.com/r2/buckets/public-buckets/).
