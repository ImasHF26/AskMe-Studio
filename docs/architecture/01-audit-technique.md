# 01. Audit technique — AskMe Studio

## 1. Contexte

AskMe Studio est une plateforme de *Generative Business Intelligence* : l'utilisateur pose une question en langage naturel, la plateforme la traduit en SQL contrôlé, l'exécute en lecture seule et restitue le résultat (tableau, graphique, narration, prévision).

Le projet a fait l'objet de plusieurs audits successifs :

| Audit | Date | Constats principaux |
|---|---|---|
| P0 — Architecture | 24/09/2026 | Un fichier `app.service.ts` de 8 072 lignes ; 6 services sur 9 vides ; secrets par défaut ; aucun test |
| Audit 1 | Début décembre 2026 | Écart avec une plateforme professionnelle (Wren AI) ; recommandations erreur → correction |
| Audit 2 | Début décembre 2026 | Protections écrites mais **non branchées** (lecture seule, politique d'hôtes) ; régressions ; tests supprimés |
| Revue v2.2 | 18/12/2026 | Cache sémantique et historique MongoDB ajoutés mais **pas encore appelés** |
| Version 3 | 20–21/12/2026 | Pipeline découpé en graphes d'étapes, connecteurs multi-moteurs, import CSV/XLSX, interface shadcn-vue. Pendant les tests, un mot de passe de source écrit en clair dans les points de sauvegarde LangGraph a été trouvé et corrigé |

## 2. Organisation du code

- `backend/api-gateway/` : cœur applicatif NestJS, organisé en modules (auth, users, datasources, connectors, semantic-layer, copilot et ses graphes `pipeline/`, conversation, llm, monitoring, history).
- `backend/services/` : `metadata-service`, `dashboard-service` et `datasource-service` sont actifs ; `ai-copilot-service`, `analytics-service`, `auth-service`, `narrative-service`, `query-executor-service` et `semantic-layer-service` sont des **squelettes**, non démarrés par défaut.
- `backend/libs/common/` : contrat de requête et générateur SQL partagés.
- `frontend/` : application Vue 3 + shadcn-vue + Tailwind CSS 4 + Pinia.
- `evals/` et `scripts/` : évaluations, comparaison de modèles (`bench/`), tests de bout en bout de l'API et du navigateur (`e2e/`).

## 3. Dépendances principales

- **Backend** : `@nestjs/*`, `ioredis`, `mongodb`, `bcryptjs`, `jsonwebtoken`, `class-validator`, `@nestjs/swagger` ; tests `jest`.
- **Pilotes de sources** : `pg`, `mysql2`, `mssql`, `oracledb`, `@clickhouse/client`, `snowflake-sdk`, `@google-cloud/bigquery` ; traduction du SQL avec `node-sql-parser` ; fichiers avec `csv-parse` et `exceljs`.
- **Orchestration (facultative)** : `@langchain/langgraph` et son point de sauvegarde PostgreSQL.
- **Frontend** : `vue`, `vue-router`, `pinia`, `reka-ui`, `tailwindcss`, `@lucide/vue`, `vue-sonner`, `apexcharts`, `ag-grid-vue3`, `@vue-flow/core`, `vue-grid-layout`, `vue-i18n` (FR, EN, AR), `axios`.

## 4. Sécurité (état actuel)

- JWT HS256, jeton de rafraîchissement **à usage unique**, révocation à la déconnexion, 5 tentatives / 15 min.
- Mots de passe hachés avec `bcryptjs` ; identifiants des sources et clés API chiffrés en AES-256-GCM.
- Requêtes : garde SQL, conformité sémantique, SQL approuvé, validation à blanc, lecture seule garantie selon le moteur (voir [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §9).
- Identifiants de source et clés API absents de l'état des graphes, donc des points de sauvegarde.

## 5. Intelligence artificielle (état actuel)

- Registre des fournisseurs et modèles (`src/llm/`), géré depuis l'administration ; bascule automatique sur quota.
- Ollama dans Docker : `sqlcoder:7b` et `bge-m3`, utilisables en secours ou sans fournisseur en ligne.
- Recherche hybride : embeddings du modèle choisi dans le registre + vecteurs lexicaux (384 dimensions) dans PgVector.

## 6. Qualité

Résultats du 21/12/2026 :

- tests unitaires : gateway 274/274, frontend 24/24 ; types sans erreur ;
- évaluations Text-to-SQL 51/51 (sans LLM réel), contrats 15/15 ;
- bout en bout : connecteurs 195/195 sur sept moteurs, fichiers 33/33, pipeline 11/11 ;
- parcours navigateur : 127/127 sur huit parcours ; accessibilité 20/20 en clair et en sombre ;
- CI GitHub Actions.
