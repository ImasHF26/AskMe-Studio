# Source SQL Server / Azure SQL Database

Moteur testé : SQL Server 2022 (`scripts/e2e/connectors.e2e.mjs`). Le traducteur vise SQL Server 2016 et plus
(`DATEFROMPARTS` plutôt que `DATETRUNC`, réservé à 2022). Les connexions passent par la gateway (pilote `mssql`).
Schéma par défaut : `dbo`.

## Compte lecteur (obligatoire)

SQL Server n'a pas de transaction en lecture seule. AskMe exécute chaque requête dans `BEGIN TRAN … ROLLBACK`
avec un délai, mais c'est le compte qui garantit qu'aucune écriture n'est possible. Le test de connexion
**refuse** un compte qui peut écrire : membre de `sysadmin`, droit `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `CONTROL`,
`CREATE TABLE` sur la base (`db_owner`, `db_datawriter`…) ou sur une seule table ou vue.

```sql
CREATE LOGIN askme_lecteur WITH PASSWORD = '<mot de passe fort>';
USE <base>;
CREATE USER askme_lecteur FOR LOGIN askme_lecteur;
ALTER ROLE db_datareader ADD MEMBER askme_lecteur;
-- ou, table par table : GRANT SELECT ON dbo.ventes TO askme_lecteur;
```

Azure SQL Database : créez l'utilisateur directement dans la base (`CREATE USER askme_lecteur WITH PASSWORD = '…'`).

## Chiffrement

La connexion est toujours chiffrée (Azure l'exige). Un serveur avec un certificat auto-signé (installation par défaut,
conteneur Docker) demande de cocher « Connexion chiffrée (SSL/TLS) » puis « Accepter un certificat non vérifié ».
Préférez un certificat reconnu, ou une autorité fournie en PEM (`sslCa`).

## Différences connues avec PostgreSQL

Les requêtes sont écrites en AskMe-SQL puis traduites juste avant l'exécution
(`backend/api-gateway/src/connectors/dialect/tsql.ts`). Toute construction non prévue est refusée.

- `LIMIT` devient `TOP (n)` ; avec `OFFSET`, `OFFSET … FETCH` (un `ORDER BY (SELECT NULL)` est ajouté s'il manque).
- `GROUP BY` par alias ou par position est réécrit avec l'expression. Si un alias porte le nom d'une autre colonne
  de la table, PostgreSQL groupe par la colonne et SQL Server par l'expression : évitez ces alias.
- `AVG` est calculé en `FLOAT` (en T-SQL, la moyenne d'entiers est entière et celle de décimaux tronquée à 6 décimales).
- `SUM` d'une colonne `int` reste un `int` : dépassement au-delà de 2 147 483 647.
- Comparaisons insensibles à la casse (et parfois aux accents) avec les collations `_CI` habituelles.
- Pas de littéral booléen (`TRUE`/`FALSE`) ; avec `SELECT DISTINCT`, la place des NULL dans le tri n'est pas imposée.
- Une requête contenant une barre oblique inverse `\` est refusée.
- Refusés comme ailleurs : sous-requêtes, `WITH`, `UNION`, fenêtres, `FULL JOIN`, `JOIN … USING`, `date_trunc` sous le jour.
