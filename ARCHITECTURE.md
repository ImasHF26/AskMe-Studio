# AskMe Studio — Architecture globale

> Plateforme **GenBI / Text-to-SQL** : un utilisateur pose une question en français sur ses données,
> AskMe la traduit en SQL sûr à partir d'une **couche sémantique**, l'exécute en lecture seule,
> puis restitue le résultat (tableau, graphique, narration, prévision) et permet d'en faire des dashboards.

Ce document décrit l'architecture **telle qu'elle est dans le code** (version 3, 21 décembre 2026).
La version 2.2 reste disponible sur la branche `v2.2` ; le plan et les mesures de la V3 sont dans [`docs/planV3.md`](docs/planV3.md).

**Évolution de l'architecture, en trois versions :**

| Version | Architecture | Ce que l'expérience a apporté |
|---|---|---|
| V1 | Neuf microservices | Six services sans logique métier (environ 600 Mo de RAM) et un fichier central de 8 072 lignes |
| Version 2.2 | Monolithe modulaire : API Gateway NestJS en modules + 3 services (§5, §10) | Un seul déploiement ; fichier central ramené à environ 1 270 lignes |
| V3.0 | Même monolithe ; Text-to-SQL en trois graphes d'agents (§6) | Étapes visibles et testables ; interface shadcn-vue (§4) |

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
9. [Sources et connecteurs](#9-sources-et-connecteurs)
10. [Microservices](#10-microservices)
11. [Données et persistance](#11-données-et-persistance)
12. [Sécurité](#12-sécurité)
13. [Observabilité](#13-observabilité)
14. [Tests et qualité](#14-tests-et-qualité)
15. [Configuration](#15-configuration)
16. [Limites connues et pistes](#16-limites-connues-et-pistes)

---

## 1. Vue d'ensemble

```mermaid
flowchart LR
    U[Utilisateur<br/>navigateur] --> F[Frontend<br/>Vue 3 + shadcn-vue<br/>:15173]
    F -->|REST + SSE /api/v1, JWT| G[API Gateway<br/>NestJS :8080]

    G --> PG[(PostgreSQL 16<br/>+ pgvector)]
    G --> R[(Redis<br/>mémoire de conversation)]
    G --> MS[metadata-service<br/>profilage PostgreSQL et MongoDB]
    G --> DS[dashboard-service<br/>dashboards & widgets]
    G --> DSS[datasource-service<br/>test PostgreSQL et MongoDB]

    G -->|connecteurs, lecture seule| SRC[(Sources SQL<br/>PostgreSQL et variantes, MySQL, MariaDB,<br/>SQL Server, Oracle, ClickHouse,<br/>Snowflake, BigQuery)]
    G -->|import puis lecture seule| FILES[(Base askme_files<br/>fichiers CSV / XLSX)]
    MS --> SRC
    MS -->|profilage seulement| MGS[(MongoDB)]

    G --> LLM{{Registre IA}}
    LLM --> OL[Ollama local<br/>sqlcoder:7b · bge-m3]
    LLM --> CLOUD[API compatibles OpenAI<br/>Groq, OpenRouter, ExperientialLabs… ·<br/>Ollama Cloud]
```

**Principes structurants**

| Principe | Mise en œuvre |
|---|---|
| Le LLM ne touche jamais directement les données | Il propose du SQL ; AskMe le valide (couche sémantique + garde SQL), le teste à blanc sur la source, le traduit dans son dialecte, puis l'exécute en lecture seule. |
| La couche sémantique est la source de vérité métier | Tables, colonnes, KPI, synonymes et relations décrits une fois ; le SQL généré doit s'y conformer. |
| Un pipeline explicite | Chaque question suit des graphes d'étapes nommées (§6) : on peut suivre, mesurer et afficher chaque étape. |
| Aucun domaine métier imposé | Le contrôle du SQL face à la question s'appuie sur la couche sémantique de la source, pas sur un vocabulaire métier. Les profils de secteur ne servent qu'à proposer cette couche (§7). |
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
| `metadata-service` | `backend/services/metadata-service` | interne | Profilage de PostgreSQL et MongoDB (tables, colonnes, statistiques, aperçu) |
| `dashboard-service` | `backend/services/dashboard-service` | interne | Stockage des dashboards et widgets |
| `datasource-service` | `backend/services/datasource-service` | interne | Test de connexion à PostgreSQL et MongoDB |
| `postgres` | `pgvector/pgvector:pg16` | 15432 → 5432 | Base applicative, vecteurs et base `askme_files` des fichiers importés |
| `redis` | `redis:7-alpine` | 63179 | Mémoire courte des conversations |
| `mongodb` | `mongo:7` | 17017 → 27017 | Source de données de démonstration (type MongoDB) ; collection `query_history` : historique détaillé de chaque question |
| `ollama` | `ollama/ollama` | 11435 → 11434 | Modèles locaux (volume `ollama-data`, limite 8 Go) |
| `ollama-init` | `ollama/ollama` | — | `ollama pull` de `OLLAMA_LOCAL_EMBEDDING` et `OLLAMA_LOCAL_SQL_MODEL` au lancement |

**Ordre de démarrage** : `postgres` et `ollama` doivent être *healthy* avant la gateway. La gateway n'attend **pas**
la fin du téléchargement des modèles : tant qu'ils manquent, le registre bascule sur les autres fournisseurs et la
recherche reste lexicale.

**Démarrage du frontend** : le conteneur lance le serveur de développement Vite. Le premier chargement peut prendre
environ 30 s ; `index.html` affiche un écran d'attente pendant ce temps. Le code de la gateway est copié dans son image :
après une modification, `docker compose up -d --build --no-deps api-gateway`.

`docker-compose.connectors.yml` ne sert qu'aux tests : il démarre MySQL, MariaDB, SQL Server, Oracle, ClickHouse et CockroachDB.

**RAM indicative** : 12–14 Go pour la stack complète (≈ 6 Go pour sqlcoder:7b + bge-m3).

---

## 3. Arborescence du dépôt

```text
askme-studio/
├── frontend/                    Vue 3 + shadcn-vue + Pinia + ApexCharts
│   └── src/
│       ├── app/router/          Routes + gardes (authentification, adminOnly)
│       ├── views/               Pages (workspace, datasources, semantic, dashboards, admin…)
│       ├── components/          chat, dashboard, datasources, semantic… ; ui/ (shadcn-vue), compat/ (composants Ui*)
│       ├── lib/                 Graphiques, épinglage, utilitaires
│       ├── stores/              Pinia : auth, copilot, datasource, semantic, dashboard, dataset…
│       ├── services/api/        Client HTTP (JWT, rafraîchissement du jeton)
│       └── types/               Types partagés de l'interface
├── backend/
│   ├── api-gateway/             Cœur applicatif NestJS (voir §5)
│   ├── services/                Microservices NestJS (voir §10)
│   └── libs/common/             Contrat de requête + générateur SQL partagés
├── evals/                       Jeux d'évaluation Text-to-SQL (sémantique, contrat)
├── scripts/                     Évaluations, bench/ (comparaison de modèles), e2e/ (API) et e2e/ui/ (navigateur)
├── docs/                        Documentation détaillée, planV3.md, connecteurs/ (un guide par moteur)
├── docker-compose.yml           Stack complète
├── docker-compose.lite.yml      Stack légère
├── docker-compose.connectors.yml  Bases de test des connecteurs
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

**Interface** : composants shadcn-vue copiés dans `src/components/ui` (Reka UI, Tailwind CSS 4), icônes Lucide,
notifications `vue-sonner`, thèmes clair et sombre, traductions français / anglais / arabe. ApexCharts, ag-Grid, Vue Flow et
vue-grid-layout sont conservés. Une partie des écrans passe par la couche `components/compat` (composants `Ui*`), qui garde
une API proche de Vuetify au-dessus de shadcn-vue ; Vuetify lui-même est retiré.

**Stores Pinia principaux**

- `auth.store` : jetons d'accès et de rafraîchissement, profil, déconnexion (révocation + remise à zéro de tous les stores de données du compte, recensés par `stores/reset.ts` : le compte suivant ne voit ni les sources, ni les couches, ni les tableaux de bord du précédent).
  Si l'API n'est pas encore prête, la session est gardée et l'appel est retenté ; seul un refus du serveur déconnecte.
- `copilot.store` : questions/réponses, sessions de conversation, **liste déroulante des modèles** alimentée par
  `GET /api/v1/copilot/providers`, confiance affichée = min(génération, exécution).
- `semantic.store`, `datasource.store`, `dashboard.store`, `dataset*.store` : données de chaque écran.

L'**inspecteur** du chat affiche le SQL, la confiance, l'**origine** de la réponse (`llm`, `heuristic`, `memory`),
le modèle utilisé, les éléments sémantiques retrouvés et les **étapes du pipeline** avec leur durée. Ces étapes s'affichent
aussi en direct pendant la réponse.

Un graphique du chat peut être **agrandi**, **épinglé** ou **ajouté à un tableau de bord** (`PinChartActions.vue`, `lib/pinned-chart.ts`).

**Accueil de l'espace de travail** (`WelcomeHome.vue`, `lib/welcome.ts`) : quand aucune conversation n'est ouverte, le chat
lit la couche sémantique de la source active (`GET semantic/:id`). Il en tire :

- des **suggestions de questions** : d'abord celles que l'IA a proposées pour la couche et qui sont enregistrées avec elle (§7) ; sinon des questions construites à partir des KPI, des dimensions et des dates (évolution mensuelle, top 5, répartition, prévision si une date existe). Sans couche, ou en cas d'erreur, des questions neutres, valables pour tout domaine (« Combien de lignes contient chaque table ? ») ;
- une **carte de la source** : moteur, nombre de tables, de KPI, de synonymes et de relations, avec un lien vers la couche ;
- une rangée **« Reprendre »** : les trois dernières conversations et les derniers graphiques épinglés de la source.

**Relations de la couche sémantique** (`SemanticRelationships.vue`, `lib/relations.ts`) : un seul composant sert à la
proposition de l'IA et à la couche enregistrée. La table la plus reliée est placée au centre d'un schéma en étoile (Vue Flow),
et chaque lien part du côté qui fait face à l'autre table. Un filtre par table met ses liens en avant, et le bouton **Agrandir**
ouvre le schéma en plein écran, avec zoom et mini-carte. Un tableau donne la même information (colonnes, cardinalité en clair,
jointure, confiance) pour le clavier et les lecteurs d'écran.

**Connexion** (`AuthLayout.vue`) : une carte d'exemple rejoue le parcours (question, SQL, graphique), sur un fond de halos et
de graphiques en filigrane. Tout reste fixe si l'utilisateur a demandé au système de réduire les animations (`prefers-reduced-motion`).

---

## 5. API Gateway (NestJS)

```text
backend/api-gateway/src/
├── main.ts                  Démarrage, CORS (env), Swagger hors production, arrêt propre
├── app.module.ts            Garde JWT globale (APP_GUARD) + modules
├── auth/                    Inscription, connexion, refresh rotatif, rôles, anti-bruteforce
├── users/                   Administration des comptes (Admin)
├── datasources/             Sources clientes, chiffrement des identifiants, politique d'hôtes, file-import/ (CSV, XLSX)
├── connectors/              Catalogue des moteurs, engines/ (pilotes), dialect/ (traduction du SQL) — voir §9
├── semantic-layer/          Génération / édition de la couche sémantique, vecteurs, enrichissement MCP
├── copilot/                 Text-to-SQL, garde SQL, exécution, prévision, graphiques, SQL approuvé, cache sémantique
│   └── pipeline/            Graphes d'étapes et moteurs d'exécution — voir §6
├── conversation/            Contexte et mémoire de conversation (Redis + repli mémoire)
├── llm/                     Registre des fournisseurs et modèles IA
├── monitoring/              Événements IA, coûts, performances (Admin)
├── history/                 Historique détaillé dans MongoDB (chaque question générée)
├── text-to-sql/, dashboards/  Contrôleurs REST
├── config/                  Paramètres IA, recherche sémantique, validation de l'environnement
└── common/                  Base de données, chiffrement, utilitaires
```

**Principales routes `/api/v1`**

| Domaine | Routes |
|---|---|
| Auth | `POST auth/register`, `auth/login`, `auth/refresh`, `auth/logout` · `GET auth/me` |
| Utilisateurs (Admin) | `GET/POST users` · `PATCH/DELETE users/:id` · `POST users/:id/reset-password` |
| Sources | `GET/POST datasources` · `GET/PUT/DELETE datasources/:id` · `GET datasources/engines` (catalogue) · `POST datasources/test`, `datasources/schemas` · import : `POST datasources/files`, `datasources/:id/files`, `GET datasources/:id/imports` |
| Explorateur | `GET datasets/:id/tables`, `…/columns`, `…/preview`, `…/profile` |
| Couche sémantique | `GET semantic/:id` · `POST semantic/:id/generate`, `…/kpis`, `…/synonyms` · `PUT …/tables/:t`, `…/columns/:c` |
| Copilot | `POST copilot/query/generate`, `copilot/query/execute`, et leurs variantes en flux `…/stream` (SSE) · `GET copilot/providers` · sessions `GET/POST/DELETE copilot/sessions` · `GET query/history` |
| Dashboards | `GET/POST dashboards` · `GET/PUT/DELETE dashboards/:id` · widgets `POST/PUT/DELETE` |
| Modèles IA | `GET llm/models` · Admin : `llm/admin/providers` (CRUD, `test`, `remote-models`), `llm/admin/models` (CRUD, `default`) |
| Monitoring (Admin) | `GET monitoring/overview`, `history`, `performance`, `cost-metrics`, `llm-analytics`, `query-analytics`, `feedback` |

Documentation interactive : **Swagger** sur `http://localhost:8080/api/docs` hors production.

---

## 6. Pipeline Text-to-SQL

### Trois graphes d'étapes

Le pipeline est décrit par trois graphes (`copilot/pipeline/*.graph.ts`). Un nœud lit l'état et renvoie les champs qu'il
change ; une arête désigne le nœud suivant. Une étape qui produit déjà la réponse (mémoire, hors périmètre, refus) termine
`generate` ; dans `execute`, elle mène directement à `persist`, qui écrit l'historique.

```mermaid
flowchart TB
    subgraph generate
        c1[context] --> c2[classify] --> c3[retrieve] --> c4[plan] --> c5[validate] --> c6[finalize]
    end
    subgraph llm_plan
        l1[init] --> l2[generate] --> l3[check]
        l3 -->|erreur, correction possible| l2
        l2 -->|échec| l4[next_provider]
        l3 -->|échec| l4
        l4 --> l2
    end
    subgraph execute
        e1[guard] --> e2[classify] --> e3[retrieve] --> e4[authorize] --> e5[run] --> e6[forecast] --> e7[narrate] --> e8[persist]
    end
    c4 -.->|appel du LLM| l1
    c6 -.->|SQL approuvé, puis appel execute| e1
```

| Moteur (`ORCHESTRATOR`) | Fonctionnement | Durée de `generate`, sans LLM (p50 / p95) |
|---|---|---|
| `builtin` (défaut) | Moteur intégré, `pipeline/graph.ts` | 0,5–1,1 ms / 13–17 ms |
| `langgraph` | Les mêmes graphes exécutés par LangGraph.js (`langgraph-runner.ts`) | 5,1–6,8 ms / 30–41 ms |

Les deux moteurs obtiennent 51/51 aux évaluations. LangGraph n'apporte que les points de sauvegarde :
`PIPELINE_CHECKPOINTS=postgres` enregistre chaque étape de `generate` (schéma `langgraph`). Le graphe `execute` n'est jamais
sauvegardé, car son état contient les lignes de résultat. Aucun état ne contient d'identifiants de source ni de clé d'API.

### Déroulement d'une question

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant FE as Frontend
    participant GW as Gateway (pipeline)
    participant SEM as Couche sémantique
    participant REG as Registre IA
    participant SRC as Source (lecture seule)

    U->>FE: « Évolution du CA par année et prévision 2026 »
    FE->>GW: POST /copilot/query/generate/stream (question, source, modèle choisi)
    GW-->>FE: événements « step » au fil des étapes
    GW->>GW: context, classify : relance éventuelle, intention, périmètre
    GW->>SEM: retrieve : recherche hybride (dense + lexicale + MMR)
    SEM-->>GW: Tables, colonnes, KPI, synonymes pertinents
    opt question très proche déjà posée (mode Auto, hors suivi)
        GW->>GW: cache sémantique : SQL approuvé repris, sans appel au modèle
    end
    loop plan (llm_plan) : par modèle, puis par correction
        GW->>REG: Prompt borné à la couche sémantique
        REG-->>GW: SQL candidat (bascule si 429 / panne)
        GW->>GW: Garde SQL, couche sémantique, conformité à la question
        GW->>SRC: Validation à blanc dans le dialecte de la source
    end
    alt aucun SQL fiable
        GW->>GW: Planificateur déterministe (confiance ≤ 0,5) ou refus expliqué
    end
    GW->>GW: validate, finalize : SQL approuvé (sha256), mis en cache
    GW->>GW: historique détaillé (MongoDB) : SQL, modèle, jetons, coût
    GW-->>FE: SQL, confiance, origine, provenance
    FE->>GW: POST /copilot/query/execute/stream
    GW->>GW: guard … authorize : SQL approuvé et revalidé
    GW->>SRC: run : SQL traduit, lecture seule, délai maximal
    GW->>GW: forecast (si demandée), choix du graphique, narrate
    GW-->>FE: Lignes, graphique, narration, prévision
```

**Étapes clés et fichiers**

| Étape | Fichier (`src/copilot/` sauf mention) | Détail |
|---|---|---|
| Graphes et moteurs | `pipeline/` | Nœuds, arêtes, choix du moteur, points de sauvegarde. |
| Contexte de conversation | `conversation/` | Résout les relances ; mémoire par `userId:sessionId` (Redis, repli mémoire). |
| Intention et périmètre | `text-to-sql-generator.service.ts` | Mots entiers, mots vides exclus, synonymes temporels ; refus clair hors périmètre. |
| Génération LLM | `text-to-sql-generator.service.ts` → `llm/` | Prompt borné, boucle de correction sur erreur SQL, limitée en nombre (`TEXT_TO_SQL_MAX_REPAIRS`) et en temps (`TEXT_TO_SQL_BUDGET_MS`). |
| Conformité à la question | `question-dimensions.ts` | Refuse un SQL qui oublie une dimension demandée, avec le seul vocabulaire de la couche sémantique. |
| Planificateur déterministe (repli) | `text-to-sql-generator.service.ts`, `libs/common/sql-builder.ts` | Schéma en étoile : jointure calendrier, vraies colonnes date seulement, séries les plus récentes. |
| Garde SQL | `sql-security-guard.service.ts` | `SELECT` uniquement, fonctions dangereuses refusées (y compris entre guillemets), alias normalisés. |
| SQL approuvé | `approved-query.service.ts` | Un Analyst n'exécute que du SQL généré par AskMe pour lui et cette source ; l'Admin peut écrire le sien. |
| Exécution | `query-execution.service.ts` | Passe par le connecteur du moteur (§9) : traduction, lecture seule, délai maximal, pool par source fermé après 10 min d'inactivité. |
| Prévision | `statistical-forecast.service.ts` | Calcul statistique côté AskMe sur l'historique renvoyé (le LLM ne prédit pas). |
| Choix du graphique | `chart-advisor.ts` | D'après le résultat réel (dimensions, mesures, nombre de catégories, temps), puis la question. Au-delà de 7 séries, carte de chaleur ; parts et empilements réservés aux mesures additives. Treemap, radar, entonnoir et jauge seulement sur demande, si le résultat s'y prête. |
| Narration | `text-to-sql-generator.service.ts` | Modèle « narration » du registre, colonnes sensibles masquées ; sinon texte déterministe. |

---

## 7. Couche sémantique et recherche hybride

**Contenu** (une couche par utilisateur et par source) : tables (fait/dimension), colonnes typées (mesure, dimension,
temps, identifiant…), **KPI** (formule validée à la création), **synonymes** métier, **relations** (jointures).

**Génération** : profilage de la source (§9), heuristiques par secteur (`BUSINESS_SECTOR_PROFILES`), puis
enrichissement IA facultatif (modèle « semantic » du registre ; aucun échantillon de données personnelles n'est envoyé).

**Légende des deux schémas** : violet = appel à un modèle d'IA ; bleu = donnée enregistrée ; gris = code déterministe.

### Phase 1 — Des métadonnées de la source à la base vectorielle

Cette phase a lieu à la génération ou à la modification de la couche sémantique, avant toute question.

```mermaid
flowchart TB
    subgraph S1["1 · Lecture des métadonnées"]
        direction LR
        A1[(PostgreSQL, MongoDB,<br/>fichiers CSV / XLSX importés)] --> A2["metadata-service<br/>catalogue, pg_constraint"]
        A3[(MySQL, MariaDB, SQL Server, Oracle,<br/>ClickHouse, Snowflake, BigQuery)] --> A4["connecteur de la gateway<br/>listTables, getColumns"]
        A2 & A4 --> A5["Tables, colonnes, types,<br/>clés, statistiques"]
    end
    subgraph S2["2 · Couche sémantique (semantic-modeling)"]
        direction LR
        B1["Heuristiques<br/>faits, dimensions, mesures, dates"] --> B2["Enrichissement IA facultatif<br/>modèle « semantic »"]
        B1 --> B3["Validation par l'utilisateur"]
        B2 --> B3
        B3 --> B4[("app_semantic_tables, _columns,<br/>_kpis, _synonyms, _relationships")]
    end
    subgraph S3["3 · Indexation vectorielle (semantic-vector)"]
        direction LR
        C1["Un texte par table, colonne,<br/>KPI et synonyme"] --> C2["Vecteur lexical 384 d<br/>SHA-256 + trigrammes"]
        C1 --> C3["Embedding par lots de 32<br/>modèle « embedding », ex. bge-m3 1 024 d"]
        C2 -->|dans la transaction| C4[("app_semantic_search_entries<br/>PostgreSQL + pgvector")]
        C3 -->|en tâche de fond, NaN refusés| C4
    end
    S1 --> S2 --> S3
    classDef ia fill:#ede9fe,stroke:#7c3aed,color:#1f1147
    classDef db fill:#dbeafe,stroke:#2563eb,color:#0b2447
    classDef code fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B2,C3 ia
    class A1,A3,B4,C4 db
    class A2,A4,A5,B1,B3,C1,C2 code
```

| Colonne de `app_semantic_search_entries` | Contenu |
|---|---|
| `entity_type`, `entity_id`, `mapped_value` | Élément représenté (table, colonne, KPI, synonyme) et son nom technique |
| `content` | Texte indexé ; il permet de recalculer les vecteurs sans relire la source |
| `embedding` | Vecteur lexical, 384 dimensions |
| `dense_embedding`, `dense_model` | Vecteur dense et modèle qui l'a produit |

### Phase 2 — De la question au résultat : NLP, embedding et graphes

Les nœuds sont ceux de `generate`, `llm_plan` et `execute` (§6), exécutés par le moteur intégré ou par LangGraph.

```mermaid
flowchart TB
    Q(["Question en langage naturel"]) --> N1
    subgraph G1["Graphe generate"]
        N1["context<br/>relance résolue avec la mémoire Redis"] --> N2["classify (NLP)<br/>mots normalisés, intention, périmètre"]
        N2 --> R1
        subgraph RET["retrieve"]
            R1["Vecteur lexical<br/>de la question"] --> R3
            R2["Embedding de la question<br/>même modèle que l'index"] --> R3
            PG[("app_semantic_search_entries")] --> R3["score = 0,7 × dense + 0,3 × lexical<br/>seuil 0,1"]
            R3 --> R4["MMR : 10 éléments<br/>pertinents et variés"]
        end
        N2 --> R2
        R4 --> P0["plan"]
        P0 -->|question très proche déjà posée| C1["cache sémantique<br/>SQL approuvé repris"]
        P0 -->|sinon| L1
        subgraph LP["Graphe llm_plan"]
            L1["init<br/>modèles SQL par priorité"] --> L2["generate<br/>prompt borné → SQL"]
            L2 --> L3["check<br/>garde SQL, conformité, essai à blanc"]
            L3 -->|erreur renvoyée au modèle| L2
            L2 -->|quota, panne| L4["next_provider"]
            L3 -->|plus d'essai| L4
            L4 --> L2
        end
        L4 -->|plus de modèle| F0["Planificateur déterministe<br/>confiance ≤ 0,5"]
        L3 -->|SQL valide| V1["validate"]
        C1 --> V1
        F0 --> V1 --> V2["finalize<br/>SQL approuvé (sha256), mis en cache ;<br/>historique MongoDB"]
    end
    subgraph G2["Graphe execute"]
        E1["guard, classify,<br/>retrieve, authorize"] --> E2["run<br/>SQL traduit, lecture seule"]
        E2 --> E3["forecast<br/>régression linéaire"] --> E4["narrate<br/>colonnes sensibles masquées"] --> E5["persist"]
    end
    V2 --> E1
    SRC[("Source de l'entreprise")] --- E2
    E5 --> OUT(["Tableau, graphique, commentaire, prévision"])
    classDef ia fill:#ede9fe,stroke:#7c3aed,color:#1f1147
    classDef db fill:#dbeafe,stroke:#2563eb,color:#0b2447
    classDef code fill:#f3f4f6,stroke:#6b7280,color:#111827
    class R2,L2,E4 ia
    class PG,SRC db
    class N1,N2,R1,R3,R4,P0,C1,L1,L3,L4,F0,V1,V2,E1,E2,E3,E5 code
```

Le schéma suit le mode normal. En mode `static`, `plan` n'appelle aucun modèle. Chaque refus (hors périmètre, aucun plan,
SQL invalide) termine le graphe avec une explication. Trois nœuds seulement appellent un modèle : `retrieve` (embedding), `llm_plan.generate`
et `narrate` ; les autres sont des règles.

### Réglages et garanties

- Poids réglable : `SEMANTIC_HYBRID_DENSE_WEIGHT` (0 = lexical seul).
- Chaque vecteur dense mémorise le modèle qui l'a produit (`dense_model`) : on ne compare jamais deux espaces
  vectoriels différents. Si le modèle change ou était absent à l'indexation, les vecteurs sont recalculés à partir du
  texte déjà indexé ; la question attend au plus `SEMANTIC_DENSE_WAIT_MS`, sinon réponse lexicale.
- Vecteurs non finis (NaN) refusés avant l'indexation.
- Synonymes proposés à la génération : rapprochés sur des **mots entiers** du nom de colonne (pluriel accepté) ; « agence »
  ne reçoit plus « âge », ni « capacity » les synonymes de « city ».
- Un indicateur remonté par la recherche n'est repris que s'il agrège comme la question le demande : « nombre de… » reste un
  `COUNT`, « … moyenne » un `AVG`. Le résultat porte le nom de la colonne agrégée (`total_montant`), pas un nom de vente.
- Un seul KPI par formule : un KPI de l'IA qui reprend la formule d'un KPI existant le remplace et prend son nom ; un second
  nom proposé par l'IA devient un synonyme. Les synonymes suivent toujours le nom en vigueur, sinon l'enregistrement serait refusé.
- Pas de total pour une mesure non additive (âge, taux, ratio, score, mesure physiologique) : seule la moyenne est proposée.
  Sans IA, le nom de la colonne en décide (mots entiers) ; avec IA, l'étape des KPI renvoie `nonAdditiveColumns`, dont les
  `SUM` et leurs synonymes sont retirés. Un montant ou une quantité garde son total.
- Questions suggérées : l'étape de validation IA propose 4 à 6 questions auxquelles la couche permet de répondre ; nettoyées
  (sans doublon, 200 caractères et 6 questions au plus), enregistrées dans `app_semantic_questions` et proposées à l'accueil (§4).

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
| Ordre d'essai | Modèle choisi dans la liste → modèle par défaut ★ → autres par priorité ; fournisseurs désactivés ignorés. `ollama_local` passe en dernier pour le SQL en mode « Auto » (lent sans GPU), sauf s'il est choisi explicitement. |
| Résilience | 429 avec `Retry-After` court : une nouvelle tentative. Sinon (429, 5xx, réseau) : pause du fournisseur et passage immédiat au suivant. Une erreur 4xx de requête ne pénalise pas le fournisseur. Embeddings : 15 s maximum par lot. |
| Administration | Page **Admin → Modèles IA** : ajout, test, synchronisation (`/models` ou `/api/tags`), usages, défauts, prix. |
| Choix des modèles | `scripts/bench/models.bench.cjs` compare les modèles du registre par usage (SQL, narration, couche sémantique, embeddings) sur quatre domaines synthétiques. |
| Exposition publique | `GET /copilot/providers` et `GET /llm/models` : identifiants, libellés, statut ; jamais d'URL ni de clé. |
| Monitoring | Les prix saisis alimentent le calcul des coûts (sinon `LLM_PRICING_JSON`). |

---

## 9. Sources et connecteurs

Le LLM et le planificateur écrivent toujours le même sous-ensemble de SQL, proche de PostgreSQL (« AskMe-SQL »). La garde SQL
contrôle ce texte ; `connectors/dialect/render.ts` le traduit ensuite dans le dialecte de la source avec `node-sql-parser`.
Une construction que le traducteur ne sait pas rendre est refusée.

| Moteur | Lecture seule | Validation à blanc | Vérification |
|---|---|---|---|
| PostgreSQL | Transaction `READ ONLY` | `EXPLAIN` | e2e sur serveur réel |
| MySQL, MariaDB | Transaction `READ ONLY` | `EXPLAIN` | e2e sur serveur réel |
| SQL Server | Compte qui peut écrire refusé au test, puis `ROLLBACK` | `sp_describe_first_result_set` | e2e sur serveur réel |
| Oracle 12c+ | Transaction `READ ONLY` | `SELECT … WHERE 1 = 0` | e2e sur serveur réel |
| ClickHouse | `readonly = 2` sur chaque requête | `EXPLAIN` | e2e sur serveur réel |
| Snowflake | Rôle qui peut écrire refusé au test, puis `ROLLBACK` | `EXPLAIN` | tests unitaires seulement |
| BigQuery | Droits du compte de service (non vérifiés par AskMe), plafond d'octets facturés | `dryRun` | tests unitaires seulement |

- **Préréglages PostgreSQL** : Supabase, Neon, Aurora/RDS, Azure, Cloud SQL, TimescaleDB, CockroachDB, Redshift, YugabyteDB. Seul
  CockroachDB a été vérifié de bout en bout ; Redshift et YugabyteDB sont signalés comme non vérifiés dans le catalogue.
- **CSV / XLSX** : chaque fichier devient des tables PostgreSQL dans la base `askme_files` (`FILES_DB_NAME`), avec un schéma et un
  compte lecteur par source. Limites : `FILE_UPLOAD_MAX_MB` (50 Mo par défaut), 1 000 000 lignes, 200 colonnes, 20 feuilles.
  Avant le chargement, une **analyse exploratoire** (`file-import/eda.ts`) lit le fichier deux fois : la première écarte les lignes
  de total et de sous-total, lit « N/A », « - », « #N/A »… comme des vides, ramène les variantes d'un libellé (casse, accents,
  espaces) à la plus fréquente et calcule les bornes des valeurs aberrantes (IQR de Tukey) ; la seconde charge les lignes et compte
  doublons et valeurs aberrantes, signalés sans être supprimés. Chaque colonne reçoit un rôle d'après ses valeurs (dimension, mesure,
  date, identifiant, attribut) : un code de 1 à 4 est une dimension, pas une somme. Sans aucune dimension, la colonne
  `tranche_<mesure>` (quartiles) est produite. Le rapport d'import garde ces rôles ; la couche sémantique d'une source de fichier
  les reprend avant ses heuristiques de nom.
- **MongoDB** : profilage seulement, pas d'interrogation depuis le chat.
- **Profilage** : fait par le connecteur dans la gateway, sauf PostgreSQL et MongoDB, confiés à `metadata-service`.

`connectors/catalog.ts` décrit les moteurs et leurs champs de connexion ; l'interface construit son formulaire à partir de ce catalogue
(`GET /datasources/engines`). Guides par moteur : [`docs/connecteurs/`](docs/connecteurs/).

---

## 10. Microservices

| Service | Statut | Responsabilité |
|---|---|---|
| `metadata-service` | **actif** | Liste des tables, colonnes, statistiques et aperçus (PostgreSQL et MongoDB). |
| `dashboard-service` | **actif** | CRUD des dashboards et widgets (PostgreSQL). Les erreurs 4xx sont relayées telles quelles par la gateway. |
| `datasource-service` | **actif** | Test de connexion à PostgreSQL et MongoDB ; les autres moteurs sont testés par leur connecteur dans la gateway. |
| `ai-copilot-service`, `analytics-service`, `auth-service`, `narrative-service`, `query-executor-service`, `semantic-layer-service` | **squelettes** | Non démarrés par défaut (profils Docker `stubs` et `full`) : ces fonctions vivent aujourd'hui dans l'API Gateway. Ils réservent le découpage futur. |

La gateway appelle les services actifs par HTTP (`METADATA_SERVICE_URL`, `DASHBOARD_SERVICE_URL`,
`DATASOURCE_SERVICE_URL`). Une panne d'un service se traduit par une erreur 503 explicite.

`backend/libs/common` partage le **contrat de requête** (`query-contract.ts` : bornes de `rowLimit`, `limitTop`,
granularité temporelle, formules KPI) et le **générateur SQL** déterministe (`sql-builder.ts`).

---

## 11. Données et persistance

**PostgreSQL applicatif** (tables créées au démarrage, `CREATE TABLE IF NOT EXISTS`) :

| Domaine | Tables |
|---|---|
| Comptes | `app_users` (rôle, `is_active`, `tokens_valid_after`), `app_refresh_tokens` |
| Sources | `app_datasources` (identifiants chiffrés), `app_file_imports` (historique des imports) |
| Couche sémantique | `app_semantic_tables`, `app_semantic_columns`, `app_semantic_kpis`, `app_semantic_synonyms`, `app_semantic_relationships`, `app_semantic_questions`, `app_semantic_search_entries` (vecteurs) |
| Copilot | `app_chat_sessions`, `app_query_history`, `app_approved_queries` |
| Dashboards | `app_dashboards`, `app_dashboard_widgets` |
| IA | `app_llm_providers`, `app_llm_models`, `ai_monitoring_events` |
| Points de sauvegarde (facultatif) | schéma `langgraph`, avec `ORCHESTRATOR=langgraph` et `PIPELINE_CHECKPOINTS=postgres` |
| Cache sémantique | `app_semantic_query_cache` : question, SQL et embedding, pour réutiliser le SQL d'une question très proche (similarité ≥ 0,92), avec les mêmes nombres et les mêmes valeurs filtrées |

**Base `askme_files`** (même serveur PostgreSQL) : un schéma et un compte lecteur par source importée.

Schéma de référence : `docs/database-schema.sql`.

**Redis** : mémoire courte des conversations (repli en mémoire si Redis est indisponible).
**MongoDB** : collection `query_history` (question, SQL, modèle, tokens, coût estimé, statut), une entrée par question générée, via `MONGODB_URL`. MongoDB indisponible : l'historique détaillé est ignoré, la réponse n'est pas bloquée.
**Sources clientes** : jamais modifiées ; accès recommandé via un compte en lecture seule
(création décrite pour chaque moteur dans `docs/connecteurs/`).

---

## 12. Sécurité

| Menace | Contre-mesure |
|---|---|
| Accès non authentifié | Garde JWT globale (HS256 imposé) ; routes publiques marquées `@Public()`. |
| Vol de session | Refresh token à usage unique (`jti`), révocation à la déconnexion ; changement de rôle, désactivation ou réinitialisation → sessions invalidées (`tokens_valid_after`). |
| Force brute | 5 tentatives / 15 min par IP + email (HTTP 429). |
| Élévation de privilèges | Rôles via `@Roles()` ; l'Admin ne peut pas se rétrograder, se désactiver ou supprimer le dernier Admin actif. |
| Injection / écriture via SQL | Garde SQL (`SELECT` uniquement, fonctions interdites), registre de SQL approuvé, lecture seule imposée selon le moteur (§9), délai maximal. |
| Fuite d'identifiants | Identifiants des sources et clés API chiffrés (`DATASOURCE_SECRET`) ; jamais renvoyés par l'API. |
| Secrets dans les points de sauvegarde | Identifiants et clés d'API gardés hors de l'état des graphes (test `pipeline-secrets.spec.ts`). |
| SSRF via les sources | Politique d'hôtes : services internes refusés, boucle locale refusée en production, base applicative interdite comme source. |
| Fuite de données personnelles vers les LLM | Colonnes sensibles masquées dans la narration ; pas d'échantillons PII envoyés à l'enrichissement. |
| Validation des entrées | `ValidationPipe` (`whitelist`) ; identifiant de modèle vérifié par expression régulière. |

Compte Admin initial : créé au lancement depuis `ADMIN_EMAIL` / `ADMIN_PASSWORD` (mot de passe aléatoire journalisé
une fois si vide). Détails : `docs/security-architecture.md`.

---

## 13. Observabilité

- Chaque appel IA est journalisé dans `ai_monitoring_events` : fournisseur, modèle, jetons, latence, coût estimé,
  statut, origine de la réponse, et liste des étapes du pipeline avec leur durée, en cas de succès comme d'échec.
- Page **Monitoring** (Admin) : vue d'ensemble, performances, coûts, analyse des LLM et des requêtes, retours utilisateurs.
- `GET /health` sur chaque service ; la gateway indique la persistance et la disponibilité de pgvector.

---

## 14. Tests et qualité

| Niveau | Contenu | Commande |
|---|---|---|
| Unitaires (Jest) | Gateway : 34 suites, 301/301 (auth, sécurité, graphes, dialectes, choix du graphique, import de fichiers et EDA, nom des mesures, registre IA…). Frontend : 38/38, dont les suggestions de l'accueil, le schéma des relations et la remise à zéro des stores à la déconnexion | `pnpm --filter @askme/api-gateway test`, `pnpm --filter @askme/frontend test` |
| Évaluations Text-to-SQL | 51/51 cas sémantiques (sans LLM réel), 15/15 cas de contrat ; rappel et précision des tables par question | `pnpm --filter @askme/api-gateway run test:evals`, `pnpm test:contracts` |
| Bout en bout | `scripts/e2e/` : connecteurs 195/195 sur sept moteurs, fichiers 42/42 (dont l'EDA), pipeline 11/11. Aussi : sécurité, utilisateurs, dashboards, conversations, modèles IA | voir `scripts/e2e/README.md` |
| Navigateur | `scripts/e2e/ui/` : connexion 10/10, sources 19/19, explorateur 11/11, chat 25/25, couche sémantique 9/9, dashboards 37/37, administration 9/9, API pas prête 7/7 | voir `scripts/e2e/README.md` |
| Accessibilité | axe-core, clavier et mobile : 20/20 en clair, 20/20 en sombre | `scripts/e2e/ui/a11y.ui.mjs` |
| Typage et build | `tsc`, `vue-tsc`, `vite build` | `pnpm typecheck`, `pnpm build` |

Résultats du 21 décembre 2026. Les scénarios de bout en bout créent et suppriment des données : renseigner `ASKME_API_URL` avec
une instance de test, car l'adresse par défaut est l'application locale.

Le scénario « modèles IA » utilise `scripts/e2e/fake-llm-server.mjs`, qui imite Ollama et une API OpenAI : il prouve le
câblage (registre, bascule, embeddings 1024 d dans pgvector), pas la qualité des vrais modèles.

---

## 15. Configuration

Toutes les variables sont décrites dans `.env.example`. Les plus importantes :

| Variable | Rôle |
|---|---|
| `JWT_SECRET`, `DATASOURCE_SECRET` | Signature des jetons ; chiffrement des identifiants et des clés API (le changer rend les anciens illisibles). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_EMAILS` | Compte Admin initial ; promotion automatique. |
| `TEXT_TO_SQL_PROVIDER` | Modèle SQL par défaut à l'amorçage (`auto`, `static`, nom de fournisseur). |
| `OLLAMA_LOCAL_SQL_MODEL`, `OLLAMA_LOCAL_EMBEDDING` | Modèles téléchargés par `ollama-init` (sqlcoder:7b, bge-m3). |
| `SEMANTIC_HYBRID_DENSE_WEIGHT`, `EMBEDDING_BATCH_SIZE`, `SEMANTIC_DENSE_WAIT_MS` | Recherche hybride. |
| `ORCHESTRATOR`, `PIPELINE_CHECKPOINTS` | Moteur des graphes ; points de sauvegarde (LangGraph seulement). |
| `TEXT_TO_SQL_MAX_REPAIRS`, `TEXT_TO_SQL_BUDGET_MS`, `LLM_RATE_LIMIT_MAX_WAIT_MS` | Nombre de corrections SQL ; temps total de génération ; attente maximale sur 429. |
| `FILES_DB_NAME`, `FILE_UPLOAD_MAX_MB` | Base des fichiers importés ; taille maximale d'un fichier. |
| `QUERY_TIMEOUT_MS`, `QUERY_MAX_ROWS` | Bornes d'exécution. |

Après le premier démarrage, les fournisseurs et modèles IA se gèrent dans **Admin → Modèles IA**, plus dans le `.env`.

---

## 16. Limites connues et pistes

| Limite | Piste |
|---|---|
| sqlcoder:7b est lent sur CPU et surtout entraîné en anglais. | Garder un modèle cloud par défaut, sqlcoder en secours ; comparer via le monitoring. |
| Le filtre de périmètre est lexical : une question sans aucun mot métier connu est refusée avant la recherche dense. | Faire participer le score dense à la décision de périmètre. |
| Recherche dense exacte, sans index HNSW dédié. | Suffisant pour quelques milliers d'entrées par source ; index par dimension au-delà. |
| Snowflake, BigQuery et les préréglages PostgreSQL cloud n'ont pas été testés sur un vrai service. | Les valider avec un compte réel avant de les annoncer comme pris en charge. |
| Les évaluations tournent sans LLM réel : elles mesurent le planificateur et les contrôles, pas la qualité des modèles. | Compléter avec `scripts/bench` à chaque changement de modèle. |
| La recherche sémantique retrouve en moyenne 79 % des tables attendues (7 cas mesurés), alors que le LLM ne voit que celles-ci. | Améliorer le rappel (synonymes, KPI) et le suivre dans les évaluations. |
| `text-to-sql-generator.service.ts` reste très long malgré le découpage en graphes. | Déplacer la logique des nœuds dans des services dédiés. |
| En arabe, plusieurs textes du chat restent en français. | Compléter les traductions. |
| Pas d'interrogation de MongoDB ni de fichiers SQLite. | Import aplati dans PostgreSQL, comme les fichiers CSV. |
| Plusieurs microservices sont des squelettes. | Extraire progressivement copilot, exécution et narration de la gateway si la charge l'exige. |
| ~~Cache sémantique et historique MongoDB déclarés mais jamais appelés ; `MongoHistoryService` instancié deux fois.~~ Corrigé en décembre 2026. | Les deux sont branchés et testés ; le cache est isolé par utilisateur et par source, ne reprend que du SQL approuvé et le revalide. |
| Le frontend attend jusqu'à 90 s (modèle local lent). | Les étapes s'affichent en direct ; privilégier un modèle cloud par défaut. |
