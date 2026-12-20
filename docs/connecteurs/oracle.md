# Source Oracle

Moteur testé : Oracle Database 23ai Free (`scripts/e2e/connectors.e2e.mjs`). Le traducteur vise Oracle 12c et plus
(`FETCH FIRST`). La gateway se connecte avec le pilote `oracledb` en mode Thin, sans client Oracle à installer.

Paramètres :
- hôte, port (1521 par défaut) et **nom de service** (par exemple `FREEPDB1` ou `ORCLPDB1`) ; les SID ne sont pas acceptés ;
- **propriétaire** des tables (le schéma) : par défaut, le nom d'utilisateur en majuscules.

## Compte lecteur

Chaque requête s'exécute dans `SET TRANSACTION READ ONLY` avec un délai (`callTimeout`). Une écriture est donc refusée
(ORA-01456), même si le compte en a le droit. Un compte limité à la lecture reste préférable :

```sql
CREATE USER askme_lecteur IDENTIFIED BY "<mot de passe fort>";
GRANT CREATE SESSION TO askme_lecteur;
GRANT SELECT ON ventes.clients TO askme_lecteur;   -- une ligne par table ou vue
-- Oracle 23ai : GRANT READ ANY TABLE ON SCHEMA ventes TO askme_lecteur;
```

Le catalogue est lu dans `ALL_TABLES`, `ALL_VIEWS` et `ALL_TAB_COLUMNS` (clés primaires et étrangères comprises). Il ne
montre donc que les objets que le compte peut lire.

## Chiffrement

Cocher « Connexion chiffrée (SSL/TLS) » donne une connexion TCPS (`tcps://hôte:port/service`), le port TCPS habituel
étant 2484. Le certificat du serveur doit être reconnu par Node.js.

## Différences connues avec PostgreSQL

La traduction est faite dans `backend/api-gateway/src/connectors/dialect/oracle.ts`.
- **Une chaîne vide est NULL** : `colonne = ''` ne trouve rien, et `'a' || ''` reste `'a'`. Une concaténation avec NULL
  donne NULL, comme dans PostgreSQL.
- La division n'est jamais entière : `7 / 2` vaut 3,5, alors que PostgreSQL renvoie 3 avec deux entiers.
- `date_trunc` devient `TRUNC(d, 'DD'|'IW'|'MM'|'Q'|'YYYY')` ; les semaines sont ISO (lundi).
- `LIMIT` devient `FETCH FIRST n ROWS ONLY` ; `%` devient `MOD` ; les alias de table s'écrivent sans `AS`.
- Pas de littéral booléen. `GROUP BY` sur un alias est réécrit avec l'expression.
- Les noms de tables et de colonnes sont entre guillemets : leur casse doit être exacte (en majuscules pour des tables
  créées sans guillemets).
- Une requête contenant une barre oblique inverse `\` est refusée. Les autres refus sont les mêmes que pour les
  autres moteurs : sous-requêtes, `WITH`, `UNION`, fenêtres, `FULL JOIN`.
