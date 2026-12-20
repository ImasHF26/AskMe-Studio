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

## 2. Organisation du code

- `backend/api-gateway/` : cœur applicatif NestJS, organisé en modules (auth, users, datasources, semantic-layer, copilot, conversation, llm, monitoring, history).
- `backend/services/` : `metadata-service`, `dashboard-service` et `datasource-service` sont actifs ; `ai-copilot-service`, `analytics-service`, `auth-service`, `narrative-service`, `query-executor-service` et `semantic-layer-service` sont des **squelettes** non déployés.
- `backend/libs/common/` : contrat de requête et générateur SQL partagés.
- `frontend/` : application Vue 3 + Vuetify + Pinia.

## 3. Dépendances principales

- **Backend** : `@nestjs/*`, `pg`, `ioredis`, `mongodb`, `bcryptjs`, `jsonwebtoken`, `class-validator`, `@nestjs/swagger` ; tests `jest`.
- **Frontend** : `vue`, `vue-router`, `pinia`, `vuetify`, `apexcharts`, `@vue-flow/core`, `vue-grid-layout`, `vue-i18n` (FR, EN, AR), `axios`.

## 4. Sécurité (état actuel)

- JWT HS256, jeton de rafraîchissement **à usage unique**, révocation à la déconnexion, 5 tentatives / 15 min.
- Mots de passe hachés avec `bcryptjs` ; identifiants des sources et clés API chiffrés en AES-256-GCM.
- Requêtes : garde SQL, conformité sémantique, SQL approuvé, `EXPLAIN`, transaction `READ ONLY`.

## 5. Intelligence artificielle (état actuel)

- Registre des fournisseurs et modèles (`src/llm/`), géré depuis l'administration ; bascule automatique sur quota.
- Ollama dans Docker : `sqlcoder:7b` et `bge-m3`.
- Recherche hybride : embeddings bge-m3 (1 024 dimensions) + vecteurs lexicaux (384 dimensions) dans PgVector.

## 6. Qualité

- 125 tests unitaires sur 126 ; évaluations Text-to-SQL 47/51 et 15/15 ; 71 vérifications de bout en bout ; CI GitHub Actions.
