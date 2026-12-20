# Deployment Architecture (Docker Compose)

## 1) Containers (état réel, décembre 2026)
- `frontend` (15173 → 5173), avec proxy Vite vers `api-gateway`
- `api-gateway` (8080)
- `metadata-service`, `dashboard-service`, `datasource-service` (internes)
- `postgres` (image `pgvector/pgvector:pg16`, 15432 → 5432)
- `mongodb` (17017 → 27017)
- `redis` (63179)
- `ollama` (11435 → 11434, volume `ollama-data`, limite 8 Go) et `ollama-init` (télécharge `bge-m3` et `sqlcoder:7b` au lancement)

Les services `auth-service`, `semantic-layer-service`, `ai-copilot-service`, `query-executor-service`, `analytics-service` et `narrative-service` restent dans le dépôt mais ne sont pas lancés : leurs fonctions sont dans l'API Gateway.

## 2) Runtime Topology
- All application containers on a private compose network (`askme-net`).
- API gateway is the only backend entrypoint used by the frontend.
- The gateway waits for `postgres` and `ollama` to be healthy, but not for the end of the model download: until the models are there, it uses the cloud providers and lexical search.
- Host-exposed ports for local access: frontend `15173`, API gateway `8080`, PostgreSQL `15432`, MongoDB `17017`, Redis `63179`, Ollama `11435`.

## 3) Environment Variables
Global examples (full list in `.env.example`):
- `NODE_ENV=development`
- `JWT_SECRET=<strong-random-secret>` and `DATASOURCE_SECRET=<strong-random-secret>`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` (initial Admin account)
- `POSTGRES_URL=postgresql://askme:askme@postgres:5432/askme`
- `MONGODB_URL=mongodb://mongodb:27017/askme`
- `REDIS_URL=redis://redis:63179`
- `TEXT_TO_SQL_PROVIDER=auto`
- `OLLAMA_LOCAL_SQL_MODEL=sqlcoder:7b`, `OLLAMA_LOCAL_EMBEDDING=bge-m3` (inside Docker the Ollama URL is forced to `http://ollama:11434`)
- `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OLLAMA_BASE_CLOUD_API` (only used to seed the AI registry on first start)
- `QUERY_TIMEOUT_MS=30000`
- `QUERY_MAX_ROWS=500`

## 4) Resource Configuration
Full stack: 12 to 14 GB of RAM (about 6 GB for the local models). Recommended Docker limits for local machine:
- app services: `256m` to `512m` each
- postgres: `768m`
- mongodb: `768m`
- redis: `256m`
- ollama: `8G`

## 5) Security in Deployment
- Use service-specific `.env` files.
- Keep datasource credentials encrypted at rest.
- Mount no host path with secrets in plaintext.
- Terminate TLS in reverse proxy for production.

## 6) Scale Path (Post-MVP)
- Horizontal replica for query executor and ai-copilot services.
- Add worker queues for analytics/narrative async jobs.
- Split metadata heavy tasks to scheduled background processors.
