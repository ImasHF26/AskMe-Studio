# 05. Flux d'une requête utilisateur — AskMe Studio

Exemple : *« Évolution du chiffre d'affaires par année et prévision 2026 »*. Entre parenthèses : l'étape du graphe (`copilot/pipeline/`).

1. **Saisie** dans `AIChatPanel.vue`, avec le modèle choisi dans la liste déroulante (ou « Auto »).
2. **Envoi** : `POST /api/v1/copilot/query/generate/stream`, authentifié par JWT. Le modèle choisi est validé par le serveur. Chaque étape terminée est envoyée à l'interface, qui l'affiche en direct.
3. **Contexte** (`context`) : `ConversationContextResolver` résout les relances (« et par pays ? »).
4. **Intention et périmètre** (`classify`, puis `retrieve`) : comparaison par mots entiers ; une question hors périmètre reçoit un refus expliqué.
5. **Recherche hybride** (`retrieve`) : embeddings + score lexical, puis MMR → tables, colonnes et KPI pertinents.
6. **Génération** (`plan`, graphe `llm_plan`) : le registre IA appelle le modèle choisi, puis le modèle par défaut, puis les autres par priorité. Un fournisseur en quota (429) est mis en pause.
7. **Contrôles** : garde SQL → conformité sémantique → dimensions demandées présentes → validation à blanc sur la source. En cas d'erreur, correction par le modèle (`TEXT_TO_SQL_MAX_REPAIRS`), dans la limite de `TEXT_TO_SQL_BUDGET_MS`.
8. **Secours** : sans SQL fiable, planificateur déterministe (confiance ≤ 50 %) ou refus expliqué.
9. **Approbation** (`validate`, `finalize`) : l'empreinte du SQL est enregistrée pour l'utilisateur et la source.
10. **Exécution** : `POST /api/v1/copilot/query/execute/stream` → SQL approuvé et revalidé (`authorize`), puis traduit dans le dialecte de la source et exécuté en lecture seule avec un délai maximal (`run`).
11. **Enrichissement** (`forecast`, `narrate`) : prévision (régression linéaire), type de graphique choisi d'après le résultat, narration (colonnes sensibles masquées).
12. **Traçabilité** : événement de monitoring (modèle, tokens, durée, coût, étapes) et conversation enregistrée pour l'utilisateur (`persist`).
13. **Affichage** : tableau, graphique, commentaire, prévision. L'inspecteur montre le SQL, la confiance, l'origine de la réponse et la durée de chaque étape. Le graphique peut être agrandi, épinglé ou ajouté à un tableau de bord.

Le frontend attend jusqu'à 90 secondes, avec un message clair si le serveur répond trop tard (modèle local lent).
