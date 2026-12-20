# Source Snowflake

**Non testé sur un compte Snowflake réel.** Seuls le traducteur (`test/dialect-render.spec.ts`) et les contrôles de
paramètres et de droits (`test/connector-helpers.spec.ts`) sont vérifiés. Faites un essai sur un compte de test avant
toute mise en service.

Pilote : `snowflake-sdk`. Paramètres : identifiant de compte (`monorga-moncompte`), entrepôt, base, schéma, rôle et
utilisateur.

## Authentification par paire de clés

Snowflake abandonne les mots de passe seuls pour les comptes de service, donc AskMe n'accepte qu'une clé privée PEM
(chiffrée ou non, avec sa phrase secrète). Côté Snowflake :

```sql
CREATE ROLE askme_lecteur;
GRANT USAGE ON WAREHOUSE analytique TO ROLE askme_lecteur;
GRANT USAGE ON DATABASE ventes TO ROLE askme_lecteur;
GRANT USAGE ON SCHEMA ventes.public TO ROLE askme_lecteur;
GRANT SELECT ON ALL TABLES IN SCHEMA ventes.public TO ROLE askme_lecteur;
GRANT SELECT ON FUTURE TABLES IN SCHEMA ventes.public TO ROLE askme_lecteur;
CREATE USER askme_service TYPE = SERVICE DEFAULT_ROLE = askme_lecteur RSA_PUBLIC_KEY = '<clé publique>';
GRANT ROLE askme_lecteur TO USER askme_service;
```

## Lecture seule

- Au test de connexion, AskMe lit `SHOW GRANTS TO ROLE` pour le rôle, pour les rôles qu'il hérite et pour `PUBLIC`.
  Il refuse la source si l'un d'eux a un privilège autre que `SELECT`, `USAGE`, `REFERENCES`, `MONITOR` ou `READ`.
- Chaque session exécute `USE SECONDARY ROLES NONE`, pour que les rôles secondaires de l'utilisateur ne donnent pas
  d'autres droits. Chaque requête s'exécute dans `BEGIN … ROLLBACK`, avec `STATEMENT_TIMEOUT_IN_SECONDS`.
- Les droits accordés à un rôle **après** le test ne sont pas revérifiés : refaites le test après tout changement de rôle.

## Différences connues avec PostgreSQL

Le traducteur est `backend/api-gateway/src/connectors/dialect/snowflake.ts`.
- Les identifiants sont entre guillemets, donc sensibles à la casse : les objets créés sans guillemets sont en majuscules.
- Les dates et heures sont en `TIMESTAMP_NTZ`, sur le fuseau UTC de la session.
- La semaine commence le lundi (`WEEK_START = 1`).
- Le profilage ne lit pas les clés primaires et étrangères : déclarez les relations dans la couche sémantique.
