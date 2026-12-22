# 06. Architecture de l'intelligence artificielle — AskMe Studio

## 1. Principe

**L'IA propose, la plateforme contrôle.** Les modèles servent à comprendre la question, proposer du SQL, rédiger une narration, enrichir la couche sémantique et représenter le sens des textes. Les décisions (validation, exécution, prévision) restent déterministes.

## 2. Registre des fournisseurs et modèles (`src/llm/`)

- Fournisseurs et modèles stockés en base (`app_llm_providers`, `app_llm_models`), amorcés depuis le `.env` au premier démarrage, puis gérés dans **Administration → Modèles IA**.
- Deux protocoles : **compatible OpenAI** (Groq, OpenRouter, ExperientialLabs, autres) et **Ollama natif** (local et ollama.com).
- Usages : `sql`, `narrative`, `semantic`, `embedding`, avec un modèle par défaut ★ par usage.
- Ordre d'essai : modèle choisi → défaut → autres par priorité. `ollama_local` passe en dernier pour le SQL (lent sans GPU).
- Résilience : sur 429, une nouvelle tentative si l'attente est courte ; sinon (429, 5xx, réseau) pause du fournisseur et bascule immédiate.
- Clés API chiffrées en AES-256-GCM, jamais renvoyées par l'API.
- Choix des modèles : `scripts/bench/models.bench.cjs` compare les modèles du registre par usage, sur quatre domaines synthétiques (commerce, hôpital, RH, université). Tester ensuite sur la vraie source : le banc ne voit pas les quotas des fournisseurs.

## 3. Modèles locaux (Ollama dans Docker)

| Modèle | Usage | Remarque |
|---|---|---|
| `sqlcoder:7b` | SQL (secours) | Plusieurs secondes à dizaines de secondes sans GPU |
| `bge-m3` | Embeddings (si aucun modèle en ligne n'est choisi) | 1 024 dimensions, multilingue, délai max 15 s par lot |

## 4. Recherche hybride

`score = 0,7 × cosinus(embedding) + 0,3 × cosinus(lexical)`, puis MMR. Repli lexical si le modèle est indisponible ; vecteurs NaN refusés ; recalcul automatique si le modèle change (`dense_model`).

## 5. Robustesse du Text-to-SQL

- Trois graphes d'étapes : `generate`, `llm_plan` (modèles × corrections) et `execute`. Moteur intégré par défaut, ou LangGraph.js (`ORCHESTRATOR=langgraph`), qui permet d'enregistrer chaque étape de `generate`.
- Boucle de correction sur erreur SQL, refus de la garde ou dimension demandée absente, limitée en nombre et en temps.
- Pas de vocabulaire métier dans ce contrôle : il s'appuie sur la couche sémantique de la source.
- Planificateur de secours adapté aux schémas en étoile (dimension calendrier, mots entiers).
- Origine de la réponse et confiance affichées.

## 6. Choix du graphique

`copilot/chart-advisor.ts` choisit le graphique sans LLM, d'après le résultat réel (dimensions, mesures, temps, nombre de catégories), puis la question : courbe pour le temps, barres pour comparer, parts seulement pour une mesure additive et positive, carte de chaleur au-delà de 7 séries, tableau sinon. Treemap, radar, entonnoir et jauge ne sont utilisés que s'ils sont demandés et si le résultat s'y prête (la jauge exige un pourcentage, un objectif ou une variation) ; l'écran (`frontend/src/lib/chart.ts`) applique les mêmes conditions.

## 7. En préparation

- **Cache sémantique** (`SemanticQueryCacheService`) : réutiliser le SQL d'une question dont l'embedding est très proche (similarité ≥ 0,92) d'une question déjà posée. Il est consulté en mode automatique, hors questions de suivi, quand les nombres et les valeurs filtrées sont identiques ; le SQL repris doit être approuvé et repasse la validation. Le SQL produit par un modèle y est ensuite enregistré.
