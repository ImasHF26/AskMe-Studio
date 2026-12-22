# 07. Architecture des données — AskMe Studio

## 1. Base applicative (PostgreSQL 16 + PgVector)

Les tables sont créées au démarrage (`CREATE TABLE IF NOT EXISTS`).

| Domaine | Tables |
|---|---|
| Comptes | `app_users` (rôle Admin / Analyst / Viewer, `is_active`, `tokens_valid_after`), `app_refresh_tokens` |
| Sources | `app_datasources` (identifiants chiffrés), `app_file_imports` (historique des imports) |
| Couche sémantique | `app_semantic_tables`, `app_semantic_columns`, `app_semantic_kpis`, `app_semantic_synonyms`, `app_semantic_relationships` |
| Recherche | `app_semantic_search_entries` : `embedding` (lexical, 384 dimensions), `dense_embedding` (dimension du modèle choisi, 1 024 pour bge-m3), `dense_model` |
| Copilote | `app_chat_sessions`, `app_query_history`, `app_approved_queries` |
| Dashboards | `app_dashboards`, `app_dashboard_widgets` |
| IA | `app_llm_providers`, `app_llm_models`, `ai_monitoring_events` |
| Points de sauvegarde (facultatif) | schéma `langgraph`, si `ORCHESTRATOR=langgraph` et `PIPELINE_CHECKPOINTS=postgres` |
| Cache sémantique | `app_semantic_query_cache` (question, SQL, vecteur, modèle d'embedding) |

## 2. Autres stockages

- **Base `askme_files`** (même serveur PostgreSQL, `FILES_DB_NAME`) : tables issues des fichiers importés, avec un schéma et un compte lecteur par source.
- **Redis** : mémoire courte des conversations.
- **MongoDB** : source de démonstration ; collection `query_history`, historique détaillé de chaque question générée : SQL, modèle, tokens, coût estimé, statut (variable `MONGODB_URL`).

## 3. Sources de l'entreprise

| Type | Accès |
|---|---|
| PostgreSQL et variantes, MySQL, MariaDB, SQL Server, Oracle, ClickHouse, Snowflake, BigQuery | Interrogation directe |
| CSV, XLSX | Import dans `askme_files`, puis interrogation |
| MongoDB | Profilage seulement |

Snowflake, BigQuery et les variantes cloud de PostgreSQL n'ont pas été testés sur un vrai service.

Les sources ne sont **jamais modifiées** : accès en lecture seule, idéalement avec un compte limité à la lecture ([guides par moteur](../connecteurs/)).

## 4. Sécurité des données

- Points de sauvegarde : ni identifiants de source, ni clés API, ni lignes de résultat.
- Mots de passe : `bcryptjs` (coût 12).
- Identifiants des sources et clés API : AES-256-GCM (`DATASOURCE_SECRET`).
- Colonnes sensibles masquées avant la narration ; pas d'échantillons de données personnelles envoyés à l'enrichissement IA.
