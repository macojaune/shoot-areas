# Contact et signalements

La page `/contact` accepte les questions, les signalements et les demandes sur les données personnelles sans connexion. Un signalement demande le lien ou le nom du contenu concerné. Le message arrive dans la boîte de l’éditeur, avec l’adresse renseignée comme adresse de réponse. En cas d’indisponibilité, la page indique le canal Telegram que Marvin publie sur son site personnel.

## Configuration serveur

| Variable | Valeur |
| --- | --- |
| `CONTACT_EMAIL_ENABLED` | `true` pour activer le formulaire. Désactivé par défaut. |
| `BREVO_API_KEY` | Clé serveur autorisée à envoyer des e-mails transactionnels. |
| `CONTACT_FROM_EMAIL` | Adresse d’un expéditeur validé par Brevo. |
| `CONTACT_TO_EMAIL` | Boîte de l’éditeur qui reçoit les messages. |
| `CONTACT_CLIENT_IP_HEADER` | Optionnel. Nom de l’en-tête IP que le proxy de confiance remplace systématiquement par une seule adresse IP. L’origine doit être inaccessible en contournant ce proxy. |

Définir ces variables au runtime, sans préfixe `VITE_`. Le formulaire vérifie le motif, l’adresse, la taille et la référence du contenu. Le serveur filtre les requêtes provenant d’autres origines, limite le corps à 32 Kio et rejette les soumissions qui remplissent le champ piège invisible. Par processus, la limite est de cinq tentatives acceptées par adresse IP déclarée par le proxy, ou par adresse de réponse en l’absence d’IP valide. Le plafond commun est de 60 tentatives sur la même fenêtre de quinze minutes. Les compteurs en mémoire repartent à zéro au redémarrage.

Le seul appel sortant est la demande d’envoi transactionnel. Aucun accusé de réception automatique n’est envoyé au visiteur. Le succès affiché confirme l’acceptation par Brevo. La réception dans la boîte se vérifie séparément. Le formulaire nécessite JavaScript et propose le relais Telegram si JavaScript ou Brevo est indisponible.

Vérification locale du contrat via faux transport, sans appel Brevo.

```sh
bun test --isolate tests/server/contact.test.ts
```

## Jeu de données fictif

Depuis la racine du dépôt, sur un poste local ou dans un checkout DEV dédié, exécuter hors mode production.

```sh
bun run src/server/db/seed-demo.ts --apply
DATABASE_URL=file:shootareas-fixtures.db bun run dev
```

Le script ouvre exclusivement `shootareas-fixtures.db` dans le checkout. Il crée ce fichier avec sa marque SQLite ou refuse un fichier existant sans cette marque. Il applique les migrations à cette seule base et ajoute deux profils, trois spots géolocalisés, trois avis et trois favoris. Les titres, descriptions et identifiants distinguent les données fictives. Les coordonnées sont illustratives. Une seconde exécution réutilise les mêmes identifiants et conserve les valeurs déjà présentes.

Lancer l’application sans clés Clerk pour parcourir les profils publics fictifs. Ces profils ne sont pas des comptes Clerk et leurs favoris ne sont donc pas associés à une session connectée. Le script ne lit pas la connexion Turso de l’application et ne s’exécute pas au démarrage. Le seed de catégories existant peut être lancé sur la base de fixtures si nécessaire avec `DATABASE_URL=file:shootareas-fixtures.db bun run db:seed`.

```sh
bun test --isolate tests/server/seed-demo.test.ts
```
