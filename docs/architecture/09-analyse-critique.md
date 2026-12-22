# 09. Analyse critique et recommandations — AskMe Studio

## 1. Points forts

- **Contrôle de l'IA en profondeur** : garde SQL, conformité sémantique, SQL approuvé, validation à blanc, lecture seule.
- **Pipeline lisible** : graphes d'étapes suivis en direct et mesurés un par un.
- **Ouverture** : sept moteurs vérifiés de bout en bout, import CSV / XLSX, aucun domaine métier imposé.
- **IA interchangeable et résiliente** : registre en base, liste déroulante dynamique, bascule automatique sur quota.
- **Compréhension du sens** : recherche hybride, par le sens et par les mots.
- **Souveraineté** : modèles locaux dans Docker.
- **Preuves** : 277 tests unitaires, 66 cas d'évaluation, tests de bout en bout de l'API et du navigateur, contrôle d'accessibilité, CI.

## 2. Limites

- Les évaluations (51/51) tournent sans LLM réel : elles ne mesurent pas la qualité des modèles.
- La recherche sémantique retrouve en moyenne 79 % des tables attendues (7 cas mesurés), alors que le LLM ne voit que celles-ci.
- Snowflake, BigQuery et les variantes cloud de PostgreSQL non testés sur un vrai service ; MongoDB non interrogeable.
- `text-to-sql-generator.service.ts` compte encore 3 992 lignes.
- Accessibilité vérifiée avec axe-core, au clavier et sur mobile, mais sans lecteur d'écran ; en arabe, plusieurs textes du chat restent en français.
- Filtre de périmètre lexical, avant la recherche dense.
- `sqlcoder:7b` lent sans GPU et surtout entraîné en anglais ; qualité réelle des modèles locaux à mesurer.
- Cache sémantique et historique MongoDB branchés en décembre 2026 ; une seule instance de `MongoHistoryService` (fournie par `MongoHistoryModule`). Le cache ajoute un calcul d'embedding à chaque question en mode automatique.
- Pas de journal d'audit des actions d'administration ; limitation des requêtes appliquée à la connexion seulement.
- Évaluation par des utilisateurs à mener.

## 3. Recommandations par priorité

1. **Améliorer le rappel de la recherche sémantique** (synonymes, KPI) et le suivre dans les évaluations.
2. ~~**Brancher et tester** le cache sémantique et l'historique MongoDB~~ : fait (décembre 2026) ; le cache reste limité à l'utilisateur et à la source, et ne réutilise que du SQL déjà approuvé.
3. Valider Snowflake, BigQuery et les variantes cloud avec un compte réel.
4. Relancer `scripts/bench` à chaque changement de modèle.
5. Faire participer le score dense à la décision de périmètre.
6. Ajouter un journal d'audit de l'administration.
7. Mener l'évaluation utilisateur (protocole dans le rapport, chapitre 7).
