# Tests de bout en bout (sécurité)

Ces scripts vérifient, contre une gateway **réellement démarrée** et une vraie base PostgreSQL :
authentification (409, rotation et révocation des refresh tokens, limitation des tentatives, guard global),
monitoring réservé aux Admin, refus de la base de la plateforme et des services internes comme sources,
exécution du seul SQL généré par AskMe, blocage de `"pg_sleep"(…)`, widgets de dashboard.

## Préparation
1. Créer la base de test : `CREATE DATABASE ventes;` puis `psql -d ventes -f scripts/e2e/seed-ventes.sql`.
2. Démarrer la gateway avec `TEXT_TO_SQL_PROVIDER=static` et `ADMIN_EMAILS=admin@askme.test`
   (le scénario crée ce compte), ainsi que `metadata-service` (et `dashboard-service` pour le second script).

## Lancement
```bash
node scripts/e2e/security.e2e.mjs      # 21 vérifications
node scripts/e2e/dashboards.e2e.mjs    # 5 vérifications
ADMIN_PASSWORD=<mot de passe du compte Admin> node scripts/e2e/users.e2e.mjs   # 17 vérifications
node scripts/e2e/sessions.e2e.mjs      # 3 vérifications (historique par utilisateur)
node scripts/e2e/llm.e2e.mjs           # 25 vérifications (registre IA, liste déroulante, quota, embeddings)
```
Variables optionnelles : `ASKME_API_URL` (défaut `http://127.0.0.1:8080/api/v1`),
`E2E_DB_HOST` / `E2E_DB_PORT` (hôte de la base `ventes` vu par la gateway ; `host.docker.internal` en Docker).

## Scénario « Modèles IA » (llm.e2e.mjs)
Aucun modèle à télécharger : `node scripts/e2e/fake-llm-server.mjs` imite Ollama (`/api/tags`, `/api/chat`,
`/api/embed`, vecteurs 1024 dimensions comme bge-m3) et une API compatible OpenAI, plus un fournisseur saturé (429).
Démarrer la gateway sur une base **neuve** (le registre s'amorce au premier démarrage) avec
`OLLAMA_LOCAL_BASE_URL=http://127.0.0.1:11999`, `OLLAMA_LOCAL_SQL_MODEL=sqlcoder:7b`, `OLLAMA_LOCAL_EMBEDDING=bge-m3`,
`ADMIN_EMAIL` / `ADMIN_PASSWORD`, puis :
`ADMIN_PASSWORD=… E2E_PSQL="psql -d <base>" node scripts/e2e/llm.e2e.mjs` (`E2E_PSQL` est facultatif : il ajoute les
vérifications en base — clé chiffrée, vecteurs 1024 dimensions).
Hors Docker, la gateway lit aussi le `.env` racine : déclarez explicitement les variables du test pour qu'il ne s'en mêle pas.

## Scénario « Fichiers CSV / XLSX » (files.e2e.mjs)
Vérifie l'import de bout en bout (optionCSV_XLSX.md §12.3) : rapport et types, vraies tables dans l'explorateur,
total par région égal à celui du fichier, `INSERT` refusé (API et compte lecteur), isolation entre utilisateurs
et entre sources, refus de `type: 'csv'` sur `POST /datasources`, faux `.xlsx` et `.xls` refusés, XLSX multi-feuilles
(formules, dates, feuille vide), nouvelle version du fichier, historique, suppression du schéma et du compte lecteur.
Il exécute du SQL en superutilisateur dans la base des fichiers pour contrôler les droits :
```bash
E2E_PSQL="docker exec -i <conteneur postgres> psql -U askme -d askme_files" node scripts/e2e/files.e2e.mjs   # 33 vérifications
```
Dernier résultat (21/12/2026) : **33/33**, gateway hors Docker sur une base neuve (`FILES_DB_NAME=askme_files_e2e`).

## Scénario « Connecteurs » (connectors.e2e.mjs)
Même jeu de données sur sept moteurs : PostgreSQL, MySQL 8.4, MariaDB 11.4, SQL Server 2022, Oracle 23ai Free,
ClickHouse 25.8 et CockroachDB 25.2 (préréglage PostgreSQL). Le scénario vérifie :
- le catalogue des moteurs et des préréglages ;
- le refus de MariaDB déclaré comme MySQL ;
- le refus des comptes SQL Server qui peuvent écrire (`db_datawriter`, `INSERT` sur une table) ;
- le profilage (tables, colonnes, clés étrangères sauf CockroachDB/ClickHouse, statistiques, aperçu) et la couche sémantique ;
- 15 requêtes AskMe-SQL et 5 questions (fournisseur `static`) dont les résultats sont identiques à PostgreSQL (les questions
  sont comparées sans tenir compte de l'ordre, car elles trient sur une mesure qui a des ex aequo) ;
- le refus d'écriture par la transaction en lecture seule alors que le compte a le droit `INSERT` (SQL Server : refus
  par les droits ; ClickHouse : `readonly=2`) ;
- le délai maximal et la validation à blanc.

`E2E_ENGINES=postgresql,oracle` limite le scénario à certains moteurs (PostgreSQL sert toujours de référence).
```bash
docker compose -p askme-cx -f docker-compose.connectors.yml up -d   # ~4 Go ; ports dans le tableau ci-dessous
node scripts/e2e/seed-connectors.mjs mysql > /tmp/cx-mysql.sql
docker exec -i askme-cx-mysql-1 mysql -uroot -proot_cx --default-character-set=utf8mb4 connecteurs < /tmp/cx-mysql.sql
docker exec -i askme-cx-mariadb-1 mariadb -uroot -proot_cx --default-character-set=utf8mb4 connecteurs < /tmp/cx-mysql.sql
SQ="docker exec -i askme-cx-sqlserver-1 /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P Root_cx_2026! -b"
$SQ -Q "IF DB_ID('connecteurs') IS NULL CREATE DATABASE connecteurs"
node scripts/e2e/seed-connectors.mjs sqlserver > /tmp/cx-mssql.sql && $SQ -d connecteurs -i /dev/stdin < /tmp/cx-mssql.sql
node scripts/e2e/seed-connectors.mjs oracle > /tmp/cx-ora.sql   # Oracle met ~1 min à démarrer
docker exec -i -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 askme-cx-oracle-1 sqlplus -s system/Root_cx_2026@FREEPDB1 < /tmp/cx-ora.sql
node scripts/e2e/seed-connectors.mjs clickhouse > /tmp/cx-ch.sql
docker exec -i askme-cx-clickhouse-1 clickhouse-client -u admin_cx --password Root_cx_2026 -d connecteurs --multiquery < /tmp/cx-ch.sql
docker exec askme-cx-cockroachdb-1 ./cockroach sql --insecure -e "CREATE DATABASE IF NOT EXISTS connecteurs"
node scripts/e2e/seed-connectors.mjs cockroachdb | docker exec -i askme-cx-cockroachdb-1 ./cockroach sql --insecure -d connecteurs
# PostgreSQL : base « connecteurs » créée par un superutilisateur, puis
node scripts/e2e/seed-connectors.mjs postgresql | docker exec -i <conteneur postgres> psql -U askme -d connecteurs -q
cd backend/api-gateway && npm run build   # le scénario appelle aussi les connecteurs compilés (dist)
TZ=UTC E2E_PG_PORT=15432 E2E_MYSQL_PORT=13306 E2E_MARIADB_PORT=13307 E2E_SQLSERVER_PORT=11433 \
  E2E_ORACLE_PORT=11521 E2E_CLICKHOUSE_PORT=18123 E2E_COCKROACH_PORT=26257 node scripts/e2e/connectors.e2e.mjs
```
| Moteur | Port local | Compte d'administration |
|---|---|---|
| MySQL / MariaDB | 13306 / 13307 | `root` / `root_cx` |
| SQL Server | 11433 | `sa` / `Root_cx_2026!` |
| Oracle (service `FREEPDB1`) | 11521 | `system` / `Root_cx_2026` |
| ClickHouse (HTTP) | 18123 | `admin_cx` / `Root_cx_2026` |
| CockroachDB (mode non sécurisé) | 26257 | `root`, sans mot de passe |

La gateway doit tourner avec `TZ=UTC` et `TEXT_TO_SQL_PROVIDER=static`, et `ADMIN_EMAILS` doit contenir `admin@askme.test`.
Dernier résultat (21/12/2026) : **195/195** sur les sept moteurs (deux passages), gateway hors Docker. Lot 3 : 105/105 sur quatre
moteurs. Sur un serveur MySQL neuf, la connexion sans TLS a bien été refusée avec le message prévu. Cette vérification
n'est pas dans le script : une fois le mot de passe en cache, MySQL accepte la connexion.
Snowflake et BigQuery ne sont pas couverts : ils n'ont pas d'équivalent local. Seuls leurs traducteurs et leurs fonctions
de conversion sont testés (`dialect-render.spec.ts`, `connector-helpers.spec.ts`).

## Scénario « Étapes du pipeline » (pipeline.e2e.mjs)
Vérifie les routes en flux (SSE) `POST /api/v1/copilot/query/generate/stream` et `/execute/stream` sur la base
`connecteurs` (PostgreSQL, compte `lecteur_cx`) :
- les événements `step` arrivent avant `result`, avec le nom du graphe, du nœud et la durée ;
- le SQL produit est le même que par la route classique ;
- 401 sans jeton, refus d'une table hors couche sémantique ;
- les étapes sont gardées dans la trace de supervision (`metadata.steps`).
```bash
TZ=UTC ASKME_API_URL=http://127.0.0.1:18080/api/v1 E2E_PG_PORT=15432 node scripts/e2e/pipeline.e2e.mjs   # 11 vérifications
```
Dernier résultat (21/12/2026) : **11/11** (deux passages), gateway hors Docker, fournisseur `static`.

## Parcours navigateur (scripts/e2e/ui)
Écrans de la V3 (shadcn-vue), dans un vrai Chromium. Le script `run.sh` utilise l'image Docker officielle de Playwright,
donc aucune bibliothèque système n'est à installer. Le frontend doit tourner sur une origine autorisée par CORS (par
défaut `http://127.0.0.2:5173`), avec la gateway de test derrière le proxy de vite :
```bash
cd frontend && VITE_API_BASE_URL=/api/v1 VITE_API_PROXY_TARGET=http://127.0.0.1:18080 npx vite --host 127.0.0.2 --port 5173
scripts/e2e/ui/run.sh auth.ui.mjs
```
| Parcours | Dernier résultat (21/12/2026) |
|---|---|
| `auth.ui.mjs` (connexion, inscription, page protégée) | 10/10 |
| `sources.ui.mjs` (grille des types et logos, recherche, formulaire PostgreSQL, schémas, test, ajout, suppression) | 19/19 |
| `offline.ui.mjs` (API pas encore prête : attente, session conservée ; API simulée) | 7/7 |
| `datasets.ui.mjs` (tables, graphe Vue Flow, relations, recherche, menu contextuel, aperçu ag-Grid, plein écran) | 11/11 |
| `chat.ui.mjs` (question, étapes en flux SSE, inspecteur, agrandissement, épinglage, ajout à un tableau, place de la prévision) | 25/25 |
| `semantic.ui.mjs` (génération sans LLM, sauvegarde, suppression) | 9/9 |
| `dashboards.ui.mjs` (création, graphiques immobiles au repos, hiérarchie année → mois au clic, couleurs, éditeur qui défile, KPI, palette, copilote de widget, suppression) | 37/37 |
| `admin.ui.mjs` (utilisateurs, modèles IA, supervision) | 9/9 |
| `a11y.ui.mjs dark` puis `light` (axe-core WCAG A/AA sur 15 vues, clavier, mobile) | 20/20 et 20/20 |

Les parcours peuvent tourner en parallèle (3 ou 4 à la fois), sauf `chat.ui.mjs`, à lancer seul : l'application ouvre la première
source de la liste, qui peut être celle d'un autre parcours. Les barres de défilement restent visibles, car elles peuvent provoquer des défauts. `dashboards.ui.mjs` et `a11y.ui.mjs` demandent aussi
dashboard-service (port 3007).

## Derniers résultats (14/12/2026)

Sécurité 21/21 · utilisateurs 17/17 · dashboards 5/5 · conversations 3/3 · modèles IA 25/25, soit **71/71 vérifications**.
Les ajouts de la version 2.2 (cache sémantique, historique MongoDB) ne sont pas encore couverts : ils ne sont pas branchés.
