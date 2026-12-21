# 02. Architecture globale — AskMe Studio

## 1. Vue d'ensemble

L'architecture suit trois niveaux :

1. **Présentation** : frontend Vue 3 + shadcn-vue (chat IA, sources, couche sémantique, dashboards, administration). Les appels API passent par le proxy Vite vers la gateway.
2. **Application** : API Gateway NestJS (authentification, rôles, pipeline Text-to-SQL en graphes d'étapes, connecteurs, couche sémantique, registre IA, monitoring), complétée par trois services : `metadata-service`, `dashboard-service`, `datasource-service`.
3. **Données et IA** :
   - PostgreSQL 16 + PgVector (base applicative, vecteurs et fichiers importés) ;
   - Redis (mémoire courte des conversations) ;
   - MongoDB (source de démonstration et, en préparation, historique détaillé) ;
   - Ollama (modèles locaux) et fournisseurs cloud (Groq, OpenRouter, ExperientialLabs, Ollama Cloud, ou toute API compatible OpenAI ajoutée par l'Admin) ;
   - sources de l'entreprise : bases SQL, entrepôts et fichiers CSV / XLSX.

```mermaid
flowchart LR
    U[Navigateur] --> F[Frontend Vue 3]
    F -->|REST + SSE, JWT| G[API Gateway NestJS]
    G --> PG[(PostgreSQL + PgVector)]
    G --> R[(Redis)]
    G --> S[metadata / dashboard / datasource]
    G -->|connecteurs, lecture seule| SRC[(Sources de l'entreprise)]
    G --> REG{{Registre IA}}
    REG --> OL[Ollama local]
    REG --> CL[Fournisseurs cloud]
```

## 2. Principe directeur

**L'IA propose, la plateforme contrôle** : le modèle ne fait que proposer du SQL ; la couche sémantique, la garde SQL et l'exécution en lecture seule décident.

## 3. Choix de la V3

- **Un pipeline explicite** : trois graphes d'étapes remplacent un enchaînement implicite ; chaque étape est mesurée et affichée.
- **Un seul SQL, plusieurs moteurs** : le modèle écrit un sous-ensemble proche de PostgreSQL, contrôlé puis traduit pour chaque source.
- **LangGraph facultatif** : le moteur intégré reste le défaut, car il est plus rapide pour les mêmes résultats.

## 4. Pour aller plus loin

- Vue détaillée : [`ARCHITECTURE.md`](../../ARCHITECTURE.md)
- Plan et mesures de la V3 : [`docs/planV3.md`](../planV3.md)
- Schémas techniques (métadonnées, vecteurs, pipeline) : [`ARCHITECTURE.md` §7](../../ARCHITECTURE.md#7-couche-sémantique-et-recherche-hybride)
