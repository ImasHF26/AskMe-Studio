# AskMe Studio System Architecture

> **État réel (mise à jour décembre 2026).** La plateforme fonctionne en **monolithe modulaire** : API Gateway NestJS + 3 services actifs (metadata, dashboard, datasource). Les services `auth`, `query-executor`, `analytics` et `narrative` décrits plus bas sont des squelettes non déployés. Les fournisseurs d'IA sont gérés par le **registre IA** (Groq, OpenRouter, Ollama local et cloud), Ollama tourne dans Docker (sqlcoder:7b, bge-m3), et la recherche est **hybride** (embeddings + lexical). La prévision existe (régression linéaire) ; la détection d'anomalies n'existe pas. Vue à jour : `ARCHITECTURE.md`.

## 1) High-Level Architecture

```mermaid
flowchart LR
    User[User] --> Frontend[Vue 3 / shadcn-vue]
    Frontend -->|REST + JWT| Gateway[NestJS API Gateway]

    subgraph GatewayModules[API Gateway modules]
        Auth[Authentication and authorization]
        Copilot[Text-to-SQL Copilot]
        Executor[Semantic validation and SQL execution]
        MonitoringAPI[Monitoring REST API]
        Monitoring[AIMonitoringService]
    end

    Gateway --> Auth
    Gateway --> Copilot
    Gateway --> MonitoringAPI
    Copilot --> Semantic[Semantic layer and retrieval]
    Copilot -->|Configured provider| LLM[Groq / OpenRouter / Ollama]
    Copilot --> Executor
    Executor --> Sources[Customer PostgreSQL / MongoDB]
    Executor --> Files[CSV / Excel sources]

    Copilot -->|Generation status, model and token usage| Monitoring
    Executor -->|Execution status and duration| Monitoring
    MonitoringAPI -->|Overview, analytics and history| Monitoring
    Monitoring -->|ai_monitoring_events| PlatformDB[(Platform PostgreSQL)]

    Semantic --> PlatformDB
    Semantic --> Vector[(PgVector)]
    Gateway --> Redis[(Redis: cache and conversation memory)]
```

## 2) Core Runtime Principles
- Read-only query execution on user data sources.
- Strict anti-hallucination: LLM context comes only from semantic layer + verified schema metadata + executed result rows.
- Semantic layer source of truth remains relational; PgVector is a retrieval index for business matching only.
- Lightweight local-first: services are containerized and tuned for 8GB RAM.
- No Kubernetes and no heavy distributed engines.

## 3) Main Runtime Flow
1. User signs in and receives JWT.
2. User adds datasource or uploads CSV/Excel.
3. Metadata service profiles schema and statistics.
4. Semantic layer service generates initial business model.
5. Semantic objects are indexed into PgVector for semantic retrieval.
6. User asks a question in natural language.
7. AI copilot retrieves candidate semantic objects and generates a constrained query plan.
8. Query executor validates, secures, executes, normalizes result.
9. Text-to-SQL generation and SQL execution emit separate monitoring trace events.
10. The monitoring API reads aggregates and trace history from `ai_monitoring_events`.
11. LLM narrative is optional and can use only validated executed rows.
12. Analytics service optionally runs anomaly/forecast logic.

## 4) AI Monitoring and Usage Accounting
- `GET /api/v1/monitoring/overview` returns question counts, success rate, latency, token totals, errors, and estimated cost.
- `GET /api/v1/monitoring/llm-analytics` aggregates requests by actual provider and model; internal SQL execution events are excluded.
- `GET /api/v1/monitoring/query-analytics` separates SQL generation, validation, execution, and failures.
- `GET /api/v1/monitoring/history` exposes generation and execution as distinct events for one question lifecycle.
- Text-to-SQL provider usage is taken from the provider response (`prompt_tokens`, `completion_tokens`, and `total_tokens` where supplied). Estimated cost is calculated only from available token counts.
- If an LLM provider omits usage details, the UI reports that usage as unavailable rather than presenting a misleading zero. Deterministic semantic planning and SQL execution are identified as internal work, not LLM usage.
- Monitoring events are persisted in the platform PostgreSQL `ai_monitoring_events` table.
- A ready PostgreSQL connection is required to persist events. If the overview reports `persistence: "memory"`, event recording is not active and monitoring data will not be retained.

## 5) Service Boundaries (Single Responsibility)
- `auth-service`: identity and authorization.
- `datasource-service`: connector lifecycle and credential management.
- `metadata-service`: schema introspection and dataset profiling.
- `semantic-layer-service`: business model entities and KPI definitions.
- `ai-copilot-service`: prompt orchestration and query generation.
- `query-executor-service`: secure execution and result normalization.
- `dashboard-service`: widget/layout persistence and retrieval.
- `analytics-service`: anomaly and forecasting jobs.
- `narrative-service`: natural language explanations and recommendations.

## 6) Microservice Communication
- External client -> API Gateway via HTTPS REST.
- API Gateway -> services via private HTTP REST.
- Event-driven optional hooks (future): Redis pub/sub for async notifications.

## 7) Resource Targets (Local Dev)
- Frontend: 300MB to 500MB
- API Gateway: 200MB
- Average microservice: 150MB to 250MB each
- PostgreSQL + MongoDB + Redis combined: 1.5GB to 2.5GB
- Total target: under 7GB with conservative limits

## 8) V1 Out-of-Scope
- Oracle and SQL Server connectors
- Kubernetes deployment
- Spark/Flink data processing clusters
