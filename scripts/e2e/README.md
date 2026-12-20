# Tests de bout en bout (sécurité)

Ces scripts vérifient, contre une gateway **réellement démarrée** et une vraie base PostgreSQL :
authentification (409, rotation et révocation des refresh tokens, limitation des tentatives, guard global),
monitoring réservé aux Admin, refus de la base de la plateforme et des services internes comme sources,
exécution du seul SQL généré par AskMe, blocage de `"pg_sleep"(…)`, widgets de dashboard.

## Préparation
1. Créer la base de test : `CREATE DATABASE ventes;` puis `psql -d ventes -f scripts/e2e/seed-ventes.sql`.
2. Démarrer la gateway avec `TEXT_TO_SQL_PROVIDER=static` et `ADMIN_EMAILS=admin@askme.test`
   (le scénario crée ce compte), ainsi que `metadata-service` (et `dashboard-service` pour le second script).

## Lancement
```bash
node scripts/e2e/security.e2e.mjs      # 21 vérifications
node scripts/e2e/dashboards.e2e.mjs    # 5 vérifications
ADMIN_PASSWORD=<mot de passe du compte Admin> node scripts/e2e/users.e2e.mjs   # 17 vérifications
node scripts/e2e/sessions.e2e.mjs      # 3 vérifications (historique par utilisateur)
node scripts/e2e/llm.e2e.mjs           # 25 vérifications (registre IA, liste déroulante, quota, embeddings)
```
Variables optionnelles : `ASKME_API_URL` (défaut `http://127.0.0.1:8080/api/v1`),
`E2E_DB_HOST` / `E2E_DB_PORT` (hôte de la base `ventes` vu par la gateway ; `host.docker.internal` en Docker).

## Scénario « Modèles IA » (llm.e2e.mjs)
Aucun modèle à télécharger : `node scripts/e2e/fake-llm-server.mjs` imite Ollama (`/api/tags`, `/api/chat`,
`/api/embed`, vecteurs 1024 dimensions comme bge-m3) et une API compatible OpenAI, plus un fournisseur saturé (429).
Démarrer la gateway sur une base **neuve** (le registre s'amorce au premier démarrage) avec
`OLLAMA_LOCAL_BASE_URL=http://127.0.0.1:11999`, `OLLAMA_LOCAL_SQL_MODEL=sqlcoder:7b`, `OLLAMA_LOCAL_EMBEDDING=bge-m3`,
`ADMIN_EMAIL` / `ADMIN_PASSWORD`, puis :
`ADMIN_PASSWORD=… E2E_PSQL="psql -d <base>" node scripts/e2e/llm.e2e.mjs` (`E2E_PSQL` est facultatif : il ajoute les
vérifications en base — clé chiffrée, vecteurs 1024 dimensions).
Hors Docker, la gateway lit aussi le `.env` racine : déclarez explicitement les variables du test pour qu'il ne s'en mêle pas.

## Scénario « Fichiers CSV / XLSX » (files.e2e.mjs)
Vérifie l'import de bout en bout (optionCSV_XLSX.md §12.3) : rapport et types, vraies tables dans l'explorateur,
total par région égal à celui du fichier, `INSERT` refusé (API et compte lecteur), isolation entre utilisateurs
et entre sources, refus de `type: 'csv'` sur `POST /datasources`, faux `.xlsx` et `.xls` refusés, XLSX multi-feuilles
(formules, dates, feuille vide), nouvelle version du fichier, historique, suppression du schéma et du compte lecteur.
Il exécute du SQL en superutilisateur dans la base des fichiers pour contrôler les droits :
```bash
E2E_PSQL="docker exec -i <conteneur postgres> psql -U askme -d askme_files" node scripts/e2e/files.e2e.mjs   # 33 vérifications
```
Dernier résultat (20/12/2026) : **33/33**, gateway hors Docker sur une base neuve (`FILES_DB_NAME=askme_files_e2e`).

## Derniers résultats (14/12/2026)

Sécurité 21/21 · utilisateurs 17/17 · dashboards 5/5 · conversations 3/3 · modèles IA 25/25, soit **71/71 vérifications**.
Les ajouts de la version 2.2 (cache sémantique, historique MongoDB) ne sont pas encore couverts : ils ne sont pas branchés.
