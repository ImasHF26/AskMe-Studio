# 05. Flux d'une requête utilisateur — AskMe Studio

Exemple : *« Évolution du chiffre d'affaires par année et prévision 2026 »*.

1. **Saisie** dans `AIChatPanel.vue`, avec le modèle choisi dans la liste déroulante (ou « Auto »).
2. **Envoi** : `POST /api/v1/copilot/query/generate`, authentifié par JWT. Le modèle choisi est validé par le serveur.
3. **Contexte** : `ConversationContextResolver` résout les relances (« et par pays ? »).
4. **Intention et périmètre** : comparaison par mots entiers ; une question hors périmètre reçoit un refus expliqué.
5. **Recherche hybride** : embeddings bge-m3 + score lexical, puis MMR → tables, colonnes et KPI pertinents.
6. **Génération** : le registre IA appelle le modèle choisi, puis le modèle par défaut, puis les autres par priorité. Un fournisseur en quota (429) est mis en pause.
7. **Contrôles** : garde SQL → conformité sémantique → `EXPLAIN`. En cas d'erreur, correction par le modèle (`TEXT_TO_SQL_MAX_REPAIRS`).
8. **Secours** : sans SQL fiable, planificateur déterministe (confiance ≤ 50 %) ou refus expliqué.
9. **Approbation** : l'empreinte du SQL est enregistrée pour l'utilisateur et la source.
10. **Exécution** : `POST /copilot/query/execute` → transaction `READ ONLY` + `statement_timeout` + `ROLLBACK`.
11. **Enrichissement** : prévision (régression linéaire) et narration (colonnes sensibles masquées).
12. **Traçabilité** : événement de monitoring (modèle, tokens, durée, coût) et conversation enregistrée pour l'utilisateur.
13. **Affichage** : tableau, graphique, commentaire, prévision. L'inspecteur montre le SQL, la confiance et l'origine de la réponse.

Le frontend attend jusqu'à 90 secondes, avec un message clair si le serveur répond trop tard (modèle local lent).
