# 03. Architecture logique — AskMe Studio

## 1. Modules de l'API Gateway (`backend/api-gateway/src/`)

| Module | Responsabilité |
|---|---|
| `auth/` | Inscription, connexion, jetons JWT (accès + rafraîchissement à usage unique), rôles, anti-bruteforce, garde globale |
| `users/` | Administration des comptes (Admin) : création, rôle, désactivation, réinitialisation |
| `datasources/` | Sources clientes, chiffrement des identifiants, politique d'hôtes (anti-SSRF), import de fichiers (`file-import/`) |
| `connectors/` | Catalogue des moteurs (`catalog.ts`), pilotes (`engines/`), traduction du SQL (`dialect/`) |
| `semantic-layer/` | Couche sémantique, profils de 10 secteurs, enrichissement IA (MCP), recherche hybride |
| `copilot/` | Text-to-SQL, garde SQL, SQL approuvé, exécution en lecture seule, prévision, choix du graphique, cache sémantique (en préparation) |
| `copilot/pipeline/` | Graphes `generate`, `llm_plan` et `execute`, moteur intégré et moteur LangGraph |
| `conversation/` | Contexte et mémoire de conversation (Redis, repli en mémoire) |
| `llm/` | Registre des fournisseurs et modèles IA, bascule, embeddings |
| `monitoring/` | Coûts, latences, tokens, qualité (Admin) |
| `history/` | Historique détaillé dans MongoDB, alimenté à chaque génération |

## 2. Composants clés

| Composant | Fichier | Rôle |
|---|---|---|
| `TextToSqlGeneratorService` | `copilot/text-to-sql-generator.service.ts` | Logique des étapes : intention, contexte, appel IA, correction, secours |
| `runPipeline` | `copilot/pipeline/orchestrator.ts` | Exécute un graphe avec le moteur choisi par `ORCHESTRATOR` et signale chaque étape |
| `recommendChart` | `copilot/chart-advisor.ts` | Type de graphique d'après le résultat, puis la question |
| `question-dimensions` | `copilot/question-dimensions.ts` | Refuse un SQL qui oublie une dimension demandée |
| `renderSql` | `connectors/dialect/render.ts` | Traduit le SQL AskMe dans le dialecte de la source |
| `SqlConnector` | `connectors/connector.ts` | Interface commune : test, validation à blanc, exécution, profilage |
| `FileImportService` | `datasources/file-import/file-import.service.ts` | CSV / XLSX → tables PostgreSQL, un schéma et un compte lecteur par source |
| `SqlSecurityGuardService` | `copilot/sql-security-guard.service.ts` | `SELECT` unique, pas de sous-requête ni `SELECT *`, `LIMIT` 1–500, fonctions interdites |
| `ApprovedQueryService` | `copilot/approved-query.service.ts` | Empreinte sha256 du SQL généré par utilisateur et source |
| `QueryExecutionService` | `copilot/query-execution.service.ts` | Validation à blanc et exécution, confiées au connecteur du moteur |
| `StatisticalForecastService` | `copilot/statistical-forecast.service.ts` | Régression linéaire, R², CAGR |
| `SemanticVectorService` | `semantic-layer/semantic-vector.service.ts` | Vecteurs lexicaux + denses, recherche hybride, MMR |
| `LlmRegistryService` | `llm/llm-registry.service.ts` | Fournisseurs, modèles, ordre d'essai, pause sur quota |
| `SemanticQueryCacheService` | `copilot/semantic-query-cache.service.ts` | Réutilisation du SQL d'une question très proche (en préparation) |
| `MongoHistoryService` | `history/mongo-history.service.ts` | Historique détaillé dans MongoDB (question, SQL, modèle, tokens, coût, statut) |

## 3. Communication

- Frontend → Gateway : REST JSON + JWT ; étapes du pipeline en flux SSE (`…/generate/stream`, `…/execute/stream`).
- Gateway → services : HTTP (`METADATA_SERVICE_URL`, `DASHBOARD_SERVICE_URL`, `DATASOURCE_SERVICE_URL`). `metadata-service` et `datasource-service` ne traitent que PostgreSQL et MongoDB.
- Gateway → sources : pilotes natifs des connecteurs.
- Gateway → IA : HTTP vers les API compatibles OpenAI ou Ollama, via le registre uniquement.
