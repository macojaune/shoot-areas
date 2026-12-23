# Points et envoi vers ZIKAK

Chaque action est notée dans un journal local, dans la même transaction que
l’action. L’envoi vers ZIKAK est séparé et désactivé par défaut : une panne ou une
configuration absente ne bloque jamais une publication, et rien n’est perdu.

## Barème

Les montants se règlent dans `src/lib/points.ts`. Un changement ne vaut que
pour les actions suivantes.

| Action | ZIKAK |
| --- | --- |
| Compte créé, une seule fois | 5 |
| Lieu ajouté | 5 |
| Avis sur le lieu d’une autre personne | 3 |
| Avis avec au moins une image | 1 de plus |

Les montants suivent l’effort, avec les mêmes repères que les autres projets reliés à
ZIKAK : 5 pour un compte, 3 pour un commentaire, 5 par euro dépensé. Sur le site,
les points s’appellent toujours « ZIKAK ».

- Aucun plafond : chaque contribution compte.
- Un avis sur son propre lieu est publié sans point.
- Un avis ne peut pas être modifié dans l’application. Aucun recalcul n’existe.
- Masquer un contenu retire ses points, le rétablir les rend. Masquer un lieu ne
  retire rien aux auteurs de ses avis.
- Les comptes de `ADMIN_CLERK_USER_IDS` ne gagnent pas de points. Renseigner cette
  liste avant le rattrapage pour exclure les lieux de départ.
- Le compte est noté à sa première page vue connectée. Un compte antérieur à la
  migration `0006` attend le rattrapage.
- Les favoris ne rapportent rien : ils sont privés et réversibles.

## Activer l’envoi

Variables réservées au serveur, au runtime uniquement :

- `ZIKAK_SYNC_ENABLED=true`, toute autre valeur coupe l’envoi ;
- `ZIKAK_API_ORIGIN`, origine HTTPS de l’API ZIKAK ;
- `ZIKAK_APPLICATION_ID` : `shootareas-dev` avec une clé Clerk de test,
  `shootareas-prod` avec une clé Clerk live, `shootareas-local` pour un essai local ;
- `ZIKAK_INTEGRATION_TOKEN`, jeton propre à cette application, au moins 32 octets aléatoires.

La PROD envoie vers `https://api-zikak-dev.marvinl.com` : malgré son nom, cette instance
porte les vraies données et deviendra la PROD de ZIKAK.

1. Côté ZIKAK, ajouter la même application et le même jeton à `ZIKAK_INTEGRATION_CLIENTS`,
   puis redémarrer son API.
2. Renseigner les variables ici et redémarrer. Le journal du serveur confirme l’envoi actif.
3. Suivre l’avancement avec `bun run points status`.

Une base reste liée à la première application utilisée, pour éviter un double crédit.
Les emails lus chez Clerk ne partent que vers ZIKAK et ne sont pas enregistrés ici.

## Première participation

Le total du profil vient du journal de ShootAreas. Il est donc visible dès la
publication, même si ZIKAK n’a pas encore reçu les points.

Avec une adresse vérifiée par Clerk et sans piste contradictoire, ZIKAK rattache
la personne au seul membre correspondant ou crée un membre si elle est inconnue.
Si les preuves manquent ou se contredisent, les points restent sur ShootAreas.
La file réessaie automatiquement et ZIKAK permet d’examiner le dossier dans
Membres. Les autres personnes continuent à recevoir leurs points.

## Suivre et corriger

```bash
bun run points status
bun run points backfill
bun run points backfill --apply --target <base>
bun run points retry --target <base>
```

La commande agit sur la base de `DATABASE_URL`. Une écriture exige de confirmer cette
base avec `--target`. Sans `--apply`, `backfill` simule. Il
repère les comptes, lieux et avis visibles encore absents du journal. Si l’envoi est actif,
les points rattrapés partent ensuite vers ZIKAK.

Quand l’envoi est à jour, `waitingEntries` vaut zéro et `waitingMembers` est vide.
Une action sans gain reste dans le journal mais ne part jamais vers ZIKAK.

| État | Sens |
| --- | --- |
| `waiting` | Réseau, jeton ou service en cause, relance automatique |
| `identity_pending` | Rapprochement à confirmer dans la page Membres de ZIKAK, relance automatique |
| `blocked` | Refus de ZIKAK, à examiner puis relancer avec `retry` |

Un retrait refusé, par exemple parce que les points sont déjà dépensés, passe en
`blocked` pour ce membre seulement.

## Revenir en arrière

Retirer `ZIKAK_SYNC_ENABLED` et redémarrer arrête l’envoi, le journal continue. Les points
déjà envoyés restent dans ZIKAK. Un retour à la version précédente du code fonctionne
avec les tables ajoutées : ne pas les supprimer, elles évitent les doublons.
