# 07. Architecture des données — AskMe Studio

## 1. Base applicative (PostgreSQL 16 + PgVector)

Les tables sont créées au démarrage (`CREATE TABLE IF NOT EXISTS`).

| Domaine | Tables |
|---|---|
| Comptes | `app_users` (rôle Admin / Analyst / Viewer, `is_active`, `tokens_valid_after`), `app_refresh_tokens` |
| Sources | `app_datasources` (identifiants chiffrés) |
| Couche sémantique | `app_semantic_tables`, `app_semantic_columns`, `app_semantic_kpis`, `app_semantic_synonyms`, `app_semantic_relationships` |
| Recherche | `app_semantic_search_entries` : `embedding` (lexical, 384 dimensions), `dense_embedding` (bge-m3, 1 024 dimensions), `dense_model` |
| Copilote | `app_chat_sessions`, `app_query_history`, `app_approved_queries` |
| Dashboards | `app_dashboards`, `app_dashboard_widgets` |
| IA | `app_llm_providers`, `app_llm_models`, `ai_monitoring_events` |
| En préparation | `app_semantic_query_cache` (vecteur 1 024 dimensions) |

## 2. Autres stockages

- **Redis** : mémoire courte des conversations.
- **MongoDB** : source de démonstration ; collection `query_history` prévue pour l'historique détaillé (service en préparation, variable `MONGODB_URL`).

## 3. Sources de l'entreprise

PostgreSQL, MongoDB, CSV et Excel. Elles ne sont **jamais modifiées** : accès en lecture seule, idéalement avec un compte PostgreSQL limité à la lecture.

## 4. Sécurité des données

- Mots de passe : `bcryptjs` (coût 12).
- Identifiants des sources et clés API : AES-256-GCM (`DATASOURCE_SECRET`).
- Colonnes sensibles masquées avant la narration ; pas d'échantillons de données personnelles envoyés à l'enrichissement IA.
