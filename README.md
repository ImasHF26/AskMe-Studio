# AskMe Studio

AskMe Studio is an AI-augmented Business Intelligence copilot that combines:
- conversational analytics
- secure query execution
- semantic modeling
- dashboard generation
- narrative insights

It is designed for lightweight local development and PFE demonstration on an 8GB RAM laptop.

## Product Scope (V1)
- Data sources: PostgreSQL, MongoDB, CSV, Excel
- Frontend: Vue 3, Vuetify, Pinia, Vue Router, ApexCharts, Vue Grid Layout, Axios
- Backend: NestJS microservices + REST APIs
- Core data stores: PostgreSQL, MongoDB, Redis
- AI providers: Groq, OpenRouter, Ollama (optional local)
- DevOps: Docker + Docker Compose (no Kubernetes)

## System Architecture
```mermaid
flowchart LR
    User[User] --> Frontend[Vue 3 / Vuetify frontend]
    Frontend -->|REST + JWT| Gateway[NestJS API Gateway]
    Gateway --> Copilot[AI Copilot and Text-to-SQL]
    Copilot --> Semantic[Semantic layer and retrieval]
    Copilot --> LLM[Groq / OpenRouter / Ollama]
    Copilot --> Executor[Secure query execution]
    Executor --> Sources[PostgreSQL / MongoDB / CSV / Excel]
    Gateway -->|Monitoring routes| MonitoringAPI[Monitoring API]
    Copilot -->|Generation usage and status| Monitor[AIMonitoringService]
    Executor -->|Execution status and duration| Monitor
    MonitoringAPI --> Monitor
    Monitor -->|ai_monitoring_events| PlatformDB
    Gateway --> Redis[(Redis)]
```

## Core Capabilities
- JWT authentication + RBAC (`Admin`, `Analyst`, `Viewer`)
- Datasource onboarding and testing
- Automated schema profiling + semantic layer generation
- Text-to-SQL and Text-to-MongoQuery with anti-hallucination guardrails
- Secure read-only execution with automatic `LIMIT`, timeout, and validation
- Visualization and dashboard widget generation
- Multi-dimension bar/line comparisons and year → quarter → month chart drill-down/roll-up when those fields are returned by the query
- Narrative BI summaries and anomaly signals
- AI monitoring for question counts, execution reliability, LLM provider/model usage, token totals, estimated cost, and trace history

## MVP Checklist
- JWT Authentication
- PostgreSQL connection
- MongoDB connection
- CSV/Excel upload
- Dataset analysis
- Semantic layer generation
- Text-to-SQL/Text-to-Query
- Secure query execution
- Result visualization
- Dashboard builder
- Widget saving
- Narrative BI
- Query history

## Repository Structure
```txt
.
├── backend
│   ├── api-gateway
│   ├── libs/common
│   └── services
│       ├── auth-service
│       ├── datasource-service
│       ├── metadata-service
│       ├── semantic-layer-service
│       ├── ai-copilot-service
│       ├── query-executor-service
│       ├── dashboard-service
│       ├── analytics-service
│       └── narrative-service
├── docker-compose.yml
├── frontend
├── package.json
├── pnpm-workspace.yaml
├── README.md
└── docs
    ├── api-design.md
    ├── backend-architecture.md
    ├── database-schema.sql
    ├── deployment-architecture.md
    ├── folder-structure.md
    ├── frontend-architecture.md
    ├── prompt-engineering.md
    ├── security-architecture.md
    ├── semantic-layer.md
    ├── system-architecture.md
    └── ux-wireframes.md
```

## Local Run
1. Copy env files for services (template values described in `docs/deployment-architecture.md`).
2. Install dependencies:
```bash
pnpm install
```
3. Start PostgreSQL before the local API. Set `POSTGRES_URL` in the root `.env` to the VM's reachable address and the PostgreSQL port published by Docker, with matching database credentials. For example, `postgres://askme:askme@127.0.0.2:5432/askme`:
```bash
docker compose up -d postgres
```
4. Start local monorepo in development mode:
```bash
pnpm dev
```
5. Or run the full Docker stack, which connects the API directly to the Compose PostgreSQL service:
```bash
docker compose up -d
```
When both services run in Docker Compose, the API should use the Compose hostname `postgres` and container port `5432` instead. The API Gateway loads the root `.env` for local development and does not start without a working PostgreSQL connection.
6. Open app:
- Frontend: `http://localhost:15173`
- API Gateway: `http://localhost:8080`

## Authentication Flow
- Register: `POST /api/v1/auth/register`
- Login: `POST /api/v1/auth/login`
- Current user: `GET /api/v1/auth/me`
- Protected endpoints (`datasources`, `copilot`, `history`, `monitoring`) require `Authorization: Bearer <token>`.
- Datasource connectivity test: `POST /api/v1/datasources/test`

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
