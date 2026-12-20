# Architecture de sécurité

*Mise à jour : décembre 2026. Ce document décrit ce qui est réellement en place ; les points prévus sont signalés.*

## 1) Authentification et autorisation

- Garde JWT **globale** (HS256 imposé) : toute route est protégée, sauf celles marquées `@Public()`.
- Jeton d'accès + jeton de rafraîchissement **à usage unique** (`jti`), révoqué à la déconnexion.
- 5 tentatives de connexion par 15 minutes (adresse + email), puis HTTP 429.
- Rôles (RBAC) : `Admin`, `Analyst`, `Viewer`, vérifiés côté serveur par `@Roles()`.
- Changement de rôle, désactivation ou réinitialisation du mot de passe : sessions invalidées (`tokens_valid_after`).
- Un Admin ne peut pas se rétrograder, se désactiver ou se supprimer ; le dernier Admin actif est protégé.
- Compte Admin initial créé au démarrage (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) ; mots de passe hachés avec `bcryptjs` (coût 12).

## 2) Protection des identifiants

- Identifiants des sources **et clés API des fournisseurs d'IA** chiffrés en AES-256-GCM (`DATASOURCE_SECRET`), jamais renvoyés par l'API.
- Politique d'hôtes (anti-SSRF) : services internes refusés, base de la plateforme refusée, boucle locale refusée en production.
- TLS PostgreSQL : validation des certificats active par défaut.

## 3) Sécurité des requêtes (5 niveaux)

1. Garde SQL : `SELECT` unique, sans commentaire, sous-requête ni `SELECT *`, `LIMIT` entre 1 et 500, fonctions dangereuses interdites (même entre guillemets).
2. Conformité à la couche sémantique.
3. SQL approuvé : un Analyst n'exécute que du SQL généré par AskMe pour lui et cette source.
4. `EXPLAIN` avant exécution.
5. Transaction `READ ONLY`, `statement_timeout`, puis `ROLLBACK`.

Un compte PostgreSQL en lecture seule est recommandé pour chaque source (exemple : `scripts/e2e/seed-ventes.sql`).

## 4) Traçabilité

- Historique des requêtes (`app_query_history`) et conversations par utilisateur (`app_chat_sessions`).
- Monitoring de chaque appel IA (`ai_monitoring_events`) : modèle, tokens, latence, coût, origine.
- **Prévu** : journal d'audit des actions d'administration (`audit_logs` n'existe pas encore), identifiant de corrélation `x-request-id`, historique détaillé dans MongoDB (service préparé, non branché).

## 5) Sécurité réseau

- Services internes sur le réseau Docker `askme-net`.
- Ports exposés : frontend, gateway et, pour le développement, les bases et Ollama. En production, il faut limiter l'exposition à la gateway et au frontend, derrière une terminaison TLS.

## 6) Paramètres par défaut sûrs

- Secrets faibles (`change-me`) refusés au démarrage en production.
- Swagger désactivé en production ; CORS limité aux origines déclarées.
- Validation stricte des entrées (`ValidationPipe`, `whitelist`) ; identifiant de modèle IA vérifié par expression régulière.
- Erreurs structurées, sans fuite de secret.
