# 09. Analyse critique et recommandations — AskMe Studio

## 1. Points forts

- **Contrôle de l'IA en profondeur** : garde SQL, conformité sémantique, SQL approuvé, `EXPLAIN`, lecture seule.
- **IA interchangeable et résiliente** : registre en base, liste déroulante dynamique, bascule automatique sur quota.
- **Compréhension du sens** : recherche hybride avec embeddings bge-m3.
- **Souveraineté** : modèles locaux dans Docker.
- **Preuves** : 125 tests unitaires, 66 cas d'évaluation, 71 vérifications de bout en bout, CI.

## 2. Limites

- 4 cas d'évaluation sur 51 en échec (jointures dimensionnelles, borne de série, colonne magasin).
- Filtre de périmètre lexical, avant la recherche dense.
- `sqlcoder:7b` lent sans GPU et surtout entraîné en anglais ; qualité réelle des modèles locaux à mesurer.
- Cache sémantique et historique MongoDB préparés mais non branchés. Dans la v2.2, `MongoHistoryService` est à la fois fourni par `MongoHistoryModule` et déclaré dans le module central, ce qui crée **deux instances** du service.
- Pas de journal d'audit des actions d'administration ; limitation des requêtes appliquée à la connexion seulement.
- Évaluation par des utilisateurs à mener.

## 3. Recommandations par priorité

1. **Brancher et tester** le cache sémantique et l'historique MongoDB : le cache doit rester limité à l'utilisateur et à la source, et ne réutiliser que du SQL déjà approuvé.
2. Mesurer bge-m3 et sqlcoder:7b sur la machine de démonstration, puis choisir le meilleur modèle par usage.
3. Faire participer le score dense à la décision de périmètre.
4. Ajouter un journal d'audit de l'administration.
5. Mener l'évaluation utilisateur (protocole dans le rapport, chapitre 7).
