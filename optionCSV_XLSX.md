# Sources de données multiples : bases SQL, entrepôts cloud et fichiers CSV / XLSX

*AskMe Studio — plan d'implémentation — version 2 du 20/12/2026*
*Équipe : HFIDH Sami, NAOUADIR Moussa, KRIBICHE Ayoube — Master IGOV-TAM (S3), FSR*

> La version 1 de ce document ne traitait que les fichiers CSV / XLSX. Cette version l'élargit à **toutes les familles de sources** : PostgreSQL et ses variantes, MySQL, MariaDB, SQL Server, Oracle, Snowflake, BigQuery, ClickHouse, SQLite, MongoDB et les fichiers. La partie fichiers est conservée et devient le « mode import » (section 9).

---

## Sommaire

1. Objectif
2. Point de départ (code v2.2)
3. Catalogue des sources prévues
4. Architecture : deux modes, une seule chaîne de sécurité
5. Le contrat d'un connecteur
6. Le traducteur de dialecte
7. Lecture seule, délai et validation à blanc, moteur par moteur
8. Profilage, sécurité réseau et identifiants
9. Mode import : fichiers CSV / XLSX et autres sources
10. Frontend : un formulaire généré depuis le catalogue
11. Plan de réalisation par lots
12. Tests
13. Hors périmètre
14. Définition de « terminé »

---

## 1. Objectif

Permettre à chaque utilisateur de **brancher la source qui correspond à son cas** et de l'analyser avec les mêmes outils : couche sémantique, questions en langage naturel, Text-to-SQL, graphiques, narration, prévision et dashboards.

Voici quelques exemples de cas :
- une PME avec un ERP sous SQL Server ;
- une administration avec Oracle ;
- une startup avec MySQL ou Supabase ;
- un service marketing avec un entrepôt BigQuery ou Snowflake ;
- un enseignant ou un étudiant avec un simple fichier Excel.

**Critère de réussite** : la même question (« chiffre d'affaires par région en 2025 ») posée sur le même jeu de données chargé dans PostgreSQL, MySQL, SQL Server et un fichier XLSX donne **exactement les mêmes chiffres**, avec les mêmes protections (garde SQL, SQL approuvé, lecture seule).

---

## 2. Point de départ (code v2.2, vérifié le 20/12/2026)

| Élément | État actuel | Fichier |
|---|---|---|
| Moteurs interrogeables | **PostgreSQL uniquement** | `copilot/query-execution.service.ts` (client `pg`) |
| MongoDB | Connexion et profilage seulement, pas de requêtes | `metadata-service`, `datasource-service` |
| MySQL, SQL Server, Oracle… | **Aucun pilote, aucun code** | — |
| CSV / Excel | Type déclaré, mais aucun fichier lu ; tables fictives (BUG-01) | `metadata-service/src/app.service.ts` |
| SQL généré | Un **sous-ensemble de PostgreSQL** : `SELECT`, agrégats, `JOIN`, `WHERE`, `GROUP BY`, `ORDER BY`, `LIMIT`, `ILIKE`, et seulement 11 fonctions (`sum`, `avg`, `count`, `min`, `max`, `date_trunc`, `extract`, `nullif`, `coalesce`, `round`, `cast`) | `copilot/sql-security-guard.service.ts` |
| Prompt LLM | « Generate one read-only **PostgreSQL** SELECT query… » | `text-to-sql-generator.service.ts` ~l. 1530 |
| Constructeurs SQL déterministes | Écrivent du PostgreSQL : `date_trunc`, `ILIKE`, `GROUP BY period`, `LIMIT`, `$n` | `text-to-sql-generator.service.ts` (~l. 2643, 2667, 3117), `backend/libs/common/src/contracts/sql-builder.ts` |
| Lecture seule et délai | `BEGIN TRANSACTION READ ONLY` + `SET LOCAL statement_timeout` + `ROLLBACK` | `query-execution.service.ts` l. 84-103 |
| Validation à blanc | `EXPLAIN` | `query-execution.service.ts` l. 118 |
| Politique d'hôtes (anti-SSRF) | Générique (résolution DNS, hôtes internes), mais **port par défaut 5432** | `datasources/datasource-host.policy.ts` |
| Colonne `app_datasources.type` | `TEXT` sans contrainte : **aucune migration nécessaire** pour de nouveaux types | `common/database/database.service.ts` |
| Bibliothèque partagée | `backend/libs/common` (`@askme/common`) existe déjà dans le monorepo | `pnpm-workspace.yaml` |

**Ce qu'il faut en retenir** : toute la plateforme « pense » en PostgreSQL. Il ne faut pas tout réécrire, mais trouver **un point unique** où brancher les autres moteurs. C'est l'objet de la section 4.

Tickets Jira existants : **AS-17** (US-012), **AS-50 à AS-55**, **AS-19** (US-021), **AS-98** (BUG-01) pour les fichiers, et **AS-24 / AS-59** pour les requêtes MongoDB. Les autres moteurs n'ont pas encore de ticket (voir section 11).

---

## 3. Catalogue des sources prévues

Deux modes existent (expliqués en section 4) :
- **Direct** : AskMe interroge la base de l'utilisateur en temps réel.
- **Import** : AskMe copie les données dans sa base d'analyse, puis les interroge.

| Famille | Sources | Mode | Pilote Node.js (version vérifiée sur npm) | Lot |
|---|---|---|---|---|
| PostgreSQL | PostgreSQL (existant) | Direct | `pg` 8.x (déjà installé) | — |
| Variantes PostgreSQL | Supabase, Neon, Amazon Aurora PostgreSQL, Azure Database for PostgreSQL, Google Cloud SQL PostgreSQL, TimescaleDB | Direct | `pg` (même protocole, même dialecte) | 4 |
| | Amazon Redshift, CockroachDB, YugabyteDB | Direct | `pg` | 4 (*à vérifier : dialecte proche mais pas identique*) |
| MySQL | MySQL 8, Amazon Aurora MySQL, Azure / Cloud SQL MySQL | Direct | `mysql2` 3.27.0 | 2 |
| MariaDB | MariaDB 10.x / 11.x | Direct | `mysql2` 3.27.0 | 2 |
| Microsoft | SQL Server 2016+, Azure SQL Database | Direct | `mssql` 12.8.9 (basé sur `tedious`, 100 % JavaScript) | 3 |
| Oracle | Oracle Database 12c+ (dont 19c, 21c, 23ai Free) | Direct | `oracledb` 26.1.0 en mode *Thin* (100 % JavaScript, sans Instant Client) | 4 |
| Entrepôts cloud | Snowflake | Direct | `snowflake-sdk` 3.5.0 | 5 |
| | Google BigQuery | Direct | `@google-cloud/bigquery` 9.7.2 | 5 |
| | ClickHouse | Direct | `@clickhouse/client` 1.26.0 | 5 |
| Fichiers | CSV, Excel `.xlsx` | Import | `csv-parse` 7.0.3, `exceljs` 4.4.0 | 1 |
| Base embarquée | SQLite (fichier `.db` / `.sqlite` déposé) | Import | `sql.js` 1.17.0 (WebAssembly, pas de compilation native sur Alpine) | 6 |
| NoSQL | MongoDB (collections aplaties en tables) | Import | `mongodb` 6.x (déjà installé) | 6 |

Pourquoi ce découpage :
- Les **variantes PostgreSQL** ne coûtent presque rien : ce sont des préréglages (port, SSL obligatoire, aide à la saisie).
- **MySQL / MariaDB** et **SQL Server** couvrent la plupart des bases d'entreprise : ils passent en premier.
- **MongoDB et SQLite** passent par l'import : on obtient des tables sans écrire un nouveau moteur de requêtes. Cela débloque aussi AS-24 / AS-59 (requêtes MongoDB).

---

## 4. Architecture : deux modes, une seule chaîne de sécurité

### 4.1 Le principe : on écrit et on valide en « AskMe-SQL », on traduit au dernier moment

Le SQL que produit AskMe (par le LLM ou par les constructeurs déterministes) reste dans **un seul langage** : le petit sous-ensemble PostgreSQL que la garde accepte déjà. Appelons-le **AskMe-SQL**.

Pour une source en mode direct :
1. Le LLM ou le constructeur écrit de l'AskMe-SQL (**rien ne change**).
2. La garde SQL, la conformité sémantique et le registre SQL approuvé vérifient l'AskMe-SQL (**rien ne change**).
3. **Nouveau** : le traducteur de dialecte réécrit la requête validée pour le moteur cible (MySQL, T-SQL, Oracle…).
4. Le connecteur du moteur fait la validation à blanc puis l'exécution en lecture seule.

```mermaid
flowchart LR
    Q[Question] --> G[LLM ou constructeur<br/>écrit de l'AskMe-SQL]
    G --> S1[Garde SQL<br/>+ conformité sémantique<br/>+ SQL approuvé]
    S1 -->|AST validé| T[Traducteur de dialecte<br/>NOUVEAU]
    T --> C{Connecteur}
    C -->|mode direct| PG[(PostgreSQL)]
    C -->|mode direct| MY[(MySQL / MariaDB)]
    C -->|mode direct| MS[(SQL Server)]
    C -->|mode direct| OR[(Oracle)]
    C -->|mode direct| CL[(Snowflake / BigQuery / ClickHouse)]
    C -->|mode import| AF[(PostgreSQL askme_files<br/>fichiers, SQLite, MongoDB)]
```

### 4.2 Pourquoi ce choix (et pas « le LLM écrit directement du MySQL ou du T-SQL »)

| Critère | Traduire depuis AskMe-SQL ✅ | Générer nativement par moteur ❌ |
|---|---|---|
| Garde SQL | **Une seule**, déjà testée | Une par dialecte : il faut connaître les pièges de chacun (commentaires exécutables `/*! … */` de MySQL, lots T-SQL, `EXEC`, `OPENROWSET`, paquets `DBMS_*` d'Oracle…) |
| SQL réellement envoyé | Produit **par notre code**, à partir d'un arbre validé : seules les constructions autorisées peuvent sortir | Texte écrit par le LLM : tout ce que la garde laisse passer part vers la base |
| Registre SQL approuvé, cache sémantique, dashboards | Inchangés (ils stockent de l'AskMe-SQL) | À dupliquer par dialecte |
| Prompt, évaluations, formules KPI | Inchangés | À réécrire par moteur |
| Coût | Un traducteur d'environ 300 lignes, avec des tests « golden » | Beaucoup de code et une sécurité à re-auditer pour chaque moteur |

Le dashboard enregistre l'AskMe-SQL. Si un jour la source passe de MySQL à PostgreSQL, il continue de fonctionner.

### 4.3 Pourquoi pas un traducteur « tout fait »

Nous avons testé `node-sql-parser` 5.4.0 le 20/12/2026 sur une requête AskMe typique. Il **lit** correctement l'AskMe-SQL : `date_trunc`, `ILIKE`, `LIMIT` et les identifiants entre guillemets sont bien reconnus dans l'arbre. En revanche, sa fonction `sqlify` **ne traduit pas le sens** vers les autres moteurs :
- **T-SQL** : `LIMIT 10` est laissé tel quel, alors qu'il faut `TOP (10)` ;
- **tous les moteurs** : `date_trunc` et `ILIKE` sont recopiés sans adaptation ;
- **MySQL** : `"region"` reste entre guillemets doubles. Pour MySQL, c'est **une chaîne de caractères** et non une colonne, donc **des résultats faux sans aucune erreur**.

**Décision** : utiliser `node-sql-parser` pour **lire** l'AskMe-SQL (l'arbre est fiable) et écrire **notre propre rendu** par moteur. C'est faisable parce que la garde limite déjà la requête à une dizaine de constructions.

### 4.4 Où vit le code

Le dépôt a déjà `backend/libs/common` (`@askme/common`). On suit le même modèle avec une nouvelle bibliothèque, partagée par la gateway et `metadata-service` :

```text
backend/libs/connectors/            (@askme/connectors)
├── src/
│   ├── index.ts                     Registre : engineId → connecteur
│   ├── catalog.ts                   Catalogue des moteurs (libellés, champs du formulaire, ports, mode)
│   ├── connector.ts                 Interface SqlConnector (section 5)
│   ├── dialect/
│   │   ├── render.ts                Parcours de l'arbre AskMe-SQL → SQL natif
│   │   ├── postgres.ts  mysql.ts  tsql.ts  oracle.ts  snowflake.ts  bigquery.ts  clickhouse.ts
│   │   └── render.spec.ts           Tests « golden » (section 12)
│   └── engines/
│       ├── postgres.connector.ts    Code actuel de query-execution, déplacé (pas réécrit)
│       ├── mysql.connector.ts  mssql.connector.ts  oracle.connector.ts
│       └── snowflake.connector.ts  bigquery.connector.ts  clickhouse.connector.ts
└── package.json                     Pilotes en dépendances
```

Les pilotes sont chargés **à la demande** (`await import('mssql')`), au premier usage du moteur. La gateway démarre aussi vite qu'aujourd'hui, et un pilote absent ne fait pas tomber les autres moteurs.

---

## 5. Le contrat d'un connecteur

```ts
export type EngineId =
  | 'postgresql' | 'mysql' | 'mariadb' | 'sqlserver' | 'oracle'
  | 'snowflake' | 'bigquery' | 'clickhouse';

export interface ConnectorContext {
  connectionConfig: Record<string, unknown>; // hôte, port, base, schéma… (déjà validés par la politique d'hôtes)
  credentials: Record<string, unknown>;      // déchiffrés par DatasourceCryptoService
}

export interface SqlConnector {
  readonly engine: EngineId;
  /** Teste la connexion et renvoie la version du serveur ; refuse un compte qui peut écrire (section 7.2). */
  test(ctx: ConnectorContext): Promise<{ serverVersion: string; warnings: string[] }>;
  listTables(ctx: ConnectorContext): Promise<Array<{ schema: string; name: string; kind: 'table' | 'view' }>>;
  getColumns(ctx: ConnectorContext, table: string): Promise<Array<{ name: string; dataType: string; isNullable: boolean }>>;
  /** Équivalent d'EXPLAIN : vérifie la requête sans renvoyer de données. */
  dryRun(ctx: ConnectorContext, nativeSql: string, params: unknown[]): Promise<void>;
  /** Exécution en lecture seule, avec délai ; lignes normalisées comme aujourd'hui (nombres en number, dates en ISO). */
  executeReadOnly(
    ctx: ConnectorContext, nativeSql: string, params: unknown[], opts: { timeoutMs: number; maxRows: number }
  ): Promise<{ columns: string[]; rows: Array<Record<string, string | number | null>> }>;
}
```

Volontairement **pas** de méthode « statistiques de profilage ». Les comptages, valeurs distinctes, minimum et maximum s'écrivent en AskMe-SQL et passent par `executeReadOnly`, donc par le traducteur. Un seul chemin à tester.

**Normalisation des résultats.** Le frontend reçoit aujourd'hui ce que produit `normalizeResultRow` (`numeric` et `bigint` convertis en `number`). Chaque connecteur doit rendre **la même forme**. Points connus :
- `mysql2` renvoie les `DECIMAL` en chaîne par défaut (option `decimalNumbers`) ;
- `mssql` renvoie les `bigint` en chaîne ;
- BigQuery renvoie des objets pour les `NUMERIC` et les dates ;
- ClickHouse met les entiers 64 bits entre guillemets en JSON.

La fonction `normalizeResultRow` existante est déplacée dans la bibliothèque et réutilisée par tous les connecteurs.

**Branchement dans le code existant** (deux endroits seulement) :
- `QueryExecutionService.execute(...)` et `.dryRun(...)` : `const c = connectors.get(context.type); const { sql, params } = render(askmeSql, c.engine, hints); return c.executeReadOnly(...)`.
- Dans `text-to-sql-generator.service.ts` (~l. 1133), le test `context.type === 'postgresql'` devient `connectors.has(context.type)`.

---

## 6. Le traducteur de dialecte

Il parcourt l'arbre produit par `node-sql-parser` (lecture en dialecte PostgreSQL) et réécrit **uniquement** les constructions qu'AskMe autorise. Tout nœud inconnu provoque une **erreur**, jamais une recopie telle quelle.

### 6.1 Règles de traduction

| Construction AskMe-SQL | MySQL / MariaDB | SQL Server (T-SQL) | Oracle 12c+ | Snowflake | BigQuery | ClickHouse |
|---|---|---|---|---|---|---|
| Identifiant `"x"` | `` `x` `` | `[x]` | `"x"` (casse exacte) | `"x"` (casse exacte) | `` `x` `` | `"x"` |
| `LIMIT n` | `LIMIT n` | `SELECT TOP (n) …` | `FETCH FIRST n ROWS ONLY` | `LIMIT n` | `LIMIT n` | `LIMIT n` |
| `date_trunc('month', d)` | `CAST(DATE_FORMAT(d, '%Y-%m-01') AS DATE)` | 2022+ : `DATETRUNC(month, d)` ; avant : `DATEFROMPARTS(YEAR(d), MONTH(d), 1)` | `TRUNC(d, 'MM')` | identique | `DATE_TRUNC(d, MONTH)` (ou `TIMESTAMP_TRUNC` selon le type) | identique |
| `EXTRACT(YEAR FROM d)` | identique | `DATEPART(year, d)` | identique | identique | identique | identique |
| `a ILIKE b` | `LOWER(a) LIKE LOWER(b)` | `LOWER(a) LIKE LOWER(b)` | `LOWER(a) LIKE LOWER(b)` | identique | `LOWER(a) LIKE LOWER(b)` | identique |
| `GROUP BY alias` | identique | **remplacer l'alias par son expression** | **remplacer l'alias par son expression** | identique | identique | identique |
| `ROUND(x)` (1 argument) | identique | `ROUND(x, 0)` (2 arguments obligatoires) | identique | identique | identique | identique |
| `CAST(x AS numeric)` | `DECIMAL(38, 10)` | `DECIMAL(38, 10)` | `NUMBER` | identique | `NUMERIC` | `Decimal(38, 10)` |
| Paramètre `$1` | `?` | `@p1` | `:1` | `?` | `@p1` | `{p1:Type}` |
| Littéral `'a\b'` | **doubler la barre oblique inverse** (MySQL l'interprète par défaut) | identique | identique | identique | identique | **doubler la barre oblique inverse** |

Ce tableau est la spécification du traducteur, et chaque ligne devient un test (section 12.1).

### 6.2 Points d'attention

- **`GROUP BY period`** est produit par le constructeur de séries temporelles (~l. 2667). SQL Server et Oracle refusent un alias dans `GROUP BY` : le traducteur doit remettre l'expression complète.
- **Granularités de date** : `day`, `week`, `month`, `quarter` et `year` doivent toutes être couvertes. Par exemple, pour MySQL, `quarter` s'écrit `MAKEDATE(YEAR(d), 1) + INTERVAL QUARTER(d) - 1 QUARTER`.
- **Version du serveur** : `test()` la renvoie et elle est enregistrée dans `connection_config.serverVersion`. Elle permet de choisir `DATETRUNC` (SQL Server 2022+) ou `DATEFROMPARTS`, et de distinguer MySQL de MariaDB pour le délai (section 7).
- **Échappement des identifiants** : `` ` `` est doublé pour MySQL, `]` est doublé pour SQL Server, `"` est doublé pour les autres moteurs.
- **Affichage** : l'interface montre l'AskMe-SQL (lisible, identique pour tous les moteurs). Le SQL natif est visible dans les « détails techniques », utile pour la soutenance.

---

## 7. Lecture seule, délai et validation à blanc, moteur par moteur

### 7.1 Tableau de référence

| Moteur | Lecture seule imposée par le serveur | Délai maximal | Validation à blanc (niveau 4) |
|---|---|---|---|
| PostgreSQL et variantes | `BEGIN TRANSACTION READ ONLY` … `ROLLBACK` (existant) | `SET LOCAL statement_timeout` (existant) | `EXPLAIN` (existant) |
| MySQL | `START TRANSACTION READ ONLY` … `ROLLBACK` | `SET SESSION max_execution_time = <ms>` | `EXPLAIN` |
| MariaDB | `START TRANSACTION READ ONLY` … `ROLLBACK` | `SET SESSION max_statement_time = <secondes>` | `EXPLAIN` |
| SQL Server | **Aucune transaction en lecture seule** : compte en lecture seule obligatoire (rôle `db_datareader`) + `BEGIN TRAN` … `ROLLBACK` | `requestTimeout` du pilote `mssql` | `sp_describe_first_result_set @tsql = N'…'` (analyse sans exécuter) |
| Oracle | `SET TRANSACTION READ ONLY` … `ROLLBACK` | `connection.callTimeout` du pilote | `SELECT * FROM (<requête>) WHERE 1 = 0` (`EXPLAIN PLAN` écrit dans `PLAN_TABLE`, donc il est exclu) |
| Snowflake | Pas de transaction en lecture seule : **rôle Snowflake avec `SELECT` seulement** | `ALTER SESSION SET STATEMENT_TIMEOUT_IN_SECONDS` | `EXPLAIN` |
| BigQuery | Compte de service avec les rôles *BigQuery Data Viewer* + *Job User* | `jobTimeoutMs` + plafond de coût `maximumBytesBilled` | `dryRun: true` (natif, gratuit) |
| ClickHouse | Paramètre `readonly = 1` sur chaque requête | Paramètre `max_execution_time` | `EXPLAIN` |
| Mode import | Compte lecteur dédié par source (section 9.4) + `READ ONLY` | Comme PostgreSQL | Comme PostgreSQL |

### 7.2 Quand le serveur ne garantit pas la lecture seule

Pour **SQL Server et Snowflake**, le niveau 5 de sécurité est plus faible que pour PostgreSQL, car le serveur n'interdit pas l'écriture dans la transaction. On compense de trois façons :
1. **À la connexion**, `test()` vérifie les droits du compte et **refuse la source** si le compte peut écrire.
   - SQL Server : `IS_SRVROLEMEMBER('sysadmin')`, `IS_ROLEMEMBER('db_owner')`, `IS_ROLEMEMBER('db_datawriter')`, `HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'INSERT')`.
   - Snowflake : `SHOW GRANTS TO ROLE <rôle>`, refus si un privilège autre que `SELECT` / `USAGE` est présent.
2. Les niveaux 1 à 4 restent identiques : seul un `SELECT` validé et traduit par notre code peut partir.
3. La documentation utilisateur explique comment créer un compte en lecture seule (script fourni pour chaque moteur, voir 8.3).

À écrire honnêtement dans le rapport (chapitre 8) : *« Pour SQL Server et Snowflake, la lecture seule repose sur les droits du compte, vérifiés à la connexion, et non sur la transaction. »*

---

## 8. Profilage, sécurité réseau et identifiants

### 8.1 Profilage (`metadata-service`)

`metadata-service` utilise la bibliothèque `@askme/connectors` au lieu de son propre client `pg`. La liste des tables et des colonnes vient du catalogue de chaque moteur :

| Moteur | Source du catalogue |
|---|---|
| PostgreSQL, MySQL, MariaDB, SQL Server, Snowflake, Redshift | `information_schema.tables` / `information_schema.columns` |
| Oracle | `ALL_TABLES`, `ALL_VIEWS`, `ALL_TAB_COLUMNS` (filtrés sur le propriétaire choisi) |
| BigQuery | `<projet>.<dataset>.INFORMATION_SCHEMA.COLUMNS` |
| ClickHouse | `system.tables`, `system.columns` |

Les statistiques (nombre de lignes, distincts, minimum, maximum, valeurs nulles) sont écrites **une fois** en AskMe-SQL, puis traduites. Les types natifs (`NVARCHAR`, `NUMBER(10,2)`, `Int64`…) sont rapprochés des types sémantiques existants (texte, nombre, date, booléen) par une table de correspondance par moteur, dans `catalog.ts`.

### 8.2 Sécurité réseau (politique d'hôtes)

- `assertAllowedDatasourceConfig` reste le **seul point d'entrée** ; il est simplement rendu générique :
  - le port par défaut vient du catalogue (3306, 1433, 1521, 8443…) au lieu de 5432 en dur ;
  - la liste `INTERNAL_HOSTS` et la liste blanche `ALLOWED_DATASOURCE_HOSTS` ne changent pas ;
  - la règle « même serveur que la plateforme » reste valable : la plateforme est un PostgreSQL.
- **Snowflake** : l'hôte n'est pas saisi par l'utilisateur. Il est construit par le serveur à partir de l'identifiant de compte (`<compte>.snowflakecomputing.com`), après contrôle par une expression régulière stricte.
- **BigQuery** : pas d'hôte. Les appels partent vers les API Google.
- **Chiffrement du transport** :
  - `mssql` : `encrypt: true`, et `trustServerCertificate` seulement si l'utilisateur coche une case « certificat auto-signé », jamais par défaut ;
  - MySQL : option `ssl` ;
  - Oracle : connexion TCPS ;
  - fournisseurs cloud (Supabase, Neon, Azure…) : SSL obligatoire dans le préréglage.

### 8.3 Identifiants par moteur

Tous les secrets sont stockés **chiffrés** dans `encrypted_credentials`, comme aujourd'hui (`DatasourceCryptoService`). Rappel : changer `DATASOURCE_SECRET` rend les secrets existants illisibles.

| Moteur | Champs |
|---|---|
| PostgreSQL et variantes, MySQL, MariaDB | hôte, port, base, utilisateur, mot de passe, schéma (PostgreSQL), SSL |
| SQL Server | hôte, port, base, schéma (`dbo` par défaut), utilisateur, mot de passe, chiffrement |
| Oracle | hôte, port, *service name*, propriétaire (schéma), utilisateur, mot de passe |
| Snowflake | identifiant de compte, utilisateur de **type SERVICE**, **clé privée** (paire de clés), entrepôt (*warehouse*), base, schéma, rôle |
| BigQuery | projet, dataset, localisation, **clé JSON du compte de service**, plafond d'octets facturés |
| ClickHouse | URL (https), base, utilisateur, mot de passe |

**Snowflake : clé privée et non mot de passe.** Snowflake impose une authentification forte et interdit les mots de passe aux utilisateurs techniques de type `SERVICE`. Pour les utilisateurs existants, l'obligation s'applique entre août et octobre 2026 : elle est donc **déjà en vigueur**. Le connecteur Snowflake doit donc utiliser l'authentification par paire de clés.

**Scripts « compte en lecture seule »** à fournir dans `docs/connecteurs/` :
- MySQL : `CREATE USER … ; GRANT SELECT ON base.* TO …` ;
- SQL Server : `CREATE LOGIN … ; CREATE USER … ; ALTER ROLE db_datareader ADD MEMBER …` ;
- Oracle : `GRANT CREATE SESSION … ; GRANT SELECT ON … TO …` ;
- Snowflake : rôle avec `USAGE` sur la base, le schéma et l'entrepôt, plus `SELECT` sur les tables.

---

## 9. Mode import : fichiers CSV / XLSX et autres sources

Le mode import sert à tout ce qui n'est pas une base SQL interrogeable en direct :
- les fichiers CSV et XLSX (lot 1) ;
- SQLite et MongoDB (lot 6).

Les données sont copiées dans une base PostgreSQL dédiée. La source devient alors une source PostgreSQL ordinaire, et toute la chaîne fonctionne sans modification.

### 9.1 Pourquoi importer plutôt que lire le fichier en direct

| Approche | Décision |
|---|---|
| **Importer dans une base PostgreSQL dédiée** | ✅ Retenue. Toute la chaîne existante fonctionne. |
| Moteur embarqué (DuckDB) qui lit le fichier | ❌ Un moteur de plus à traduire, à profiler et à sécuriser |
| Lecture en mémoire et filtrage en JavaScript | ❌ Pas de SQL, donc plus de Text-to-SQL |

### 9.2 Base, schémas et isolation

1. **Base dédiée** `askme_files`, distincte de la base de la plateforme `askme`. La gateway la crée au démarrage si elle n'existe pas. Les scripts `docker-entrypoint-initdb.d` ne s'exécutent qu'à la création du volume, et le vôtre existe déjà.
2. **Un schéma par source** : `f_<id de la source>`.
3. **Un compte PostgreSQL par source**, en lecture seule sur son seul schéma (`f_<id>_reader`), avec un mot de passe aléatoire stocké **chiffré** dans `encrypted_credentials`. Exécuter une seule fois : `REVOKE ALL ON DATABASE askme_files FROM PUBLIC;`
4. **L'hôte et la base sont fixés par le serveur**, jamais par le client. Pour une source importée, `connection_config` ne contient que `{ format, schema, fileName }`. Dans `resolveDatasourceContext`, une branche dédiée construit un contexte PostgreSQL à partir de `POSTGRES_URL` et `FILES_DB_NAME`. C'est le **seul** chemin qui peut viser l'hôte interne `postgres`.
5. **La route générique `POST /datasources` refuse les types en mode import.** Ils passent uniquement par les routes d'import, sinon un client pourrait déclarer une source « csv » pointant vers un hôte arbitraire.
6. **Suppression** de la source : `DROP SCHEMA … CASCADE` puis `DROP ROLE`.

```ts
// datasource-manager.service.ts → resolveDatasourceContext
if (IMPORT_TYPES.has(row.type)) {
  // Source importée : contexte construit côté serveur (hôte interne autorisé seulement ici), compte lecteur propre à la source.
  const platform = new URL(process.env.POSTGRES_URL!);
  return {
    type: 'postgresql',
    sourceFormat: row.type, // affichage (« fichier », « SQLite »…) ; la suite de la chaîne voit du PostgreSQL
    connectionConfig: {
      host: platform.hostname,
      port: Number(platform.port || 5432),
      database: process.env.FILES_DB_NAME || 'askme_files',
      schema: row.connection_config.schema
    },
    credentials
  };
}
await assertAllowedDatasourceConfig(row.connection_config || {}, credentials); // inchangé pour les autres sources
```

### 9.3 Contrôles des fichiers déposés

- Taille maximale : 50 Mo par défaut (`FILE_UPLOAD_MAX_MB`).
- Extension **et signature réelle** :
  - `.xlsx` commence par `PK\x03\x04` ;
  - SQLite commence par `SQLite format 3\0` ;
  - un CSV ne contient pas d'octet nul.
- `.xls` (ancien format binaire) refusé, avec le message « Enregistrez le fichier au format .xlsx ».
- Lecture **en flux** avec des limites : 1 000 000 de lignes, 200 colonnes, 20 feuilles, 10 000 caractères par cellule. L'import s'arrête dès qu'une limite est dépassée.
- Excel :
  - on enregistre le **résultat** des formules, jamais la formule ;
  - `#DIV/0!` et `#N/A` deviennent `NULL` ;
  - les feuilles cachées sont ignorées, avec un avertissement.
- **N'utilisez pas le paquet npm `xlsx`** (SheetJS) : la version publiée sur npm (0.18.5) reste exposée à la faille CVE-2023-30533 (*prototype pollution* à la lecture d'un fichier piégé). La version corrigée n'est distribuée que sur le CDN de SheetJS. Utilisez `exceljs`.
- Le fichier d'origine est supprimé du disque juste après l'import (`finally`).

### 9.4 Lecture des formats

**CSV**

| Difficulté | Règle |
|---|---|
| Séparateur | Détection sur 20 lignes parmi `,` `;` tabulation `\|` : celui qui donne un nombre de colonnes **stable** et supérieur à 1. L'utilisateur peut le forcer. |
| Encodage | UTF-8 (avec ou sans BOM) ; sinon Windows-1252 via `iconv-lite` (fréquent avec Excel en français) |
| En-tête | Première ligne non vide, désactivable (colonnes `colonne_1`, `colonne_2`…) |
| Lignes de longueur différente | Complétées par des vides ; avertissement dans le rapport |

**XLSX** : `new ExcelJS.stream.xlsx.WorkbookReader(path, { sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', worksheets: 'emit' })`, avec **une table par feuille non vide**.

```ts
/** Valeur exploitable d'une cellule Excel : jamais une formule. */
function cellValue(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, any>;
    if ('result' in o) return o.result ?? null;                             // formule → résultat calculé
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join('');
    if ('text' in o) return o.text;                                         // lien hypertexte
    if ('error' in o) return null;                                          // #DIV/0!, #N/A…
  }
  return v ?? null;
}
```

**SQLite (lot 6)** : le fichier est ouvert en mémoire avec `sql.js`. Chaque table est relue ligne à ligne et réinjectée dans le même pipeline (détection des types puis insertion). Pas de compilation native, donc l'image `node:20-alpine` actuelle suffit.

**MongoDB (lot 6)** : chaque collection choisie devient une table.
- Les champs imbriqués sont aplatis (`client.ville` → `client_ville`) sur 2 niveaux.
- Les tableaux sont stockés en `jsonb`.
- La structure est estimée sur un échantillon de 1 000 documents, puis appliquée à toute la collection.

### 9.5 Noms de colonnes

```ts
const RESERVED = new Set(['select', 'from', 'where', 'group', 'order', 'by', 'table', 'user', 'limit', 'offset', 'date', 'year', 'month']);

/** « Chiffre d'affaires (DH) » → chiffre_d_affaires_dh ; identifiant PostgreSQL sûr et unique. */
export function toSqlIdentifier(label: string, taken: Set<string>, fallback: string): string {
  let id = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 55) || fallback;
  if (/^[0-9]/.test(id)) id = `c_${id}`;
  if (RESERVED.has(id)) id = `${id}_col`;
  let unique = id, n = 2;
  while (taken.has(unique)) unique = `${id}_${n++}`;
  taken.add(unique);
  return unique;
}
```

Le **nom d'origine** (« Chiffre d'affaires (DH) ») est conservé dans le rapport d'import et devient le **nom métier** de la colonne dans la couche sémantique.

### 9.6 Détection des types (sur tout le fichier, avant l'insertion)

| Type PostgreSQL | Si **toutes** les valeurs non vides sont… | Exemples |
|---|---|---|
| `bigint` | des entiers | `12`, `-3`, `1 200` |
| `numeric` | des nombres, **virgule décimale française acceptée** | `12,50`, `1 234,5`, `3.14` |
| `boolean` | `true/false`, `vrai/faux`, `oui/non` | |
| `date` | `AAAA-MM-JJ`, `JJ/MM/AAAA` ou dates Excel | `2025-03-01`, `01/03/2025` |
| `timestamp` | dates avec heure | `2025-03-01 14:30` |
| `text` | **sinon** : type de repli, jamais d'échec | |

Précautions :
- Les codes qui commencent par `0` (`01000`, `00123`) restent du texte.
- `0/1` n'est pas converti en booléen.
- Les valeurs vides deviennent `NULL`.

Insertion : `CREATE TABLE`, puis `INSERT` paramétrés par lots de 500 lignes. Le lot est réduit si `lignes × colonnes` dépasse 60 000 paramètres (la limite de PostgreSQL est 65 535). Tout se fait dans **une transaction**, donc rien n'est créé en cas d'erreur.

### 9.7 Suivi des imports et nouvelles versions

```sql
CREATE TABLE IF NOT EXISTS app_file_imports (
  id TEXT PRIMARY KEY,
  datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv', 'excel', 'sqlite', 'mongodb')),
  size_bytes BIGINT,
  sha256 TEXT,
  schema_name TEXT NOT NULL,
  report JSONB NOT NULL,          -- tables, lignes, colonnes (nom d'origine → nom SQL, type, exemple), avertissements
  status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**Remplacer un fichier ou rafraîchir une collection MongoDB** :
1. Import dans un schéma temporaire.
2. Si tout réussit, échange des schémas dans une transaction, puis remise des droits au compte lecteur.
3. Si les colonnes sont identiques, la couche sémantique est conservée ; sinon, l'utilisateur est averti.
4. Le cache sémantique de la source est vidé, s'il est branché (US-104).

### 9.8 Routes d'import

| Route | Rôle | Accès |
|---|---|---|
| `POST /api/v1/datasources/files` | Dépose un CSV, un XLSX ou un fichier SQLite, crée la source et l'importe ; renvoie le rapport | Admin, Analyst |
| `POST /api/v1/datasources/:id/files` | Nouvelle version du fichier | Propriétaire |
| `POST /api/v1/datasources/:id/import` | Rafraîchit une source importée depuis MongoDB | Propriétaire |
| `GET /api/v1/datasources/:id/imports` | Historique et dernier rapport | Propriétaire |

Pour l'upload : `FileInterceptor('file', { dest: os.tmpdir(), limits: { fileSize, files: 1 } })` (`@nestjs/platform-express`, déjà installé).

---

## 10. Frontend : un formulaire généré depuis le catalogue

Aujourd'hui, `DataSourceManager.vue` contient la liste des types en dur (`['postgresql', 'mongodb', 'csv', 'excel']`, l. 261) et les champs du formulaire. Avec une dizaine de moteurs, ce n'est plus tenable.

- **Nouvelle route** `GET /api/v1/datasources/engines` : elle renvoie le catalogue (`catalog.ts`). Pour chaque moteur : identifiant, libellé, famille, mode (direct ou import), port par défaut, et la liste des champs (`key`, `label`, `type`, `required`, `secret`, `default`).
- **Le formulaire est construit à partir de ce catalogue.** Ajouter un moteur ne demande plus de toucher au frontend.
- Choix du moteur par **familles** (Bases relationnelles · Entrepôts cloud · Fichiers · NoSQL), avec une icône générique par famille.
- Les **préréglages** (Supabase, Neon, Azure…) préremplissent le port et activent SSL.
- Pour les fichiers :
  - sélecteur de fichier, barre de progression (`onUploadProgress`) et options (séparateur, ligne d'en-tête) ;
  - après l'import, affichage du **rapport** : tables, lignes, colonnes avec nom d'origine, type et exemple.
- Un message clair après le test de connexion :
  - si le compte peut écrire : « Ce compte peut modifier la base. Utilisez un compte en lecture seule (voir le guide). » ;
  - la version du serveur détectée est affichée.
- Traductions FR, EN et AR.

Rien ne change dans l'explorateur, la couche sémantique, le chat ou les dashboards.

---

## 11. Plan de réalisation par lots

Chaque lot est **livrable seul** et ne casse pas les précédents. Les lots 0 et 1 sont indépendants et peuvent avancer en parallèle.

| Lot | Contenu | Preuve que c'est terminé | Jira |
|---|---|---|---|
| **0. Socle** | `backend/libs/connectors` : interface, registre, catalogue ; déplacement du code PostgreSQL actuel dans `postgres.connector.ts` ; traducteur avec le rendu PostgreSQL (identité) ; route `GET /datasources/engines` ; politique d'hôtes avec ports par moteur | **Zéro régression** : Jest, évaluations sémantiques, contrats et tests de bout en bout identiques aux résultats du 14/12 | à créer |
| **1. Fichiers CSV / XLSX** | Section 9 complète (base `askme_files`, import, routes, rapport, suppression) + fin des tables fictives dans `metadata-service` | Tests 12.3 au vert | AS-17, AS-19, AS-50 à AS-55, AS-98 |
| **2. MySQL / MariaDB** | Connecteur `mysql2`, rendu MySQL, profilage `information_schema`, script « compte lecteur » | Tests 12.2 sur MySQL 8.4 et MariaDB 11.4 | à créer |
| **3. SQL Server** | Connecteur `mssql`, rendu T-SQL (`TOP`, `GROUP BY` sans alias, `DATETRUNC` ou `DATEFROMPARTS`), contrôle des droits du compte | Tests 12.2 sur SQL Server 2022 | à créer |
| **4. Oracle + variantes PostgreSQL** | Connecteur `oracledb` (mode *Thin*), rendu Oracle ; préréglages Supabase, Neon, Aurora, Azure, Cloud SQL, TimescaleDB ; vérification de Redshift, CockroachDB et YugabyteDB | Tests 12.2 sur Oracle 23ai Free ; préréglages testés sur au moins un service réel | à créer |
| **5. Entrepôts cloud** | Snowflake (paire de clés), BigQuery (`dryRun`, plafond de coût), ClickHouse (`readonly = 1`) | Tests du traducteur + tests manuels sur comptes d'essai | à créer |
| **6. Import universel** | SQLite (`sql.js`), MongoDB aplati | Tests 12.3 adaptés | AS-24, AS-59 |
| **7. Documentation** | `README.md`, `ARCHITECTURE.md`, `.env.example`, `docs/connecteurs/*.md` (un guide par moteur avec son script « compte lecteur »), rapport (chapitres 3, 4, 7 et 8) | Relecture | — |

Ordre conseillé si le temps est compté : **0 → 1 → 2 → 3**. Avec PostgreSQL, les fichiers, MySQL et SQL Server, la grande majorité des cas d'usage est couverte. Les lots 4 à 6 peuvent figurer en « perspectives » dans le rapport.

---

## 12. Tests

### 12.1 Traducteur : tests « golden » (sans base de données)

`render.spec.ts` contient une liste de requêtes AskMe-SQL représentatives et, pour chacune, le SQL attendu dans **chaque** dialecte :
- agrégat simple ;
- `GROUP BY` sur une dimension ;
- série temporelle pour chaque granularité ;
- filtre `ILIKE` ;
- jointure ;
- `HAVING` ;
- `ROUND` à 1 argument ;
- `CAST` ;
- paramètres ;
- chaîne contenant `\` et `'`.

Plus des cas **négatifs** : un nœud non autorisé (sous-requête, fonction inconnue) provoque une erreur. Ces tests tournent en CI en quelques millisecondes.

### 12.2 Un même jeu de données sur tous les moteurs

Un fichier `docker-compose.connectors.yml` lance des bases de test, sur demande seulement, pas dans le `docker-compose.yml` principal :

| Image | Remarque |
|---|---|
| `mysql:8.4` | Version LTS |
| `mariadb:11.4` | Version LTS |
| `mcr.microsoft.com/mssql/server:2022-latest` | Environ 2 Go de RAM ; image amd64 (émulée sur Mac Apple Silicon) |
| `gvenzl/oracle-free:23-slim` | Lourde : à lancer seulement pour le lot 4 |
| `clickhouse/clickhouse-server` | Légère |

Le **même jeu « ventes »** (dimensions client, produit, date + table de faits) est chargé dans chaque base. Le script `scripts/e2e/connectors.e2e.mjs`, pour chaque moteur :
1. crée la source avec un compte en lecture seule ;
2. génère la couche sémantique ;
3. pose 10 questions types (total, par région, par mois, par trimestre, top 5, filtre texte, jointure…) ;
4. **compare les résultats à ceux de PostgreSQL** : ils doivent être identiques, au centime près ;
5. vérifie qu'un `INSERT` écrit à la main par un Admin est refusé ;
6. vérifie que la source est refusée avec un compte qui peut écrire (SQL Server).

Snowflake et BigQuery n'ont pas d'image Docker. Ils sont testés par les tests du traducteur et à la main, sur un compte d'essai.

### 12.3 Mode import

Fichiers d'exemple dans `backend/api-gateway/test/fixtures/files/` :

| Fichier | Ce qu'il vérifie |
|---|---|
| `ventes_virgule.csv` | Séparateur `,`, UTF-8 |
| `ventes_fr.csv` | Séparateur `;`, virgule décimale, dates `JJ/MM/AAAA`, Windows-1252 |
| `bom_utf8.csv` | BOM en tête de fichier |
| `entetes_sales.csv` | En-têtes vides, en double, accentués, mots réservés |
| `codes.csv` | Codes `00123` conservés en texte |
| `ventes.xlsx` | 2 feuilles + 1 vide, une formule, une date Excel, une cellule fusionnée |
| `faux.xlsx` | Un CSV renommé en `.xlsx` → refusé (signature) |
| `ancien.xls` | Format binaire → refus avec un message clair |
| `ventes.sqlite` | Lot 6 : deux tables |

Tests de bout en bout :
1. Import du fichier puis vérification du rapport (lignes, types).
2. L'explorateur montre la vraie table.
3. Le total « chiffre d'affaires par région » est égal au total calculé sur le fichier.
4. Un `INSERT` est refusé.
5. **Isolation** : l'utilisateur B ne lit pas le schéma de l'utilisateur A.
6. `POST /datasources` avec `type: 'csv'` et un hôte est **refusé**.
7. La suppression de la source supprime son schéma et son compte.

### 12.4 Évaluations

Ajouter à `evals/api-gateway-semantic.json` les mêmes cas, joués sur une couche MySQL et une couche XLSX. Le score doit être identique à celui de la couche PostgreSQL.

---

## 13. Hors périmètre

| Sujet | Raison | Piste |
|---|---|---|
| Jointure **entre deux sources** (une table MySQL avec un fichier Excel) | Demande un moteur fédéré | Importer les deux sources dans `askme_files`, puis les joindre |
| Écriture dans les bases de l'utilisateur | Contraire au principe de lecture seule | — |
| Bases non tabulaires (graphes, Redis, Elasticsearch) | Pas de modèle en tables | Import ciblé si un besoin réel apparaît |
| Applications SaaS (Salesforce, HubSpot, Google Sheets…) | Une API et une authentification différentes par service ; accès réseau sortant à ouvrir | Mode import avec un lecteur par API, plus tard |
| `.xls`, `.ods`, Parquet, JSON | Hors besoin actuel ; `.xls` demanderait une bibliothèque à risque | Parquet et JSON en mode import si besoin |
| Oracle 11g et antérieur | Pas de `FETCH FIRST` ; version plus maintenue | `ROWNUM` si un cas réel l'exige |
| Export CSV / Excel des **résultats** (AS-28) | Autre fonctionnalité (sortie, pas entrée) | Ticket séparé ; neutraliser alors l'injection de formules (cellules commençant par `=`, `+`, `-`, `@`) |

---

## 14. Définition de « terminé »

- [ ] `GET /datasources/engines` liste les moteurs livrés ; le formulaire du frontend est généré depuis ce catalogue.
- [ ] Le SQL est toujours **généré et validé en AskMe-SQL**, puis traduit par notre code. Aucun SQL écrit par le LLM n'est envoyé tel quel à un moteur autre que PostgreSQL.
- [ ] Chaque moteur livré a son rendu, ses tests « golden », sa lecture seule (ou son contrôle de droits à la connexion), son délai et sa validation à blanc.
- [ ] La même question donne les mêmes chiffres sur PostgreSQL, MySQL, SQL Server et un fichier XLSX (section 12.2).
- [ ] Les fichiers CSV / XLSX deviennent des tables réelles, isolées par source. Plus aucune table fictive dans le code.
- [ ] Aucune régression : Jest, évaluations, contrats et tests de bout en bout au moins au niveau du 14/12.
- [ ] Documentation et rapport mis à jour ; le chapitre 8 indique la limite de SQL Server et Snowflake (lecture seule par les droits du compte).
- [ ] Tickets Jira passés en « Terminé » avec la preuve (AS-17, AS-19, AS-50 à AS-55, AS-98, AS-24, AS-59 et les nouveaux tickets des lots 0, 2 à 5).
