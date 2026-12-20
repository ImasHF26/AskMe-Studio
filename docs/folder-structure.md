# Full Folder Structure Blueprint

> **État réel (mise à jour décembre 2026).** Ceci est le plan d'arborescence cible. Dans le dépôt actuel, l'essentiel du backend est dans `backend/api-gateway/src/` (modules `auth`, `users`, `datasources`, `semantic-layer`, `copilot`, `conversation`, `llm`, `monitoring`, `history`), et le frontend est dans `frontend/src/` (`app/`, `views/`, `components/`, `stores/`, `services/`, `types/`). Arborescence réelle : section 3 de `ARCHITECTURE.md`.

```txt
askme-studio/
  README.md
  docker-compose.yml
  .env.example

  frontend/
    package.json
    vite.config.ts
    src/
      app/
      components/
      views/
      stores/
      services/
      types/
      utils/

  backend/
    api-gateway/
      src/
      Dockerfile
    services/
      auth-service/
      datasource-service/
      metadata-service/
      semantic-layer-service/
      ai-copilot-service/
      query-executor-service/
      dashboard-service/
      analytics-service/
      narrative-service/
    libs/
      common/

  docs/
    system-architecture.md
    frontend-architecture.md
    backend-architecture.md
    semantic-layer.md
    api-design.md
    prompt-engineering.md
    ux-wireframes.md
    security-architecture.md
    deployment-architecture.md
    folder-structure.md
    database-schema.sql
```
