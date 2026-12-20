# 10. Glossaire technique — AskMe Studio

- **API Gateway** : point d'entrée unique du backend (NestJS) ; gère l'authentification, les rôles et l'orchestration.
- **Text-to-SQL** : traduction d'une question en langage naturel en requête SQL.
- **Couche sémantique** : description métier des données (tables, colonnes, KPI, synonymes, relations) qui encadre l'IA.
- **Garde SQL** : contrôle qui n'autorise que des requêtes de lecture sûres.
- **SQL approuvé** : requête générée par AskMe pour un utilisateur et une source ; seule exécutable par un Analyst.
- **Registre IA** : fournisseurs et modèles d'IA gérés en base et depuis l'administration.
- **Bascule (fallback)** : passage automatique à un autre fournisseur en cas de quota ou de panne.
- **Embedding** : vecteur numérique représentant le sens d'un texte (ici bge-m3, 1 024 dimensions).
- **Recherche hybride** : combinaison d'un score par le sens (embeddings) et par les mots (lexical).
- **MMR** : reclassement qui évite des résultats redondants.
- **PgVector** : extension PostgreSQL pour stocker et comparer des vecteurs.
- **Ollama** : outil d'exécution locale de modèles d'IA.
- **RAG** : génération augmentée par la recherche (contexte fourni au modèle).
- **JWT** : jeton signé d'authentification ; ici, rafraîchissement à usage unique.
- **SSRF** : attaque consistant à faire appeler un système interne par le serveur ; bloquée par la politique d'hôtes.
- **Tokens** : unités de texte traitées par les modèles de langage.
- **Observabilité** : mesure de l'état d'un système par ses journaux, métriques et traces.
