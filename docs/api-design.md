# API Design (Gateway Surface)

> **État réel (mise à jour décembre 2026).** Routes ajoutées ou précisées depuis : `POST /auth/logout` ; `GET/POST /users`, `PATCH/DELETE /users/:id`, `POST /users/:id/reset-password` (Admin) ; `GET/POST/DELETE /copilot/sessions` ; `GET /copilot/providers` ; `GET /llm/models` et, pour l'Admin, `/llm/admin/providers` (CRUD, `/:id/test`, `/:id/remote-models`) et `/llm/admin/models` (CRUD, `/:id/default`) ; `/monitoring/*` réservé aux Admin. Les routes `analytics/*` décrites plus bas ne sont pas implémentées comme service séparé (la prévision est intégrée au copilote). Liste complète et exacte : Swagger (`/api/docs`).

Base path: `/api/v1`

## 1) Auth
- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`

## 2) Datasources
- `GET /datasources`
- `POST /datasources`
- `POST /datasources/:id/test`
- `POST /datasources/:id/refresh-metadata`
- `DELETE /datasources/:id`

## 3) Dataset Explorer
- `GET /datasets/:datasourceId/tables`
- `GET /datasets/:datasourceId/tables/:tableName/columns`
- `GET /datasets/:datasourceId/tables/:tableName/profile`
- `GET /datasets/:datasourceId/tables/:tableName/preview`

## 4) Semantic Layer
- `GET /semantic/:datasourceId`
- `POST /semantic/:datasourceId/generate`
- `PUT /semantic/:datasourceId/tables/:tableId`
- `PUT /semantic/:datasourceId/columns/:columnId`
- `POST /semantic/:datasourceId/kpis`
- `POST /semantic/:datasourceId/synonyms`

## 5) Copilot + Query Playground
- `GET /copilot/providers` (authenticated; returns configured public model IDs for Text-to-SQL, semantic modeling, and narration)
- `POST /copilot/query/generate`
- `POST /copilot/query/validate`
- `POST /copilot/query/execute`
- `POST /copilot/chart/recommend`
- `POST /copilot/narrative/generate`

## 6) AI Monitoring and Feedback
- `GET /monitoring/feedback` returns the positive/negative rating counts and satisfaction rate for the requested period.
- `POST /monitoring/feedback` accepts `{ "traceId": "...", "score": 1 }` for helpful or `{ "traceId": "...", "score": -1 }` for not helpful. A rating is scoped to the authenticated user's Text-to-SQL trace.

## 7) Dashboards
- `GET /dashboards`
- `POST /dashboards`
- `GET /dashboards/:id`
- `PUT /dashboards/:id`
- `DELETE /dashboards/:id`
- `POST /dashboards/:id/widgets`
- `PUT /dashboards/:id/widgets/:widgetId`
- `DELETE /dashboards/:id/widgets/:widgetId`

## 8) Analytics
- `POST /analytics/anomalies/detect`
- `POST /analytics/forecast`

## 9) Standard Response Envelope
```json
{
  "success": true,
  "data": {},
  "error": null,
  "meta": {
    "requestId": "req_123",
    "timestamp": "2026-06-01T10:00:00Z"
  }
}
```

## 10) Role Access Matrix
- `Admin`: full access
- `Analyst`: all except user/role management
- `Viewer`: read dashboards, run approved saved queries
