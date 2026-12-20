# Suivi — Sécurité et fiabilité GenBI

**Périmètre :** premier lot de durcissement du parcours PostgreSQL d'AskMe Studio.
**État général :** terminé, sauf une évaluation (voir plus bas).
**Dernière mise à jour :** 2026-12-18.

## État initial vérifié (07/12/2026)

- Build API Gateway : réussi.
- Build frontend : réussi, avec avertissements de taille de bundles.
- Tests API Gateway : 90 réussis, 1 échec dans l'évaluation sémantique.
- Évaluation en échec : `revenue_by_clients_joined_dimension` (la génération renvoie `cannot_answer` au lieu de `ok`).
- Le contrôle d'accès vérifiait la signature JWT sans distinguer systématiquement les jetons `access` et `refresh`.
- La configuration CORS acceptait les origines absentes de la liste.
- Le compte de démonstration `demo@askme.studio` était créé ou accepté sans activation explicite.
- Plusieurs connexions PostgreSQL désactivaient la validation des certificats TLS.

## Tâches

- [x] Créer ce fichier de suivi.
- [x] Refuser les refresh tokens sur les routes protégées et les endpoints de profil (et rotation : chaque refresh token est à usage unique).
- [x] Restreindre CORS aux origines configurées (variable d'environnement).
- [x] Rendre le compte de démonstration explicitement activable (`SEED_DEMO_USER=true`, hors production) et désactivé par défaut ; mot de passe codé en dur supprimé.
- [x] Activer la validation TLS des certificats PostgreSQL : active par défaut dès que `ssl` est demandé ; désactivable seulement explicitement (`sslRejectUnauthorized: false`), avec CA personnalisée possible.
- [ ] Diagnostiquer et corriger l'évaluation de jointure `revenue_by_clients_joined_dimension` : **toujours en échec** (jointure dimensionnelle non choisie par le planificateur).
- [x] Ajouter ou mettre à jour les tests correspondants (`security-regressions.spec.ts`, `auth-hardening.spec.ts`, `approved-query.spec.ts`, scénarios `scripts/e2e/`).
- [x] Relancer les tests Gateway et les builds backend/frontend, puis consigner les résultats.

## Résultats de validation (14/12/2026)

| Vérification | Résultat |
|---|---|
| `tsc` gateway, `vue-tsc` frontend | 0 erreur |
| `vite build` | Réussi |
| Tests Jest | 125 / 126 (le seul échec est le test qui exécute les évaluations sémantiques) |
| Évaluations sémantiques | 47 / 51 |
| Évaluations du contrat | 15 / 15 |
| E2E sur PostgreSQL réel | sécurité 21/21, utilisateurs 17/17, dashboards 5/5, conversations 3/3, modèles IA 25/25 |

Les ajouts de la version 2.2 (cache sémantique, historique MongoDB) ne sont pas couverts par ces résultats : ils ne sont pas encore branchés.
