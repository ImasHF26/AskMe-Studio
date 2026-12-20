# 06. Architecture de l'intelligence artificielle — AskMe Studio

## 1. Principe

**L'IA propose, la plateforme contrôle.** Les modèles servent à comprendre la question, proposer du SQL, rédiger une narration, enrichir la couche sémantique et représenter le sens des textes. Les décisions (validation, exécution, prévision) restent déterministes.

## 2. Registre des fournisseurs et modèles (`src/llm/`)

- Fournisseurs et modèles stockés en base (`app_llm_providers`, `app_llm_models`), amorcés depuis le `.env` au premier démarrage, puis gérés dans **Administration → Modèles IA**.
- Deux protocoles : **compatible OpenAI** (Groq, OpenRouter, autres) et **Ollama natif** (local et ollama.com).
- Usages : `sql`, `narrative`, `semantic`, `embedding`, avec un modèle par défaut ★ par usage.
- Ordre d'essai : modèle choisi → défaut → autres par priorité. Dans la v2.2, `ollama_local` passe en dernier pour le SQL (lent sans GPU).
- Résilience : sur 429, une nouvelle tentative si l'attente est courte ; sinon (429, 5xx, réseau) pause du fournisseur et bascule immédiate.
- Clés API chiffrées en AES-256-GCM, jamais renvoyées par l'API.

## 3. Modèles locaux (Ollama dans Docker)

| Modèle | Usage | Remarque |
|---|---|---|
| `sqlcoder:7b` | SQL (secours) | Plusieurs secondes à dizaines de secondes sans GPU |
| `bge-m3` | Embeddings | 1 024 dimensions, multilingue, délai max 15 s par lot |

## 4. Recherche hybride

`score = 0,7 × cosinus(embedding) + 0,3 × cosinus(lexical)`, puis MMR. Repli lexical si le modèle est indisponible ; vecteurs NaN refusés ; recalcul automatique si le modèle change (`dense_model`).

## 5. Robustesse du Text-to-SQL

- Boucle de correction sur erreur SQL ou refus de la garde.
- Planificateur de secours adapté aux schémas en étoile (dimension calendrier, mots entiers).
- Origine de la réponse et confiance affichées.

## 6. En préparation (v2.2)

- **Cache sémantique** (`SemanticQueryCacheService`) : réutiliser le SQL d'une question dont l'embedding est très proche (similarité ≥ 0,92) d'une question déjà posée. Le service est déclaré mais pas encore appelé.
