# 08. Monitoring et observabilité IA — AskMe Studio

## 1. Objectif

Contrôler les coûts, la latence et la qualité des appels aux modèles d'IA.

## 2. Indicateurs (`AIMonitoringService`, table `ai_monitoring_events`)

- fournisseur et modèle utilisés ;
- tokens d'entrée et de sortie ;
- latence ;
- coût estimé : prix saisis par l'Admin dans le registre IA, sinon `LLM_PRICING_JSON` ;
- statut et origine de la réponse (`llm`, `heuristic`, `memory`) ;
- étapes du pipeline avec leur durée (`metadata.steps`), en cas de succès comme d'échec.

## 3. Accès

Page **Monitoring** (`AIMonitoringView.vue`) et routes `/api/v1/monitoring/*`, réservées aux **Administrateurs** (403 pour les autres rôles).

L'inspecteur du chat montre aussi à chaque utilisateur les étapes de sa propre question.

## 4. Suivi des fournisseurs

La page **Administration → Modèles IA** affiche l'état de chaque fournisseur : en pause jusqu'à telle heure, dernière erreur, résultat du test de connexion.

## 5. En préparation

Historique détaillé dans MongoDB (`MongoHistoryService`) : question, SQL, modèle, tokens, coût, statut. Le service est déclaré mais pas encore appelé.
