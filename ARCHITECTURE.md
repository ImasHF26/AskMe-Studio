# AskMe Studio — Architecture globale

> Plateforme **GenBI / Text-to-SQL** : un utilisateur pose une question en français sur ses données,
> AskMe la traduit en SQL sûr à partir d'une **couche sémantique**, l'exécute en lecture seule,
> puis restitue le résultat (tableau, graphique, narration, prévision) et permet d'en faire des dashboards.

Ce document décrit l'architecture **telle qu'elle est dans le code** (version 2.2, 18 décembre 2026).

Équipe : **HFIDH Sami, NAOUADIR Moussa, KRIBICHE Ayoube** — Master IGOV-TAM (S3), Faculté des Sciences de Rabat — encadrante : **Pr. Kawtar IMGHARENE**.
Les diagrammes sont en Mermaid (affichés directement par GitHub, GitLab et VS Code).

---

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Déploiement Docker](#2-déploiement-docker)
3. [Arborescence du dépôt](#3-arborescence-du-dépôt)
4. [Frontend (Vue 3 + shadcn-vue)](#4-frontend-vue-3--shadcn-vue)
5. [API Gateway (NestJS)](#5-api-gateway-nestjs)
6. [Pipeline Text-to-SQL](#6-pipeline-text-to-sql)
7. [Couche sémantique et recherche hybride](#7-couche-sémantique-et-recherche-hybride)
8. [Registre des modèles IA](#8-registre-des-modèles-ia)
9. [Microservices](#9-microservices)
10. [Données et persistance](#10-données-et-persistance)
11. [Sécurité](#11-sécurité)
12. [Observabilité](#12-observabilité)
13. [Tests et qualité](#13-tests-et-qualité)
14. [Configuration](#14-configuration)
15. [Limites connues et pistes](#15-limites-connues-et-pistes)

---

## 1. Vue d'ensemble

```mermaid
flowchart LR
    U[Utilisateur<br/>navigateur] --> F[Frontend<br/>Vue 3 + shadcn-vue<br/>:15173]
    F -->|REST /api/v1 + JWT| G[API Gateway<br/>NestJS :8080]

    G --> PG[(PostgreSQL 16<br/>+ pgvector)]
    G --> R[(Redis<br/>mémoire de conversation)]
    G --> MS[metadata-service<br/>profilage des sources]
    G --> DS[dashboard-service<br/>dashboards & widgets]
    G --> DSS[datasource-service<br/>test de connexion]

    G -->|SQL lecture seule| SRC[(Sources clientes<br/>PostgreSQL, MongoDB…)]
    MS --> SRC

    G --> LLM{{Registre IA}}
    LLM --> OL[Ollama local<br/>sqlcoder:7b · bge-m3]
    LLM --> CLOUD[Groq · OpenRouter ·<br/>Ollama Cloud · autres API OpenAI]
```

**Principes structurants**

| Principe | Mise en œuvre |
|---|---|
| Le LLM ne touche jamais directement les données | Il propose du SQL ; AskMe le valide (couche sémantique + garde SQL), le teste (`EXPLAIN`), puis l'exécute en transaction `READ ONLY`. |
| La couche sémantique est la source de vérité métier | Tables, colonnes, KPI, synonymes et relations décrits une fois ; le SQL généré doit s'y conformer. |
| Repli systématique | Sans LLM disponible, un planificateur déterministe répond (confiance plafonnée) ou refuse avec une explication. |
| Passerelle unique | Le frontend ne parle qu'à l'API Gateway, qui porte l'authentification, les rôles et l'orchestration. |

---

## 2. Déploiement Docker

Deux fichiers : `docker-compose.yml` (complet) et `docker-compose.lite.yml` (léger ; Ollama via `--profile ollama`).

```mermaid
flowchart TB
    subgraph réseau askme-net
        FE[frontend :5173]
        GW[api-gateway :8080]
        META[metadata-service]
        DASH[dashboard-service]
        DSRC[datasource-service]
        PG[(postgres<br/>pgvector/pgvector:pg16)]
        RD[(redis 7)]
        MG[(mongodb 7)]
        OL[ollama]
        OLI[ollama-init<br/>télécharge les modèles]
    end
    FE --> GW
    GW -->|healthy| PG
    GW --> RD
    GW -->|healthy| OL
    OLI -->|healthy| OL
    GW --> META & DASH & DSRC
```

| Service | Image / build | Port hôte → conteneur | Rôle |
|---|---|---|---|
| `frontend` | `frontend/` | 15173 → 5173 | Interface web ; le proxy Vite envoie `/api/v1` au service `api-gateway` (accès possible depuis l'hôte d'une VM) |
| `api-gateway` | `backend/api-gateway` | 8080 → 8080 | API, auth, Text-to-SQL, couche sémantique, registre IA |
| `metadata-service` | `backend/services/metadata-service` | interne | Profilage des sources (tables, colonnes, statistiques, aperçu) |
| `dashboard-service` | `backend/services/dashboard-service` | interne | Stockage des dashboards et widgets |
| `datasource-service` | `backend/services/datasource-service` | interne | Test de connexion aux sources |
| `postgres` | `pgvector/pgvector:pg16` | 15432 → 5432 | Base applicative + vecteurs |
| `redis` | `redis:7-alpine` | 63179 | Mémoire courte des conversations |
| `mongodb` | `mongo:7` | 17017 → 27017 | Source de données de démonstration (type MongoDB) ; collection `query_history` prévue pour l'historique détaillé (v2.2, non branché) |
| `ollama` | `ollama/ollama` | 11435 → 11434 | Modèles locaux (volume `ollama-data`, limite 8 Go) |
| `ollama-init` | `ollama/ollama` | — | `ollama pull` de `OLLAMA_LOCAL_EMBEDDING` et `OLLAMA_LOCAL_SQL_MODEL` au lancement |

**Ordre de démarrage** : `postgres` et `ollama` doivent être *healthy* avant la gateway. La gateway n'attend **pas**
la fin du téléchargement des modèles : tant qu'ils manquent, le registre bascule sur les autres fournisseurs et la
recherche reste lexicale.

**RAM indicative** : 12–14 Go pour la stack complète (≈ 6 Go pour sqlcoder:7b + bge-m3).

---

## 3. Arborescence du dépôt

```text
askme-studio-main-v2/
├── frontend/                    Vue 3 + shadcn-vue + Pinia + ApexCharts
│   └── src/
│       ├── app/router/          Routes + gardes (authentification, adminOnly)
│       ├── views/               Pages (workspace, datasources, semantic, dashboards, admin…)
│       ├── components/          Chat IA, éditeur sémantique, studio de dashboards…
│       ├── stores/              Pinia : auth, copilot, datasource, semantic, dashboard, dataset…
│       ├── services/api/        Client HTTP (JWT, rafraîchissement du jeton)
│       └── types/               Types partagés de l'interface
├── backend/
│   ├── api-gateway/             Cœur applicatif NestJS (voir §5)
│   ├── services/                Microservices NestJS (voir §9)
│   └── libs/common/             Contrat de requête + générateur SQL partagés
├── evals/                       Jeux d'évaluation Text-to-SQL (sémantique, contrat)
├── scripts/                     Évaluations + scénarios E2E (scripts/e2e)
├── docs/                        Documentation détaillée (sécurité, couche sémantique, API…)
├── docker-compose.yml           Stack complète
├── docker-compose.lite.yml      Stack légère
└── .env.example                 Toutes les variables documentées
```

Monorepo **pnpm** (`pnpm-workspace.yaml`). CI : `.github/workflows/ci.yml` (typecheck, tests, build).

---

## 4. Frontend (Vue 3 + shadcn-vue)

| Route | Page | Accès |
|---|---|---|
| `/auth/login`, `/auth/register` | Connexion, inscription | public |
| `/workspace` | Espace de travail + chat IA | connecté |
| `/datasources` | Gestion des sources | connecté |
| `/datasets/:sourceId/:datasetId?` | Explorateur (tables, colonnes, profil, aperçu) | connecté |
| `/semantic/:sourceId` | Éditeur de couche sémantique | connecté |
| `/dashboards`, `…/edit`, `…/view` | Liste, studio, visualisation | connecté |
| `/playground` | Bac à sable de requêtes | connecté |
| `/monitoring` | Monitoring IA (coûts, latences, qualité) | Admin |
| `/admin/users` | Utilisateurs et rôles | Admin |
| `/admin/llm` | Fournisseurs et modèles IA | Admin |

**Stores Pinia principaux**

- `auth.store` : jetons d'accès et de rafraîchissement, profil, déconnexion (révocation + purge du cache de chat).
- `copilot.store` : questions/réponses, sessions de conversation, **liste déroulante des modèles** alimentée par
  `GET /api/v1/copilot/providers`, confiance affichée = min(génération, exécution).
- `semantic.store`, `datasource.store`, `dashboard.store`, `dataset*.store` : données de chaque écran.

L'**inspecteur** du chat affiche le SQL, la confiance, l'**origine** de la réponse (`llm`, `heuristic`, `memory`),
le modèle utilisé et les éléments sémantiques retrouvés.

---

## 5. API Gateway (NestJS)

```text
backend/api-gateway/src/
├── main.ts                  Démarrage, CORS (env), Swagger hors production, arrêt propre
├── app.module.ts            Garde JWT globale (APP_GUARD) + modules
├── auth/                    Inscription, connexion, refresh rotatif, rôles, anti-bruteforce
├── users/                   Administration des comptes (Admin)
├── datasources/             Sources clientes, chiffrement des identifiants, politique d'hôtes
├── semantic-layer/          Génération / édition de la couche sémantique, vecteurs, enrichissement MCP
├── copilot/                 Text-to-SQL, garde SQL, exécution, prévision, SQL approuvé, cache sémantique (v2.2, non branché)
├── conversation/            Contexte et mémoire de conversation (Redis + repli mémoire)
├── llm/                     Registre des fournisseurs et modèles IA
├── monitoring/              Événements IA, coûts, performances (Admin)
├── history/                 Historique détaillé dans MongoDB (v2.2, non branché)
├── text-to-sql/, dashboards/  Contrôleurs REST
├── config/                  Paramètres IA, recherche sémantique, validation de l'environnement
└── common/                  Base de données, chiffrement, utilitaires
```

**Principales routes `/api/v1`**

| Domaine | Routes |
|---|---|
| Auth | `POST auth/register`, `auth/login`, `auth/refresh`, `auth/logout` · `GET auth/me` |
| Utilisateurs (Admin) | `GET/POST users` · `PATCH/DELETE users/:id` · `POST users/:id/reset-password` |
| Sources | `GET/POST datasources` · `GET/PUT/DELETE datasources/:id` · `POST datasources/test`, `datasources/schemas` |
| Explorateur | `GET datasets/:id/tables`, `…/columns`, `…/preview`, `…/profile` |
| Couche sémantique | `GET semantic/:id` · `POST semantic/:id/generate`, `…/kpis`, `…/synonyms` · `PUT …/tables/:t`, `…/columns/:c` |
| Copilot | `POST copilot/query/generate`, `copilot/query/execute` · `GET copilot/providers` · sessions `GET/POST/DELETE copilot/sessions` · `GET query/history` |
| Dashboards | `GET/POST dashboards` · `GET/PUT/DELETE dashboards/:id` · widgets `POST/PUT/DELETE` |
| Modèles IA | `GET llm/models` · Admin : `llm/admin/providers` (CRUD, `test`, `remote-models`), `llm/admin/models` (CRUD, `default`) |
| Monitoring (Admin) | `GET monitoring/overview`, `history`, `performance`, `cost-metrics`, `llm-analytics`, `query-analytics`, `feedback` |

Documentation interactive : **Swagger** sur `http://localhost:8080/api/docs` hors production.

---

## 6. Pipeline Text-to-SQL

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant FE as Frontend
    participant GW as Gateway (copilot)
    participant SEM as Couche sémantique
    participant REG as Registre IA
    participant SRC as Source (lecture seule)

    U->>FE: « Évolution du CA par année et prévision 2026 »
    FE->>GW: POST /copilot/query/generate (question, source, modèle choisi)
    GW->>GW: Contexte de conversation (relances, « et par pays ? »)
    GW->>GW: Classement d'intention + contrôle de périmètre
    GW->>SEM: Recherche hybride (dense + lexicale + MMR)
    SEM-->>GW: Tables, colonnes, KPI, synonymes pertinents
    GW->>REG: Prompt borné à la couche sémantique
    REG-->>GW: SQL candidat (bascule si 429 / panne)
    GW->>GW: Garde SQL + conformité sémantique
    GW->>SRC: EXPLAIN (dry-run)
    alt erreur SQL
        GW->>REG: Correction (TEXT_TO_SQL_MAX_REPAIRS)
    end
    alt aucun SQL fiable
        GW->>GW: Planificateur déterministe (confiance ≤ 0,5) ou refus expliqué
    end
    GW->>GW: Enregistrement du SQL approuvé (sha256)
    GW-->>FE: SQL, confiance, origine, provenance
    FE->>GW: POST /copilot/query/execute
    GW->>SRC: BEGIN READ ONLY · statement_timeout · ROLLBACK
    GW->>GW: Prévision statistique (si demandée) + narration
    GW-->>FE: Lignes, graphique, narration, prévision
```

**Étapes clés et fichiers**

| Étape | Fichier (`src/copilot/` sauf mention) | Détail |
|---|---|---|
| Contexte de conversation | `conversation/` | Résout les relances ; mémoire par `userId:sessionId` (Redis, repli mémoire). |
| Intention et périmètre | `text-to-sql-generator.service.ts` | Mots entiers, mots vides exclus, synonymes temporels ; refus clair hors périmètre. |
| Génération LLM | `text-to-sql-generator.service.ts` → `llm/` | Prompt borné, boucle de correction sur erreur SQL (codes 42/22). |
| Planificateur de secours | `text-to-sql-generator.service.ts`, `libs/common/sql-builder.ts` | Schéma en étoile : jointure calendrier, vraies colonnes date seulement, séries les plus récentes. |
| Garde SQL | `sql-security-guard.service.ts` | `SELECT` uniquement, fonctions dangereuses refusées (y compris entre guillemets), alias normalisés. |
| SQL approuvé | `approved-query.service.ts` | Un Analyst n'exécute que du SQL généré par AskMe pour lui et cette source ; l'Admin peut écrire le sien. |
| Exécution | `query-execution.service.ts` | Transaction `READ ONLY`, délai max, pool par source (clé incluant le mot de passe, éviction après 10 min). |
| Prévision | `statistical-forecast.service.ts` | Calcul statistique côté AskMe sur l'historique renvoyé (le LLM ne prédit pas). |
| Narration | `text-to-sql-generator.service.ts` | Modèle « narration » du registre, colonnes sensibles masquées ; sinon texte déterministe. |

---

## 7. Couche sémantique et recherche hybride

**Contenu** (une couche par utilisateur et par source) : tables (fait/dimension), colonnes typées (mesure, dimension,
temps, identifiant…), **KPI** (formule validée à la création), **synonymes** métier, **relations** (jointures).

**Génération** : profilage via `metadata-service`, heuristiques par secteur (`BUSINESS_SECTOR_PROFILES`), puis
enrichissement IA facultatif (modèle « semantic » du registre ; aucun échantillon de données personnelles n'est envoyé).

**Indexation et recherche**

```mermaid
flowchart LR
    S[Couche sémantique sauvegardée] --> E[Entrées texte<br/>tables, colonnes, KPI, synonymes]
    E --> H[Vecteur lexical 384 d<br/>hachage SHA-256 + trigrammes]
    E -->|/api/embed par lots| D[Vecteur dense bge-m3<br/>1024 d]
    H & D --> PG[(app_semantic_search_entries<br/>pgvector)]
    Q[Question] --> QD[embedding de la question]
    PG --> SC["score = 0,7 × dense + 0,3 × lexical"]
    QD --> SC
    SC --> MMR[MMR : diversité des résultats] --> P[Contexte du prompt]
```

- Poids réglable : `SEMANTIC_HYBRID_DENSE_WEIGHT` (0 = lexical seul).
- Chaque vecteur dense mémorise le modèle qui l'a produit (`dense_model`) : on ne compare jamais deux espaces
  vectoriels différents. Si le modèle change ou était absent à l'indexation, les vecteurs sont recalculés à partir du
  texte déjà indexé ; la question attend au plus `SEMANTIC_DENSE_WAIT_MS`, sinon réponse lexicale.
- Vecteurs non finis (NaN) refusés avant l'indexation.

---

## 8. Registre des modèles IA

Un seul point d'accès aux LLM : `backend/api-gateway/src/llm/llm-registry.service.ts`.

```mermaid
flowchart TB
    subgraph Usages
        SQL[Text-to-SQL]
        NAR[Narration]
        SEMU[Couche sémantique / MCP]
        EMB[Embeddings]
    end
    SQL & NAR & SEMU & EMB --> REG[LlmRegistryService<br/>candidats ordonnés + pause sur quota]
    REG -->|protocole OpenAI| O1[Groq · OpenRouter · ExperientialLabs · tout fournisseur compatible]
    REG -->|protocole Ollama natif| O2[Ollama local · Ollama Cloud]
    REG --- DB[(app_llm_providers<br/>app_llm_models)]
```

| Aspect | Fonctionnement |
|---|---|
| Stockage | Tables `app_llm_providers` (URL, protocole, priorité, délai, **clé chiffrée**) et `app_llm_models` (usages, défaut par usage, prix, dimensions). |
| Amorçage | Au premier démarrage, depuis le `.env` (`GROQ_*`, `OPENROUTER_*`, `OLLAMA_LOCAL_*`, `OLLAMA_*CLOUD*`, `EXPERIENTIALLABS_*`). Ensuite, la base fait foi. |
| Ordre d'essai | Modèle choisi dans la liste → modèle par défaut ★ → autres par priorité ; fournisseurs désactivés ignorés. Depuis la v2.2, `ollama_local` passe en dernier pour le SQL en mode « Auto » (lent sans GPU), sauf s'il est choisi explicitement. |
| Résilience | 429 avec `Retry-After` court : une nouvelle tentative. Sinon (429, 5xx, réseau) : pause du fournisseur et passage immédiat au suivant. Une erreur 4xx de requête ne pénalise pas le fournisseur. Embeddings : 15 s maximum par lot. |
| Administration | Page **Admin → Modèles IA** : ajout, test, synchronisation (`/models` ou `/api/tags`), usages, défauts, prix. |
| Exposition publique | `GET /copilot/providers` et `GET /llm/models` : identifiants, libellés, statut ; jamais d'URL ni de clé. |
| Monitoring | Les prix saisis alimentent le calcul des coûts (sinon `LLM_PRICING_JSON`). |

---

## 9. Microservices

| Service | Statut | Responsabilité |
|---|---|---|
| `metadata-service` | **actif** | Liste des tables, colonnes, statistiques et aperçus (PostgreSQL et MongoDB). |
| `dashboard-service` | **actif** | CRUD des dashboards et widgets (PostgreSQL). Les erreurs 4xx sont relayées telles quelles par la gateway. |
| `datasource-service` | **actif** | Test de connexion aux sources. |
| `ai-copilot-service`, `analytics-service`, `auth-service`, `narrative-service`, `query-executor-service`, `semantic-layer-service` | **squelettes** | Non déployés dans Docker : ces fonctions vivent aujourd'hui dans l'API Gateway. Ils réservent le découpage futur. |

La gateway appelle les services actifs par HTTP (`METADATA_SERVICE_URL`, `DASHBOARD_SERVICE_URL`,
`DATASOURCE_SERVICE_URL`). Une panne d'un service se traduit par une erreur 503 explicite.

`backend/libs/common` partage le **contrat de requête** (`query-contract.ts` : bornes de `rowLimit`, `limitTop`,
granularité temporelle, formules KPI) et le **générateur SQL** déterministe (`sql-builder.ts`).

---

## 10. Données et persistance

**PostgreSQL applicatif** (tables créées au démarrage, `CREATE TABLE IF NOT EXISTS`) :

| Domaine | Tables |
|---|---|
| Comptes | `app_users` (rôle, `is_active`, `tokens_valid_after`), `app_refresh_tokens` |
| Sources | `app_datasources` (identifiants chiffrés) |
| Couche sémantique | `app_semantic_tables`, `app_semantic_columns`, `app_semantic_kpis`, `app_semantic_synonyms`, `app_semantic_relationships`, `app_semantic_search_entries` (vecteurs) |
| Copilot | `app_chat_sessions`, `app_query_history`, `app_approved_queries` |
| Dashboards | `app_dashboards`, `app_dashboard_widgets` |
| IA | `app_llm_providers`, `app_llm_models`, `ai_monitoring_events` |
| En préparation (v2.2) | `app_semantic_query_cache` : question, SQL et embedding 1 024 d, pour réutiliser le SQL d'une question très proche (similarité ≥ 0,92) |

Schéma de référence : `docs/database-schema.sql`.

**Redis** : mémoire courte des conversations (repli en mémoire si Redis est indisponible).
**MongoDB** (v2.2, non branché) : collection `query_history` (question, SQL, modèle, tokens, coût, statut), via `MONGODB_URL`.
**Sources clientes** : jamais modifiées ; accès recommandé via un rôle PostgreSQL en lecture seule
(exemple : `scripts/e2e/seed-ventes.sql`).

---

## 11. Sécurité

| Menace | Contre-mesure |
|---|---|
| Accès non authentifié | Garde JWT globale (HS256 imposé) ; routes publiques marquées `@Public()`. |
| Vol de session | Refresh token à usage unique (`jti`), révocation à la déconnexion ; changement de rôle, désactivation ou réinitialisation → sessions invalidées (`tokens_valid_after`). |
| Force brute | 5 tentatives / 15 min par IP + email (HTTP 429). |
| Élévation de privilèges | Rôles via `@Roles()` ; l'Admin ne peut pas se rétrograder, se désactiver ou supprimer le dernier Admin actif. |
| Injection / écriture via SQL | Garde SQL (`SELECT` uniquement, fonctions interdites), registre de SQL approuvé, transaction `READ ONLY`, `statement_timeout`. |
| Fuite d'identifiants | Identifiants des sources et clés API chiffrés (`DATASOURCE_SECRET`) ; jamais renvoyés par l'API. |
| SSRF via les sources | Politique d'hôtes : services internes refusés, boucle locale refusée en production, base applicative interdite comme source. |
| Fuite de données personnelles vers les LLM | Colonnes sensibles masquées dans la narration ; pas d'échantillons PII envoyés à l'enrichissement. |
| Validation des entrées | `ValidationPipe` (`whitelist`) ; identifiant de modèle vérifié par expression régulière. |

Compte Admin initial : créé au lancement depuis `ADMIN_EMAIL` / `ADMIN_PASSWORD` (mot de passe aléatoire journalisé
une fois si vide). Détails : `docs/security-architecture.md`.

---

## 12. Observabilité

- Chaque appel IA est journalisé dans `ai_monitoring_events` : fournisseur, modèle, jetons, latence, coût estimé,
  statut, origine de la réponse.
- Page **Monitoring** (Admin) : vue d'ensemble, performances, coûts, analyse des LLM et des requêtes, retours utilisateurs.
- `GET /health` sur chaque service ; la gateway indique la persistance et la disponibilité de pgvector.

---

## 13. Tests et qualité

| Niveau | Contenu | Commande |
|---|---|---|
| Unitaires (Jest) | 16 suites, 125 tests : auth, sécurité, planificateur, registre IA (avec un vrai serveur HTTP local)… | `pnpm --filter @askme/api-gateway test` |
| Évaluations Text-to-SQL | 51 cas sémantiques (47 réussis), 15 cas de contrat | `node scripts/run-api-gateway-evals.cjs` |
| Bout en bout | `scripts/e2e/` : sécurité 21, utilisateurs 17, dashboards 5, conversations 3, modèles IA 25 | voir `scripts/e2e/README.md` |
| Typage et build | `tsc`, `vue-tsc`, `vite build` | `pnpm typecheck`, `pnpm build` |

Le scénario « modèles IA » utilise `scripts/e2e/fake-llm-server.mjs`, qui imite Ollama et une API OpenAI : il prouve le
câblage (registre, bascule, embeddings 1024 d dans pgvector), pas la qualité des vrais modèles.

---

## 14. Configuration

Toutes les variables sont décrites dans `.env.example`. Les plus importantes :

| Variable | Rôle |
|---|---|
| `JWT_SECRET`, `DATASOURCE_SECRET` | Signature des jetons ; chiffrement des identifiants et des clés API (le changer rend les anciens illisibles). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_EMAILS` | Compte Admin initial ; promotion automatique. |
| `TEXT_TO_SQL_PROVIDER` | Modèle SQL par défaut à l'amorçage (`auto`, `static`, nom de fournisseur). |
| `OLLAMA_LOCAL_SQL_MODEL`, `OLLAMA_LOCAL_EMBEDDING` | Modèles téléchargés par `ollama-init` (sqlcoder:7b, bge-m3). |
| `SEMANTIC_HYBRID_DENSE_WEIGHT`, `EMBEDDING_BATCH_SIZE`, `SEMANTIC_DENSE_WAIT_MS` | Recherche hybride. |
| `TEXT_TO_SQL_MAX_REPAIRS`, `LLM_RATE_LIMIT_MAX_WAIT_MS` | Corrections SQL ; attente maximale sur 429. |
| `QUERY_TIMEOUT_MS`, `QUERY_MAX_ROWS` | Bornes d'exécution. |

Après le premier démarrage, les fournisseurs et modèles IA se gèrent dans **Admin → Modèles IA**, plus dans le `.env`.

---

## 15. Limites connues et pistes

| Limite | Piste |
|---|---|
| sqlcoder:7b est lent sur CPU et surtout entraîné en anglais. | Garder un modèle cloud par défaut, sqlcoder en secours ; comparer via le monitoring. |
| Le filtre de périmètre est lexical : une question sans aucun mot métier connu est refusée avant la recherche dense. | Faire participer le score dense à la décision de périmètre. |
| Recherche dense exacte, sans index HNSW dédié. | Suffisant pour quelques milliers d'entrées par source ; index par dimension au-delà. |
| 4 évaluations historiques en échec (jointures dimensionnelles, borne de série, magasin physique/en ligne). | Enrichir le planificateur et la couche sémantique de test. |
| Plusieurs microservices sont des squelettes. | Extraire progressivement copilot, exécution et narration de la gateway si la charge l'exige. |
| Cache sémantique et historique MongoDB (v2.2) déclarés mais jamais appelés ; `MongoHistoryService` instancié deux fois. | Garder une seule déclaration ; isoler le cache par utilisateur et par source, ne réutiliser que du SQL approuvé, mémoriser le modèle d'embedding ; ajouter des tests. |
| Le frontend attend jusqu'à 90 s (modèle local lent). | Afficher la progression ; privilégier un modèle cloud par défaut. |
