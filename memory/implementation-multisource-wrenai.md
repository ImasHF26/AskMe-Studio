---
name: implementation-multisource-wrenai
description: État réel du support multi-sources (plan optionCSV_XLSX.md) au 20/12/2026 — lot 0 en brouillon, lot 1 à refaire
metadata:
  type: project
---

État au 20/12/2026, après la remise en état du projet :

- **Lot 0 (socle)** : brouillon seulement. `backend/libs/connectors` contient le catalogue des moteurs (`catalog.ts`) et l'interface `SqlConnector`. Elle n'est **pas** branchée dans la gateway. `renderSql` refuse tout moteur autre que PostgreSQL : `node-sql-parser.sqlify` ne traduit pas le sens (guillemets doubles lus comme des chaînes par MySQL, `LIMIT` refusé par T-SQL). Un rendu maison est à écrire (plan §6). `postgres.connector.ts` est un squelette non utilisé.
- **Lot 1 (CSV / XLSX)** : **à refaire**. La première tentative a été retirée : elle écrivait dans la base de la plateforme, n'avait pas de compte lecteur, mettait toutes les colonnes en texte et ne lisait jamais le fichier (multer sans dossier). Suivre le plan §9 : base `askme_files`, un schéma et un compte lecteur par source, contexte construit côté serveur dans `resolveDatasourceContext`.
- **Règles à respecter** :
  - ne jamais remplacer un fichier entier par un extrait ;
  - vérifier `tsc` et Jest avant de passer à la suite ;
  - faire un commit avant chaque lot (le dernier commit date du 07/12).
- L'adresse `127.0.0.2` (frontend, CORS, metadata-service) est voulue : l'application est lancée depuis la machine hôte vers une VM Docker. La garder.

[[optionCSV_XLSX.md]]
