# Modération ShootAreas

`/admin` permet de lister, masquer et rétablir les lieux et les avis. Masquer un lieu retire sa fiche et ses avis des lectures publiques, tout en conservant ses données et les favoris. Rétablir le lieu rend à nouveau visibles les avis qui n’ont pas été masqués individuellement. Les nouvelles contributions restent visibles dès leur publication.

## Accès

Pour la première mise en production, reprendre le compte choisi pour DEV, auteur
du spot Usine Grosse Montagne. Vérifier son adresse principale vérifiée dans Clerk
DEV et rechercher son équivalent vérifié dans Clerk PROD. Renseigner uniquement
l’identifiant de ce dernier dans `ADMIN_CLERK_USER_IDS` côté PROD. Tant que ce
compte n’existe pas, laisser la liste vide. Ne jamais recopier un identifiant,
un jeton ou une empreinte de DEV vers la production.

- `ADMIN_CLERK_USER_IDS` contient les identifiants Clerk `user_…` autorisés dans l’interface, séparés par des virgules. Utiliser les identifiants de l’instance Clerk de l’environnement ciblé. Une valeur vide ferme l’interface à tous les comptes.
- `ADMIN_TOKEN_HASHES` est un objet JSON dont les clés identifient les machines et les valeurs sont les empreintes SHA-256 hexadécimales de leurs secrets. Une valeur vide ferme l’API. Ces deux variables sont réservées au serveur.

Créer un jeton indépendant par machine ou agent et par environnement. La commande suivante écrit le jeton dans un nouveau fichier privé hors du dépôt et affiche uniquement l’empreinte à ajouter à la configuration serveur. Remplacer `poste-marvin` et le chemin selon la cible.

```bash
bun -e '
  const { createHash, randomBytes } = require("node:crypto")
  const { writeFileSync } = require("node:fs")
  const [machine, file] = process.argv.slice(1)
  const secret = randomBytes(32).toString("base64url")
  writeFileSync(file, "sarea_" + machine + "." + secret + "\n", { mode: 0o600, flag: "wx" })
  const hash = createHash("sha256").update(secret).digest("hex")
  console.log(JSON.stringify({ [machine]: hash }))
' poste-marvin "$HOME/.shootareas-admin-token"
```

Fusionner la nouvelle entrée dans `ADMIN_TOKEN_HASHES`. Pour révoquer un accès, retirer son entrée et appliquer la configuration runtime sur toutes les instances de l’environnement. Pour renouveler un jeton, remplacer l’empreinte de sa machine et sa copie côté CLI.

## CLI et API

Configurer `SHOOTAREAS_ADMIN_URL` avec l’origine HTTPS de l’application et injecter `SHOOTAREAS_ADMIN_TOKEN` depuis le stockage de secrets de la machine. Un fichier privé peut être utilisé ainsi dans un shell compatible POSIX.

```bash
export SHOOTAREAS_ADMIN_URL="https://shootareas.example"
export SHOOTAREAS_ADMIN_TOKEN="$(cat "$HOME/.shootareas-admin-token")"

bun run admin list places
bun run admin list reviews --before 240
bun run admin hide places 42 --dry-run
bun run admin hide places 42
bun run admin restore reviews 18
```

La CLI renvoie un objet JSON en succès comme en erreur. Une erreur donne un code de sortie non nul. Réutiliser `nextBefore` dans `--before` jusqu’à ce que sa valeur soit `null`. Les IDs sont ceux de la ressource et de l’environnement listés. En simulation, `wouldChange` décrit l’effet prévu et `changed` reste faux. Les commandes `hide` et `restore` peuvent être rejouées.

L’API attend l’en-tête `Authorization: Bearer <jeton>`. Utiliser `GET /api/admin?resource=places` (ou `reviews`, avec `before` facultatif) pour lister. Envoyer les champs JSON `resource`, `id`, `action` (`hide` ou `restore`) et `dryRun` (facultatif, faux par défaut) à `POST /api/admin` pour préparer ou appliquer une action.
