# 02. Architecture globale — AskMe Studio

## 1. Vue d'ensemble

L'architecture suit trois niveaux :

1. **Présentation** : frontend Vue 3 + shadcn-vue (chat IA, sources, couche sémantique, dashboards, administration). Les appels API passent par le proxy Vite vers la gateway.
2. **Application** : API Gateway NestJS (authentification, rôles, Text-to-SQL, couche sémantique, registre IA, monitoring), complétée par trois services : `metadata-service`, `dashboard-service`, `datasource-service`.
3. **Données et IA** :
   - PostgreSQL 16 + PgVector (base applicative et vecteurs) ;
   - Redis (mémoire courte des conversations) ;
   - MongoDB (source de démonstration et, en préparation, historique détaillé) ;
   - Ollama (modèles locaux) et fournisseurs cloud (Groq, OpenRouter, Ollama Cloud, ou toute API compatible OpenAI ajoutée par l'Admin).

```mermaid
flowchart LR
    U[Navigateur] --> F[Frontend Vue 3]
    F -->|REST + JWT| G[API Gateway NestJS]
    G --> PG[(PostgreSQL + PgVector)]
    G --> R[(Redis)]
    G --> S[metadata / dashboard / datasource]
    G -->|lecture seule| SRC[(Sources de l'entreprise)]
    G --> REG{{Registre IA}}
    REG --> OL[Ollama local]
    REG --> CL[Fournisseurs cloud]
```

## 2. Principe directeur

**L'IA propose, la plateforme contrôle** : le modèle ne fait que proposer du SQL ; la couche sémantique, la garde SQL et l'exécution en lecture seule décident.

## 3. Pour aller plus loin

- Vue détaillée : [`ARCHITECTURE.md`](../../ARCHITECTURE.md)
- Schéma interactif : [`docs/architecture-askme-studio.html`](../architecture-askme-studio.html)
