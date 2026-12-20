# 03. Architecture logique — AskMe Studio

## 1. Modules de l'API Gateway (`backend/api-gateway/src/`)

| Module | Responsabilité |
|---|---|
| `auth/` | Inscription, connexion, jetons JWT (accès + rafraîchissement à usage unique), rôles, anti-bruteforce, garde globale |
| `users/` | Administration des comptes (Admin) : création, rôle, désactivation, réinitialisation |
| `datasources/` | Sources clientes, chiffrement des identifiants, politique d'hôtes (anti-SSRF) |
| `semantic-layer/` | Couche sémantique, profils de 10 secteurs, enrichissement IA (MCP), recherche hybride |
| `copilot/` | Text-to-SQL, garde SQL, SQL approuvé, exécution en lecture seule, prévision, cache sémantique (en préparation) |
| `conversation/` | Contexte et mémoire de conversation (Redis, repli en mémoire) |
| `llm/` | Registre des fournisseurs et modèles IA, bascule, embeddings |
| `monitoring/` | Coûts, latences, tokens, qualité (Admin) |
| `history/` | Historique détaillé dans MongoDB (en préparation, pas encore appelé) |

## 2. Composants clés

| Composant | Fichier | Rôle |
|---|---|---|
| `TextToSqlGeneratorService` | `copilot/text-to-sql-generator.service.ts` | Pipeline complet : intention, contexte, appel IA, correction, secours |
| `SqlSecurityGuardService` | `copilot/sql-security-guard.service.ts` | `SELECT` unique, pas de sous-requête ni `SELECT *`, `LIMIT` 1–500, fonctions interdites |
| `ApprovedQueryService` | `copilot/approved-query.service.ts` | Empreinte sha256 du SQL généré par utilisateur et source |
| `QueryExecutionService` | `copilot/query-execution.service.ts` | `EXPLAIN`, transaction `READ ONLY`, délai maximal, pool par source |
| `StatisticalForecastService` | `copilot/statistical-forecast.service.ts` | Régression linéaire, R², CAGR |
| `SemanticVectorService` | `semantic-layer/semantic-vector.service.ts` | Vecteurs lexicaux + denses, recherche hybride, MMR |
| `LlmRegistryService` | `llm/llm-registry.service.ts` | Fournisseurs, modèles, ordre d'essai, pause sur quota |
| `SemanticQueryCacheService` | `copilot/semantic-query-cache.service.ts` | Réutilisation du SQL d'une question très proche (en préparation) |
| `MongoHistoryService` | `history/mongo-history.service.ts` | Historique détaillé dans MongoDB (en préparation) |

## 3. Communication

- Frontend → Gateway : REST JSON + JWT.
- Gateway → services : HTTP (`METADATA_SERVICE_URL`, `DASHBOARD_SERVICE_URL`, `DATASOURCE_SERVICE_URL`).
- Gateway → IA : HTTP vers les API compatibles OpenAI ou Ollama, via le registre uniquement.
