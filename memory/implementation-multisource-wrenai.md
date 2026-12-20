---
name: implementation-multisource-wrenai
description: État réel du support multi-sources (plan optionCSV_XLSX.md) au 20/12/2026 — lot 1 (CSV/XLSX) livré, lot 0 en brouillon
metadata:
  type: project
---

État au 20/12/2026 :

- **Lot 1 (CSV / XLSX)** : livré selon le plan §9, sauf SQLite et MongoDB (lot 6).
  - Code : `backend/api-gateway/src/datasources/file-import/`. La branche « source importée » est dans `DatasourceManagerService.resolveDatasourceContext`.
  - Isolation : base `askme_files`, créée au premier import, avec un schéma `f_<id>` et un compte `f_<id>_reader` par source.
  - Routes : `POST /datasources/files`, `POST /datasources/:id/files`, `GET /datasources/:id/imports`. `POST /datasources` refuse toujours `csv` et `excel`.
  - Tests : `test/file-import.spec.ts` (12 tests) et `scripts/e2e/files.e2e.mjs` (33/33 le 20/12).
  - L'interface (dépôt du fichier, rapport d'import) n'a **pas** été testée dans un navigateur : Chrome n'est pas installé pour Playwright dans la VM.
- **Lot 0 (socle)** : brouillon. `backend/libs/connectors` ne contient que `src/dialect/render.ts`, qui refuse tout moteur autre que PostgreSQL. `catalog.ts`, l'interface `SqlConnector` et `postgres.connector.ts` n'existent **pas** encore.
- **Règles à respecter** :
  - ne jamais remplacer un fichier entier par un extrait ;
  - vérifier `tsc` et Jest avant de passer à la suite ;
  - faire un commit avant chaque lot.
- **Environnement** : le dossier `/media/sf_…` est un partage VirtualBox. `pnpm install` y échoue (liens symboliques interdits) et `sed -i` aussi. Compiler et tester dans une copie hors du partage.
- L'adresse `127.0.0.2` (frontend, CORS, metadata-service) est voulue : l'application est lancée depuis la machine hôte vers une VM Docker. La garder.

[[optionCSV_XLSX.md]]
