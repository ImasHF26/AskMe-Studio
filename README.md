# AskMe Studio

AskMe Studio is an AI-augmented Business Intelligence copilot that combines:
- conversational analytics
- secure query execution
- semantic modeling
- dashboard generation
- narrative insights

Current version: **V3** (branch `main`). The previous version stays available on the branch [`v2.2`](../../tree/v2.2).

Full stack (with local AI models): 12–14 GB of RAM. A lighter stack (`docker-compose.lite.yml`) runs without Ollama.

## Trois versions

| Version | Architecture | Ce que l'expérience a apporté |
|---|---|---|
| V1 | Neuf microservices | Six services sans logique métier (environ 600 Mo de RAM) et un fichier central de 8 072 lignes |
| Version 2.2 | Monolithe modulaire : API Gateway NestJS en modules + 3 services | Un seul déploiement ; fichier central ramené à environ 1 270 lignes |
| V3.0 | Même monolithe ; Text-to-SQL en trois graphes d'agents | Étapes visibles et testables ; interface shadcn-vue |

Le travail a été mené en huit sprints suivis dans Jira : 58 tickets terminés sur 73 (relevé du 26/12/2026, sous-tâches non comptées).

## Quoi de neuf ? (décembre 2026)

| Évolution | En une phrase |
|---|---|
| Sécurité renforcée | Jetons à usage unique, 5 essais de connexion / 15 min, lecture seule réellement branchée, SQL approuvé, politique d'hôtes |
| Utilisateurs et rôles | Page Administration → Utilisateurs ; un compte Admin est créé au lancement de Docker |
| Text-to-SQL fiabilisé | Boucle de correction, planificateur adapté aux schémas en étoile, origine et confiance affichées |
| Prévision | Régression linéaire, R² et CAGR calculés par AskMe (pas par le LLM) |
| Historique | Conversations enregistrées par utilisateur ; historique détaillé de chaque question dans MongoDB (V3) |
| Registre IA | Fournisseurs et modèles gérés en base et dans l'interface Admin ; liste déroulante dynamique ; bascule automatique sur quota (429) |
| Ollama dans Docker | `sqlcoder:7b` et `bge-m3` téléchargés au lancement |
| Recherche hybride | Embeddings bge-m3 (1 024 dimensions, PgVector) + score lexical |
| Version 2.2 | Accès depuis une VM via le proxy Vite, délai de 90 s ; **cache sémantique** et **historique MongoDB** préparés (branchés en V3) |
| **V3** : pipeline en graphes | Text-to-SQL découpé en trois graphes d'étapes (`generate`, `llm_plan`, `execute`), avec moteur intégré ou LangGraph.js ; étapes affichées en direct dans le chat |
| **V3** : sources multi-moteurs | MySQL, MariaDB, SQL Server, Oracle, ClickHouse, Snowflake, BigQuery et variantes de PostgreSQL ; import de fichiers CSV et XLSX |
| **V3** : nouvelle interface | Vuetify remplacé par shadcn-vue et Tailwind CSS 4 ; thèmes clair et sombre ; choix de la source avec les logos des produits |
| **V3** : cache sémantique | Une question très proche d'une question déjà posée reprend son SQL approuvé sans appeler le modèle ; mêmes années et valeurs filtrées exigées, SQL revalidé |
| **V3** : tout domaine métier | Les réponses suivent les mesures et dimensions demandées, sans vocabulaire de vente imposé : le résultat porte le nom de la colonne agrégée (`total_montant`, `moyenne_quantite`), une moyenne reste une moyenne ; le graphique est choisi d'après le résultat |
| **V3** : EDA des fichiers plats | À l'import CSV / XLSX : lignes de total écartées, « N/A » et « - » lus comme vides, libellés harmonisés, doublons et valeurs aberrantes (IQR) signalés sans être supprimés ; rôle de chaque colonne repris par la couche sémantique ; dimension « tranche » produite si le fichier n'en a aucune |
| **V3** : tableaux de bord | Un graphique du chat peut être épinglé ou ajouté à un tableau de bord, et agrandi |
| **V3** : accueil guidé par la source | Questions suggérées par l'IA à partir de la couche sémantique et enregistrées avec elle ; à défaut, questions tirées de ses KPI, dimensions et dates ; questions neutres tant que la source n'a pas de couche ; carte de la source ; rangée « Reprendre » avec les dernières conversations et les graphiques épinglés |
| **V3** : KPI cohérents | Un seul KPI par formule (plus de « Pa moyen » à côté de « Pression artérielle moyenne ») ; pas de total pour un âge, un taux, un ratio ou une mesure physiologique, seulement la moyenne ; les synonymes suivent un KPI renommé par l'IA |
| **V3** : relations lisibles | Onglet Relations de la couche sémantique : schéma en étoile filtrable par table, bouton « Agrandir » (plein écran, zoom, mini-carte), tableau avec cardinalité en clair, jointure et confiance |
| **V3** : page de connexion animée | Carte d'exemple qui rejoue le parcours (question, SQL, graphique), halos et liseré lumineux ; tout reste fixe si l'utilisateur réduit les animations |

Le plan de la V3 et ses mesures sont dans [`docs/planV3.md`](docs/planV3.md).

L'historique antérieur, avec les preuves, est dans [`JOURNAL_DE_BORD.md`](JOURNAL_DE_BORD.md).

## Product Scope (V3)
- Data sources: relational databases, warehouses and CSV/XLSX files (see [Data Sources](#data-sources))
- Frontend: Vue 3, shadcn-vue (Reka UI), Tailwind CSS 4, Pinia, Vue Router, vue-i18n (French, English, Arabic), ApexCharts, ag-Grid, Vue Flow, Vue Grid Layout, Axios
- Backend: NestJS modular monolith (API Gateway modules) + 3 real services (metadata, dashboard, datasource) + REST APIs
- Pipeline: explicit step graphs, run by a built-in engine or by LangGraph.js
- Core data stores: PostgreSQL 16 with pgvector (application data, semantic vectors, imported files), Redis (conversation memory). MongoDB (detailed history of every question: SQL, model, tokens, estimated cost, status)
- AI providers: managed in an **AI registry** (Admin → Modèles IA): any OpenAI-compatible API (Groq, OpenRouter, ExperientialLabs…), Ollama Cloud, and **Ollama in Docker** (`sqlcoder:7b`, `bge-m3`)
- DevOps: Docker + Docker Compose (no Kubernetes)

## Data Sources
| Source | Access | Verification |
|---|---|---|
| PostgreSQL, MySQL, MariaDB, SQL Server, Oracle, ClickHouse, CockroachDB | Direct queries | End-to-end on real servers |
| Supabase, Neon, Aurora/RDS, Azure, Cloud SQL, TimescaleDB, Redshift, YugabyteDB | Direct queries (PostgreSQL presets) | Not tested on the real service |
| Snowflake, Google BigQuery | Direct queries | SQL translation only, not tested on the real service |
| CSV / XLSX files | Cleaned by an EDA (totals, missing values, labels, outliers, column roles), then imported into a dedicated PostgreSQL database (`FILES_DB_NAME`, up to `FILE_UPLOAD_MAX_MB`) | End-to-end |
| MongoDB | Profiling only: it cannot be queried in the chat | — |

The model always writes one SQL subset, close to PostgreSQL. AskMe checks it, then translates it into the dialect of the source.
Setup guides per engine, including the read-only account to create: [`docs/connecteurs/`](docs/connecteurs/).

## System Architecture
```mermaid
flowchart LR
    User[User] --> Frontend[Vue 3 / shadcn-vue frontend]
    Frontend -->|REST + SSE, JWT| Gateway

    subgraph Gateway[NestJS API Gateway]
        Copilot[Copilot: generate / llm_plan / execute graphs]
        Semantic[Semantic layer and hybrid retrieval]
        Registry{{AI registry}}
        Guard[SQL guard and approved queries]
        Connectors[Connectors and SQL dialects]
        Monitor[AI monitoring]
        Copilot --> Semantic
        Copilot --> Registry
        Semantic --> Registry
        Copilot --> Guard --> Connectors
        Copilot --> Monitor
    end

    Registry --> LLM[OpenAI-compatible APIs / Ollama Cloud]
    Registry --> Ollama[Ollama in Docker]
    Connectors -->|read-only| Sources[(PostgreSQL, MySQL, MariaDB, SQL Server, Oracle, ClickHouse, Snowflake, BigQuery)]
    Connectors -->|read-only| Files[(Imported CSV / XLSX)]
    Gateway --> Services[metadata / datasource / dashboard services]
    Gateway --> PlatformDB[(PostgreSQL + pgvector)]
    Services --> PlatformDB
    Gateway --> Redis[(Redis)]
```

### Text-to-SQL pipeline
| Graph | Steps |
|---|---|
| `generate` | context → classify → retrieve → plan → validate → finalize |
| `llm_plan` | init → generate ⇄ check (repair loop) → next_provider |
| `execute` | guard → classify → retrieve → authorize → run → forecast → narrate → persist |

- `ORCHESTRATOR=builtin` (default) or `langgraph`: same steps, different engine. LangGraph is slower and only useful for
  checkpoints: `PIPELINE_CHECKPOINTS=postgres` saves each step of `generate` in PostgreSQL.
- `TEXT_TO_SQL_MAX_REPAIRS` (0 to 3) limits the automatic corrections; `TEXT_TO_SQL_BUDGET_MS` limits the total generation time.
- `POST /api/v1/copilot/query/generate/stream` and `/execute/stream` send each step as it happens (server-sent events).
  Without streaming: `POST /api/v1/copilot/query/generate` and `/execute`.

## Core Capabilities
- JWT authentication + RBAC (`Admin`, `Analyst`, `Viewer`), global auth guard, refresh-token rotation and logout, login rate limiting; logout clears every data store of the previous account in the browser
- Datasource onboarding and testing on several engines, CSV/XLSX import with new versions of a file and an exploratory data analysis (EDA) before loading
- Automated schema profiling + semantic layer generation: one KPI per formula, no totals for non-additive measures, AI-suggested questions saved with the layer
- Text-to-SQL for any business domain, with semantic validation and an automatic repair loop (dry-run on the source + error fed back to the model)
- Secure execution: read-only access (transaction, session or account rights, depending on the engine), time limit, mandatory `LIMIT`, function allow-list, and only SQL generated by the server for the same user and datasource (Admins may run hand-written SQL)
- Chart type chosen from the shape of the result; charts can be pinned or added to a dashboard from the chat
- Multi-dimension bar/line comparisons and year → quarter → month chart drill-down/roll-up when those fields are returned by the query
- Narrative BI summaries (sensitive columns masked) and statistical forecasting (linear regression, R², CAGR)
- Hybrid semantic search: dense embeddings (model chosen in the AI registry) + lexical vectors in PgVector, MMR re-ranking
- AI registry: providers/models stored in DB with encrypted API keys, dynamic model dropdown, automatic fallback on HTTP 429
- Per-user conversation history; the empty workspace offers questions built from the active source's semantic layer, a summary card of the source, and a "Reprendre" row (recent conversations, pinned charts)
- Semantic layer relationships shown as a filterable star diagram that opens full screen, next to an accessible table
- Semantic query cache: a question very close to one already asked (same user and source, same numbers and filtered values) reuses its approved SQL, which is validated again
- AI monitoring for question counts, execution reliability, LLM provider/model usage, token totals, estimated cost, and trace history

## Roadmap
- Import of SQLite files and flattened MongoDB collections
- Validation of Snowflake, BigQuery and the cloud PostgreSQL presets on real services
- Measure the semantic cache on real user questions and tune its similarity threshold

## Repository Structure
```txt
.
├── backend
│   ├── api-gateway/src
│   │   ├── auth, users             accounts, roles, sessions
│   │   ├── connectors              engine catalog, engines/, dialect/ (SQL translation)
│   │   ├── copilot                 Text-to-SQL, SQL guard, execution, forecast, charts
│   │   │   └── pipeline            step graphs and orchestrators
│   │   ├── conversation, history   follow-up questions, conversation memory
│   │   ├── datasources             sources, encrypted credentials, file import
│   │   ├── llm                     AI registry
│   │   ├── monitoring              AI usage, cost, feedback
│   │   └── semantic-layer          semantic model, vectors, retrieval
│   ├── libs/common                 query contract and SQL builder
│   └── services                    metadata, datasource, dashboard (+ placeholders)
├── frontend/src
│   ├── views                       pages
│   ├── components                  chat, dashboard, datasources, semantic, ui (shadcn-vue)…
│   ├── stores, services, lib       Pinia, HTTP client, helpers
│   └── app                         router, theme, translations
├── docs                            design documents, planV3.md, connecteurs/, architecture/
├── evals                           Text-to-SQL evaluation cases
├── scripts                         evaluations, bench/ (model comparison), e2e/ (API and browser)
├── docker-compose.yml              full stack
├── docker-compose.lite.yml         without Ollama by default
└── docker-compose.connectors.yml   test databases for the connectors
```

> **Note:** `auth-service`, `semantic-layer-service`, `ai-copilot-service`, `query-executor-service`, `analytics-service`
> and `narrative-service` are placeholders (health endpoint only). Their logic currently lives in the `api-gateway`
> modules (modular monolith); `metadata-service`, `datasource-service` and `dashboard-service` are real services.

## Local Run
### With Docker (recommended)
1. Create `.env` from the template, then set at least `JWT_SECRET`, `DATASOURCE_SECRET` and the API key of one AI provider.
   Never commit or share `.env`.
```bash
cp .env.example .env
```
2. Start the stack:
```bash
docker compose up -d                                 # full stack, with Ollama
docker compose -f docker-compose.lite.yml up -d      # or the lighter stack
```
3. Open the app:
- Frontend: `http://localhost:15173`. The first load can take about 30 seconds while Vite starts; a loading screen is shown.
- API Gateway: `http://localhost:8080` (Swagger: `/api/docs`, outside production)
- Depuis la machine hôte d'une VM : `http://127.0.0.2:15173`. Les appels API passent par le proxy Vite vers le service `api-gateway`.

The API code is built into its image. After a backend change: `docker compose up -d --build --no-deps api-gateway`.

### Accès distant avec ngrok
Pour que des collègues utilisent l'application depuis Internet (stack complète `docker-compose.yml`) :
1. Créer un compte ngrok gratuit et renseigner son jeton dans `.env` (`NGROK_AUTHTOKEN`).
2. Ouvrir le tunnel, puis lire l'adresse publique attribuée :
```bash
docker compose --profile ngrok up -d ngrok
docker compose --profile ngrok logs ngrok | grep -o 'url=https://[^ ]*'
```
3. Partager cette adresse. Elle change à chaque redémarrage du tunnel avec un compte gratuit. Le tunnel vise le frontend ; les appels API passent par son proxy, qui garde l'hôte d'origine, si bien qu'aucune configuration CORS n'est nécessaire. ngrok affiche une page d'avertissement à la première visite. Couper le tunnel : `docker compose --profile ngrok stop ngrok`.

L'inscription est ouverte : toute personne qui a le lien peut créer un compte. Ne pas renseigner `VITE_DEMO_EMAIL`/`VITE_DEMO_PASSWORD` pendant que le tunnel est ouvert, car l'écran de connexion les affiche.

### Without Docker for the code
1. Install dependencies (Node 22, pnpm 9):
```bash
pnpm install
```
2. Start PostgreSQL. In the root `.env`, point `POSTGRES_URL` to the port published by Docker, for example `postgresql://askme:askme@127.0.0.1:15432/askme`:
```bash
docker compose up -d postgres
```
3. Start the monorepo in development mode:
```bash
pnpm dev
```
Inside Docker Compose, `POSTGRES_URL` uses the host `postgres` and the port `5432` instead. The API Gateway does not start without a working PostgreSQL connection.

## Authentication Flow
- Register: `POST /api/v1/auth/register` (409 if the email already exists)
- Login: `POST /api/v1/auth/login` (429 after `LOGIN_MAX_ATTEMPTS` failures within `LOGIN_WINDOW_MS`)
- Refresh: `POST /api/v1/auth/refresh` — each refresh token is single-use (rotation)
- Logout: `POST /api/v1/auth/logout` — revokes the refresh token
- Current user: `GET /api/v1/auth/me`
- Every endpoint requires `Authorization: Bearer <token>` except register, login, refresh, logout and `/health`.
- Monitoring endpoints are restricted to the `Admin` role. Accounts listed in `ADMIN_EMAILS` are promoted to Admin.

## First Login & User Management
- On startup the gateway creates an **Admin account** `ADMIN_EMAIL` (default `admin@askme.local`).
  - With `ADMIN_PASSWORD` set, that password is used.
  - Without it, a random password is generated and printed **once**:
    `docker compose logs api-gateway | grep "Compte Admin"`
  - An existing account is never overwritten (only set back to Admin/active: it is the recovery account).
- Admins manage accounts in **Utilisateurs** (`/admin/users`): create, change role (`Admin` / `Analyst` / `Viewer`),
  deactivate, reset password, delete. API: `GET|POST /api/v1/users`, `PATCH|DELETE /api/v1/users/:id`,
  `POST /api/v1/users/:id/reset-password` (Admin only).
- Changing a role, deactivating or resetting a password ends the user's sessions immediately.
- An Admin cannot demote, deactivate or delete themselves, and the last active Admin cannot be removed.

## Security Configuration
| Variable | Purpose |
|---|---|
| `JWT_SECRET` | Token signing key (startup refused in production if weak) |
| `DATASOURCE_SECRET` | Encryption key for datasource credentials (required in production, 16+ chars) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Admin account created at startup (password generated and logged if empty) |
| `ADMIN_EMAILS` | Comma-separated emails promoted to `Admin` |
| `SEED_DEMO_USER` / `DEMO_USER_PASSWORD` | Optional demo account, never created in production |
| `CORS_ORIGINS` | Allowed browser origins |
| `ALLOWED_DATASOURCE_HOSTS` | Optional allow-list of datasource hosts |
| `LLM_SEND_SAMPLE_VALUES` | Send sample column values to the LLM during semantic modeling (default `false`) |
| `POSTGRES_PASSWORD` | Platform database password used by docker-compose |

Datasources can never point to the platform database (same database and account), nor to internal services (`postgres`, `redis`, …).
Use a **read-only account** for every datasource (see the guide of each engine in [`docs/connecteurs/`](docs/connecteurs/)).
SQL Server and Snowflake accounts that can write are refused.

> **Upgrading an existing installation:** credentials were previously encrypted with `JWT_SECRET` when
> `DATASOURCE_SECRET` was not set. Set `DATASOURCE_SECRET` to your current `JWT_SECRET` value to keep existing
> datasources readable, or recreate them after choosing a new secret.

## Modèles IA (fournisseurs, liste déroulante, Ollama, embeddings)

- **Registre en base** : fournisseurs et modèles sont stockés dans `app_llm_providers` / `app_llm_models`, amorcés
  depuis le `.env` au premier démarrage puis gérés dans **Admin → Modèles IA** : ajout d'un fournisseur (protocole
  compatible OpenAI ou Ollama natif), clé API chiffrée (jamais réaffichée), « Tester », « Synchroniser » (liste réelle
  des modèles via `/models` ou `/api/tags`), usages (Text-to-SQL, narration, couche sémantique, embeddings),
  modèle par défaut ★ par usage, prix pour le monitoring.
- **Liste déroulante** du chat et du studio : alimentée par `GET /api/v1/copilot/providers` ; le serveur vérifie le
  modèle choisi et garde les autres en secours. Sur quota (HTTP 429) ou panne, le fournisseur est mis en pause
  (durée `Retry-After`, 30 s par défaut) et la question passe au suivant ; l'état « en pause » est visible.
- **Ollama dans Docker** : services `ollama` (port hôte `OLLAMA_HOST_PORT`, 11435 par défaut) et `ollama-init`, qui
  télécharge `OLLAMA_LOCAL_EMBEDDING` (bge-m3) et `OLLAMA_LOCAL_SQL_MODEL` (sqlcoder:7b) au lancement. Le premier
  téléchargement (≈ 5,5 Go) prend plusieurs minutes : `docker compose logs -f ollama-init`. En version Lite :
  `docker compose -f docker-compose.lite.yml --profile ollama up -d`.
- **Embeddings** : chaque entrée de la couche sémantique reçoit, en plus du vecteur lexical, un vecteur dense
  (pgvector), calculé par le modèle d'embedding du registre (bge-m3 en local, 1024 dimensions, ou un modèle en ligne). La recherche combine les deux (`SEMANTIC_HYBRID_DENSE_WEIGHT`, 0,7 par défaut) puis
  applique le MMR. Si le modèle est indisponible, la recherche reste lexicale ; les vecteurs manquants
  (ou calculés par un autre modèle) sont recalculés automatiquement à partir du texte déjà indexé.

## Tests
```bash
pnpm install --frozen-lockfile
pnpm typecheck                                   # gateway, common, frontend
pnpm --filter @askme/api-gateway run test        # unit tests
pnpm --filter @askme/common run test             # query-contract cases
pnpm --filter @askme/frontend run test           # frontend unit tests
pnpm --filter @askme/api-gateway run test:evals  # semantic evals (prints n/N)
```

Choosing AI models: `scripts/bench/models.bench.cjs <sql|narrative|semantic|embedding> <models|all> [out.json]` runs the
real pipeline on four synthetic domains (retail, hospital, HR, university) with the models of the registry. Generated SQL is
executed and its rows are compared with a reference query. It needs a throwaway PostgreSQL (`BENCH_PG_URL`); it only reads
the application database. Two runs must not share the same `BENCH_PG_URL` database.

Last verified results (21/12/2026):

| Check | Result |
|---|---|
| Type checking (gateway, frontend) | 0 errors |
| Unit tests | gateway 301/301, frontend 38/38 (31/12/2026) |
| Semantic evaluations / query contracts | 51/51 (without a real LLM) / 15/15 |
| API end-to-end | connectors 195/195 on seven engines, files 42/42 (including EDA), pipeline 11/11 |
| Browser flows | sign-in 10/10, sources 19/19, datasets 11/11, chat 25/25, semantic layer 9/9, dashboards 37/37, administration 9/9, API not ready 7/7 |
| Accessibility (axe-core, keyboard, mobile) | 20/20 in light mode, 20/20 in dark mode |

How to run the end-to-end scenarios: [`scripts/e2e/README.md`](scripts/e2e/README.md). They create and delete data: always set
`ASKME_API_URL` to a test instance, because the default address is the local application.

Type checking, unit tests, contracts, evaluations and the frontend build also run in GitHub Actions (`.github/workflows/ci.yml`), on `main` and on pull requests.

## Datasource Endpoints
- `GET /api/v1/datasources/engines` (engine catalog and connection fields)
- `GET|POST /api/v1/datasources`, `GET|PUT|DELETE /api/v1/datasources/:id`
- `POST /api/v1/datasources/test` (connectivity test)
- `POST /api/v1/datasources/schemas` (available schemas)
- `POST /api/v1/datasources/files` (CSV/XLSX import), `POST /api/v1/datasources/:id/files` (new version), `GET /api/v1/datasources/:id/imports`

## AI Monitoring Endpoints
- `GET /api/v1/monitoring/overview?period=7d`
- `GET /api/v1/monitoring/llm-analytics?period=7d`
- `GET /api/v1/monitoring/query-analytics?period=7d`
- `GET /api/v1/monitoring/history?period=7d&limit=50`
- `GET /api/v1/monitoring/feedback?period=7d`
- `POST /api/v1/monitoring/feedback`

Text-to-SQL generation and SQL execution are recorded as separate trace events. Provider token usage is recorded when the provider includes usage statistics in its response; estimated cost is calculated from available token counts. Monitoring events are persisted in the platform PostgreSQL `ai_monitoring_events` table. The API must have a PostgreSQL connection for persistence; `persistence: "memory"` in the overview indicates that the database is not ready and events are not being saved.

Users can rate each Copilot response with a thumbs-up or thumbs-down. Feedback is linked to its Text-to-SQL trace and contributes to the satisfaction analytics; no percentage is shown until at least one rating is received.

## Dataset Profiling Endpoints
- `GET /api/v1/datasets/:datasourceId/tables`
- `GET /api/v1/datasets/:datasourceId/tables/:tableName/columns`
- `GET /api/v1/datasets/:datasourceId/tables/:tableName/profile`
- `GET /api/v1/datasets/:datasourceId/tables/:tableName/preview`

## Dashboard Builder Endpoints
- `GET /api/v1/dashboards`
- `POST /api/v1/dashboards`
- `GET /api/v1/dashboards/:dashboardId`
- `PUT /api/v1/dashboards/:dashboardId`
- `DELETE /api/v1/dashboards/:dashboardId`
- `POST /api/v1/dashboards/:dashboardId/widgets`
- `PUT /api/v1/dashboards/:dashboardId/widgets/:widgetId`
- `DELETE /api/v1/dashboards/:dashboardId/widgets/:widgetId`

## Architecture Documentation
- [Plan et mesures de la V3](docs/planV3.md)
- [Guides des connecteurs](docs/connecteurs/)
- [System Architecture](docs/system-architecture.md)
- [Frontend Architecture](docs/frontend-architecture.md)
- [Backend Architecture](docs/backend-architecture.md)
- [Semantic Layer Design](docs/semantic-layer.md)
- [API Design](docs/api-design.md)
- [Prompt Engineering](docs/prompt-engineering.md)
- [Database Schema](docs/database-schema.sql)
- [UX Wireframes](docs/ux-wireframes.md)
- [Deployment Architecture](docs/deployment-architecture.md)
- [Security Architecture](docs/security-architecture.md)
- [Folder Structure Blueprint](docs/folder-structure.md)
- [Architecture globale](ARCHITECTURE.md)
- [Documentation d'architecture détaillée](docs/architecture/README.md)
