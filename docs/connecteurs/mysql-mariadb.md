# Source MySQL / MariaDB

Moteurs testés : MySQL 8.4 et MariaDB 11.4 (`scripts/e2e/connectors.e2e.mjs`).
Choisissez le type exact dans le formulaire : un serveur MariaDB déclaré « MySQL » (ou l'inverse) est refusé au test de connexion.
Les connexions passent par la gateway (pilote `mysql2`), pas par datasource-service ni metadata-service.

## Compte lecteur

AskMe ouvre chaque requête dans une transaction `READ ONLY` avec un délai maximal, mais le compte doit malgré tout être
limité à la lecture :

```sql
CREATE USER 'askme_lecteur'@'%' IDENTIFIED BY '<mot de passe>';
GRANT SELECT ON <base>.* TO 'askme_lecteur'@'%';
-- ou table par table : GRANT SELECT ON <base>.ventes TO 'askme_lecteur'@'%';
```

Restreignez `'%'` à l'adresse de la gateway si possible.

## TLS

MySQL 8 authentifie par défaut avec `caching_sha2_password`. Sans TLS, le pilote devrait récupérer la clé RSA du serveur
en clair, ce qu'AskMe refuse : le test renvoie « Ce serveur MySQL exige une connexion chiffrée… ». Cochez
« Connexion chiffrée (SSL/TLS) ». La case « Accepter un certificat non vérifié » sert aux certificats auto-signés
(celui que MySQL génère à l'installation) ; préférez une autorité reconnue (`sslCa` en PEM dans la configuration).
Ce refus n'apparaît que si le serveur n'a pas déjà le mot de passe en cache (après redémarrage ou `FLUSH PRIVILEGES`).

## Différences connues avec PostgreSQL

Les requêtes sont écrites en AskMe-SQL (sous-ensemble PostgreSQL) puis traduites juste avant l'exécution
(`backend/api-gateway/src/connectors/dialect/mysql.ts`). Toute construction non prévue est refusée, jamais
transmise telle quelle.

- `=` et `LIKE` suivent la collation de la colonne : avec les collations `_ci` habituelles, la comparaison ignore la casse
  (et les accents en `utf8mb4_0900_ai_ci`), contrairement à PostgreSQL.
- La division de deux entiers donne un décimal en MySQL et un entier tronqué en PostgreSQL.
- La place des NULL dans un `ORDER BY` est imposée comme en PostgreSQL (`(x IS NULL)` ajouté au tri).
- Les dates sont lues en UTC : la gateway doit tourner en `TZ=UTC` (cas de l'image Docker) pour des résultats identiques.
- Une requête contenant une barre oblique inverse `\` est refusée.
- Refusés : sous-requêtes, `WITH`, `UNION`, fonctions de fenêtre, `FULL JOIN`, `JOIN … USING`, `DISTINCT ON`,
  `date_trunc` en dessous du jour.
