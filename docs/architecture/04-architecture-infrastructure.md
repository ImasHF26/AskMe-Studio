# 04. Architecture infrastructure et déploiement — AskMe Studio

## 1. Exécution

Toute la plateforme se lance avec Docker Compose : `docker compose up -d`. Une version légère existe : `docker-compose.lite.yml` (Ollama via `--profile ollama`).

## 2. Services

| Service | Port hôte → conteneur | Rôle |
|---|---|---|
| `frontend` | 15173 → 5173 | Interface ; proxy Vite vers `api-gateway` (accès possible depuis l'hôte d'une VM) |
| `api-gateway` | 8080 → 8080 | Cœur applicatif ; démarre quand PostgreSQL et Ollama sont prêts |
| `metadata-service` | interne | Profilage des sources |
| `dashboard-service` | interne | Dashboards et widgets |
| `datasource-service` | interne | Test de connexion |
| `postgres` | 15432 → 5432 | `pgvector/pgvector:pg16` |
| `redis` | 63179 | Mémoire de conversation |
| `mongodb` | 17017 → 27017 | Source de démonstration ; historique détaillé en préparation |
| `ollama` | 11435 → 11434 | Modèles locaux, volume `ollama-data`, limite 8 Go |
| `ollama-init` | — | Télécharge `bge-m3` et `sqlcoder:7b` au lancement |

## 3. Ressources

- Version complète : 12 à 14 Go de RAM (dont environ 6 Go pour les modèles locaux).
- Premier lancement : environ 5,5 Go de modèles à télécharger (`docker compose logs -f ollama-init`).

## 4. Sécurité de l'infrastructure

- Réseau Docker interne `askme-net`.
- Secrets dans le fichier `.env`, jamais versionné ni diffusé.
- En production : secrets faibles refusés au démarrage, Swagger désactivé, CORS limité aux origines déclarées.
