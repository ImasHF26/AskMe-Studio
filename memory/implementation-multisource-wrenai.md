---
name: implementation-multisource-wrenai
description: État réel du support multi-sources (plan optionCSV_XLSX.md) au 20/12/2026 — lots 1 (CSV/XLSX), 0 (socle), 2 (MySQL/MariaDB) et 3 (SQL Server) livrés
metadata:
  type: project
---

État au 20/12/2026 :

- **Lot 1 (CSV / XLSX)** : livré selon le plan §9, sauf SQLite et MongoDB (lot 6).
  - Code : `backend/api-gateway/src/datasources/file-import/`. La branche « source importée » est dans `DatasourceManagerService.resolveDatasourceContext`.
  - Isolation : base `askme_files`, créée au premier import, avec un schéma `f_<id>` et un compte `f_<id>_reader` par source.
  - Routes : `POST /datasources/files`, `POST /datasources/:id/files`, `GET /datasources/:id/imports`. `POST /datasources` refuse toujours `csv` et `excel`.
  - Tests : `test/file-import.spec.ts` (12 tests) et `scripts/e2e/files.e2e.mjs` (33/33 le 20/12).
  - L'interface (dépôt du fichier, rapport d'import) n'a **pas** été testée dans un navigateur : Chrome n'est pas installé pour Playwright dans la VM.
- **Lot 0 (socle)** : livré dans `backend/api-gateway/src/connectors/` et non dans `backend/libs/` (écart au plan §4.4 : l'image Docker de la gateway ne voit que son propre dossier). On y trouve l'interface `SqlConnector`, `catalog.ts` (exposé par `GET /datasources/engines`) et le traducteur `dialect/` (node-sql-parser lit l'AskMe-SQL, notre rendu écrit le MySQL, tout nœud inconnu est refusé). `QueryExecutionService` n'est plus qu'une façade.
- **Lot 2 (MySQL / MariaDB)** : livré (pilote `mysql2`). Le profilage des moteurs non PostgreSQL se fait dans la gateway (`profileWithConnector`) et pas dans metadata-service. MySQL 8 sans TLS est refusé (pas de `allowPublicKeyRetrieval`) ; le formulaire propose SSL/TLS. Tests : `test/dialect-render.spec.ts` (23) et `scripts/e2e/connectors.e2e.mjs` (73/73 le 20/12). Limites : voir `docs/connecteurs/mysql-mariadb.md`.
- **Lot 3 (SQL Server)** : livré (pilote `mssql`). Le traducteur est commun (`dialect/select.ts`) ; chaque moteur décrit ses écarts (`mysql.ts`, `tsql.ts`). Pas de transaction en lecture seule : `test()` refuse tout compte qui peut écrire (sysadmin, droits sur la base, droit sur une table). `date_trunc` via `DATEFROMPARTS` (2016+, pas de choix selon la version), `AVG` en `FLOAT`. e2e 105/105 sur 4 moteurs le 20/12. Limites : `docs/connecteurs/sqlserver.md`.
- **Lot 4 (Oracle, variantes PostgreSQL)** : livré. Oracle via `oracledb` Thin, transaction READ ONLY ; 10 préréglages PostgreSQL (SSL imposé pour le cloud). CockroachDB 25.2 vérifié, avec `null_ordered_last` réglé par le connecteur ; Redshift et YugabyteDB marqués non vérifiés. Le correctif de la concaténation T-SQL avec NULL est inclus. Limites : `docs/connecteurs/oracle.md` et `postgres-variantes.md`.
- **Lot 5 (entrepôts)** : ClickHouse testé (readonly=2 imposé à chaque requête). Snowflake (clé privée, contrôle des droits du rôle) et BigQuery (Data Viewer + Job User, maximumBytesBilled) n'ont **pas été testés sur un service réel** : seuls les tests unitaires couvrent ces deux moteurs. e2e 195/195 sur 7 moteurs le 20/12. Les pilotes exigent Node ≥ 22 (Dockerfile de la gateway passé en node:22-alpine).
- **Défauts antérieurs relevés au lot 2, non corrigés** : la validation sémantique refuse `BETWEEN`, `IN` et `AND (` (« unsupported function and ») ; metadata-service ne voit pas les clés étrangères PostgreSQL avec un compte lecteur (`information_schema.constraint_column_usage` n'est visible que du propriétaire).
- **Règles à respecter** :
  - ne jamais remplacer un fichier entier par un extrait ;
  - vérifier `tsc` et Jest avant de passer à la suite ;
  - faire un commit avant chaque lot.
- **Environnement** : le dossier `/media/sf_…` est un partage VirtualBox. `pnpm install` y échoue (liens symboliques interdits) et `sed -i` aussi. Compiler et tester dans une copie hors du partage.
- L'adresse `127.0.0.2` (frontend, CORS, metadata-service) est voulue : l'application est lancée depuis la machine hôte vers une VM Docker. La garder.

[[optionCSV_XLSX.md]]
