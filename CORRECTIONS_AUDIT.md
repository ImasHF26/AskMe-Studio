# AskMe Studio — Corrections appliquées (audits 1 et 2)

> Projet livré le 11/12/2026, à partir de l'archive `askme-studio-main-v2_1`, puis complété le 12/12 (§2 ter), le 14/12 (§2 quater) et revu le 18/12/2026 (§2 quinquies, version 2.2 de l'équipe).
> Toutes les modifications sont **non commitées** : relisez-les avec `git diff`, puis commitez.

---

## 1. Résultats de vérification

| Vérification | Avant (archive reçue) | Après |
|---|---|---|
| `tsc` gateway | ❌ 5 erreurs | ✅ 0 erreur |
| `vue-tsc` frontend | ❌ 15 erreurs | ✅ 0 erreur (nouveau script `typecheck`) |
| Build frontend (`vite build`) | ✅ | ✅ |
| Tests unitaires gateway | tests supprimés (79/91 une fois restaurés) | ✅ **108/108** (+18 nouveaux tests) |
| Contrats de requête (`libs/common`) | `pnpm test:contracts` cassé (build écrit dans `/dist` à la racine) | ✅ 15/15 |
| Évaluations sémantiques | s'arrêtaient au 1er échec | **47/51**, avec score complet affiché. Les 4 échecs existaient déjà à l'audit 1 (§5) |
| `pnpm install --frozen-lockfile` | ✅ | ✅ (lockfile régénéré pour `vue-tsc`) |
| **Bout en bout, PostgreSQL réel** | — | ✅ **21/21** sécurité + **5/5** dashboards + 5/5 exécution (§4) |

Les étapes de la CI (`.github/workflows/ci.yml`) ont été rejouées localement avec pnpm sur une copie propre du projet : toutes passent.

---

## 2. Ce qui a été corrigé

### Sécurité

| Réf. | Correction | Fichiers |
|---|---|---|
| A1 | **Seul le SQL généré par le serveur est exécutable** : registre `app_approved_queries` (hash du SQL par utilisateur et source). `/execute` refuse un SQL forgé ; les widgets aussi. Les widgets déjà enregistrés restent rafraîchissables. Les Admin peuvent écrire du SQL à la main, toujours soumis à la garde et à la lecture seule. | `copilot/approved-query.service.ts`, `text-to-sql-generator.service.ts`, `app.service.ts` |
| A1 | **Exécution réellement en lecture seule** : le chemin utilisé par les questions passe par `QueryExecutionService` (`BEGIN READ ONLY`, `SET LOCAL statement_timeout`, `ROLLBACK`). Testé : un `INSERT` est refusé par PostgreSQL même quand le rôle a le droit d'écrire. | `query-execution.service.ts`, `text-to-sql-generator.service.ts` |
| A1 | Garde SQL : `"pg_sleep"(…)` bloqué ; alias à plusieurs mots de nouveau acceptés (régression R1 corrigée). | `sql-security-guard.service.ts` |
| A2 | **La base de la plateforme ne peut pas devenir une source** : refus si base + compte de la plateforme (quel que soit l'hôte ou le port publié), ou même serveur avec la même base ou le même compte. Les services internes (`postgres`, `redis`…) sont toujours refusés. Contrôle à la création, au test et à chaque utilisation d'une source enregistrée. | `datasources/datasource-host.policy.ts`, `datasource-connection.service.ts`, `datasource-manager.service.ts` |
| A3 | Compte démo : plus de mot de passe codé en dur ni de porte dérobée en mémoire. Créé seulement si `SEED_DEMO_USER=true` (hors production) avec `DEMO_USER_PASSWORD`. La page de connexion n'affiche le compte démo que si `VITE_DEMO_EMAIL` / `VITE_DEMO_PASSWORD` sont définis. | `database.service.ts`, `auth.service.ts`, `LoginView.vue` |
| A4 | **Guard global** (`APP_GUARD`) : toute route exige un JWT sauf celles marquées `@Public()`. `@Roles('Admin')` remplace les 7 contrôles copiés-collés du monitoring. | `auth/auth.guard.ts`, `app.module.ts`, `ai-monitoring.controller.ts` |
| A4 | **Refresh tokens à usage unique** (rotation, table `app_refresh_tokens`), `POST /auth/logout` qui révoque, `HS256` imposé, email en double → **409**. Rafraîchissement de session réparé (régression R4). | `auth.service.ts`, `auth.controller.ts` |
| A4 | Limitation des tentatives de connexion (5 échecs / 15 min par IP + email → **429**). | `auth/auth.guard.ts` (`LoginRateLimiter`) |
| A4 | `ADMIN_EMAILS` : promotion Admin au démarrage et à l'inscription. Sans cela, personne ne pouvait accéder au monitoring. | `database.service.ts`, `auth.service.ts` |
| A6 | Mémoire de conversation cloisonnée par utilisateur. | `text-to-sql-generator.service.ts` |
| A7 | Données personnelles masquées dans les lignes envoyées au LLM de narration (colonnes `sensitive` + noms explicites : email, téléphone, CIN…). | `text-to-sql-generator.service.ts` |
| A8 | TLS vérifié par défaut et **identique partout** (gateway, `datasource-service`, `metadata-service`), avec options `sslCa` et `sslRejectUnauthorized`. Identifiants générés par `crypto.randomBytes`. | `datasource-host.policy.ts`, services |
| A9 | Swagger masqué en production, CORS par `CORS_ORIGINS`, healthcheck PostgreSQL et démarrage de la gateway conditionné à une base saine, mot de passe PostgreSQL par `POSTGRES_PASSWORD`. | `main.ts`, `docker-compose*.yml` |
| A10 | Déconnexion : révocation côté serveur, purge des conversations en cache local et de l'état du copilote. URL de l'API alignée sur le protocole de la page (HTTPS). Lien « AI Monitoring » et route réservés aux Admin. Mot de passe du DWH de test retiré du code. | `auth.store.ts`, `client.ts`, `router/index.ts`, `DashboardSidebar.vue`, `DataSourceManager.vue` |
| C6 | Pools PostgreSQL mis en cache **avec le mot de passe dans la clé**. Sans cela, un autre compte aurait réutilisé un pool déjà authentifié. Fermeture des pools inactifs (10 min) et à l'arrêt (`enableShutdownHooks`). | `query-execution.service.ts`, `main.ts` |

### Pipeline IA / Text-to-SQL

| Réf. | Correction |
|---|---|
| B1 | `hasAny` d'origine restauré (régression R3) ; `hasAnyWord` sert aux listes de blocage : « remboursements », « transport » et « clients modifiés » ne sont plus rejetés. La liste « hors périmètre » ne s'applique plus si la question a un signal métier. |
| B3 | **Boucle de réparation** : SQL hors couche sémantique, rejeté par la garde ou refusé par PostgreSQL au **dry-run** (`EXPLAIN`, qui n'exécute rien) → l'erreur est renvoyée au LLM (`TEXT_TO_SQL_MAX_REPAIRS`, 1 par défaut). Une panne de connexion n'est pas confondue avec une erreur SQL. Les tokens des tentatives sont additionnés dans le monitoring. |
| B4 | `answerSource` (`llm` / `heuristic` / `memory`) dans la réponse ; la confiance d'une requête de secours heuristique est plafonnée à 0,5. |
| B6 | `max_tokens` SQL : 512 → 1024 par défaut. |
| B7 | `validateContract` borne `rowLimit` et `limitTop`, valide `temporalGrain` et refuse une formule KPI dangereuse. Correctifs du `sql-builder` conservés. |
| B8 | `COUNT`/`SUM`/`NUMERIC` renvoyés en **nombres** (et non en chaînes) ; `null` conservé. Types du backend et du frontend alignés (régression R2 corrigée). |
| B9 | Tarifs LLM par nom de modèle exact, surchargeables avec `LLM_PRICING_JSON`. |
| B10 | Les évaluations affichent un score complet `n/N` et la liste des cas en échec. |
| — | Formule KPI validée **à la création** (colonnes connues, ni `;`, ni commentaires, ni guillemets). |

### Qualité, dépôt, infrastructure

- **12 fichiers de tests restaurés** et mis à jour ; **3 nouveaux fichiers de tests** (`auth-hardening`, `approved-query`, `security-regressions`) et un test de la boucle de réparation dans `text-to-sql.spec.ts`.
- `backend/api-gateway/package-lock.json` (corrompu, liens pnpm) supprimé : pnpm est le seul gestionnaire.
- `libs/common` compile enfin dans son propre `dist/` (`outDir` manquant), ce qui répare `pnpm test:contracts`.
- `.gitignore` : `docs/` et `scripts/` sont de nouveau suivis (le README et les scripts de test en dépendent).
- Erreurs inter-services : un 4xx est transmis tel quel, sans nouvel essai sur `localhost` ; un service indisponible renvoie **503** au lieu de 400.
- Index pgvector **HNSW** au lieu d'`ivfflat` ; index `app_query_history(user_id, created_at)`.
- Erreurs de typage frontend qui existaient déjà corrigées : `SemanticType` aligné sur le backend, monitoring, Vue Flow, `previewLimit`, `createNewSession`.
- CI GitHub Actions ; scripts `typecheck`, `test`, `test:all` et `test:evals`.
- README : périmètre réel (exécution PostgreSQL seulement), authentification, tableau des variables de sécurité, tests, services fictifs signalés.
- Tests de bout en bout livrés dans `scripts/e2e/` (voir son `README.md`).

---

## 2 bis. Ajout : gestion des utilisateurs et compte Admin au démarrage

| Élément | Détail |
|---|---|
| **Compte Admin injecté au lancement** | `ADMIN_EMAIL` (défaut `admin@askme.local`) et `ADMIN_PASSWORD`. Si `ADMIN_PASSWORD` est vide, un mot de passe aléatoire est généré et affiché **une seule fois** : `docker compose logs api-gateway \| grep "Compte Admin"`. Un compte existant n'est jamais écrasé : il est seulement remis Admin et actif. C'est le compte de secours. |
| **Écran « Utilisateurs »** (`/admin/users`, menu visible des seuls Admin) | Liste des comptes, création avec rôle, changement de rôle, activation/désactivation, nouveau mot de passe, suppression avec confirmation. |
| **API** (Admin uniquement) | `GET/POST /api/v1/users`, `PATCH/DELETE /api/v1/users/:id`, `POST /api/v1/users/:id/reset-password`. |
| **Sécurité** | Changer un rôle, désactiver un compte ou réinitialiser un mot de passe **coupe immédiatement les sessions** : anciens jetons refusés, refresh tokens révoqués, y compris après redémarrage. Un compte désactivé ne peut plus se connecter. Un Admin ne peut ni se rétrograder, ni se désactiver, ni se supprimer, et le dernier Admin actif est protégé. |
| **Fichiers** | `backend/api-gateway/src/users/*`, `auth.service.ts`, `database.service.ts` (colonnes `is_active`, `tokens_valid_after`), `frontend/src/views/admin/UsersAdminView.vue`, routeur, barre latérale, `docker-compose*.yml`, `.env.example` |
| **Vérifié** | Test unitaire d'invalidation des sessions ; **17/17** en bout en bout sur PostgreSQL réel (`scripts/e2e/users.e2e.mjs`) ; redémarrage : l'Admin n'est pas recréé et son mot de passe est conservé ; scénario sécurité toujours 21/21. |

## 2 ter. Retours utilisateur du 12/12 (historique, prévision, précision, erreur 429)

Reproduits sur un entrepôt en étoile réel (`fact_sales` + `dim_date`, `dim_employee`…) avant correction.

| # | Constat | Cause réelle | Correction |
|---|---|---|---|
| 1 | L'historique ne suit pas l'utilisateur | **Aucune conversation n'était sauvegardée côté serveur** : le champ `messages` du DTO n'avait pas de décorateur, le `ValidationPipe` (`whitelist`) le supprimait → erreur 500. Seul le cache du navigateur gardait les conversations. | `@IsArray()` sur `messages`. À l'ouverture du chat : bouton « Continuer *dernière conversation* » + « Toutes mes conversations », ou nouvelle question. Une session ne peut plus être écrasée par un autre compte (`WHERE user_id`). |
| 2 | La prévision ne répond plus | « **prévoir** » ne faisait pas partie des mots déclenchant la prévision (seuls « prédire », « prévision »… y étaient). Une prévision sans regroupement temporel ne pouvait pas non plus être calculée. Le LLM ajoutait par ailleurs un avertissement « prévision impossible ». | Mots ajoutés (prévoir, prédis, anticiper…). Une question de prévision implique un historique par période (par année si une année est citée). Consigne au LLM : renvoyer l'historique, AskMe calcule la prévision. Vérifié : 2021–2025 + « 2026 (Prévision) ». |
| 3 | Requête hors sujet (ventes par **département** au lieu de par **année**) | Le mot « **par** » de « par année » était trouvé à l'intérieur de « de**par**tment » → jointure vers `dim_employee`. | Comparaison par **mots entiers** (sans mots vides), synonymes année/year, mois/month, et racine commune (département ↔ department, produit ↔ product). |
| 3 | Pas de vraie date dans la table de faits | La clé entière `date_id` était prise pour une date → `date_trunc` sur un entier (erreur PostgreSQL). | Seules les colonnes réellement de type date servent à `date_trunc`. Sinon, jointure automatique vers la **dimension calendrier** (sa colonne date, ou à défaut sa colonne année). Si aucune n'existe, AskMe refuse avec une explication au lieu de regrouper par autre chose. |
| 3 | « Évolution mensuelle » montrait les 24 **premiers** mois | `ORDER BY period ASC LIMIT 24` | Lecture des 24 plus récents, remis dans l'ordre chronologique. |
| 4 | Après la 429, réponse fausse | Le SQL **correct** du LLM (jointure `dim_date`) était rejeté « hors couche sémantique » : un contrôle exigeait une mesure que l'heuristique ne savait pas trouver sur des colonnes en anglais → la correction consommait un 2e appel → 429 → requête de secours erronée. | Contrôle limité aux vrais conflits (montant demandé mais quantité calculée). Une nouvelle tentative après `Retry-After` court sur 429 (`LLM_RATE_LIMIT_MAX_WAIT_MS`, 8 s). Confiance affichée = minimum génération/exécution ; l'inspecteur indique l'**origine** (modèle IA / requête de secours / conversation). Message clair quand aucune requête fiable n'est possible. |

**Vérifié** : 9 nouveaux tests unitaires (`planner-star-schema.spec.ts`, prévision), 117/118 tests (le seul échec = les 4 évaluations historiques), évaluations 47/51 inchangées, scénarios E2E 21/21 sécurité, 17/17 utilisateurs, 5/5 dashboards, 3/3 conversations (`scripts/e2e/sessions.e2e.mjs`).

⚠️ Dans votre capture, le KPI « Chiffre d'affaires » vaut `SUM(discount_amount)` (montant de **remise**). C'est une valeur de votre couche sémantique : corrigez la formule dans *Semantic Layer → KPI*. Sinon, toutes les réponses « ventes / CA » restent fausses, quel que soit le modèle.

## 2 quater. Modèles IA : registre, liste déroulante, Ollama dans Docker, embeddings bge-m3

**Avant** : chaque appel LLM était codé en dur (Groq, OpenRouter, Ollama, à 4 endroits différents), la liste déroulante
ne connaissait que 3 fournisseurs fixes, les variables `OLLAMA_*CLOUD*`, `OLLAMA_LOCAL_*` et `EXPERIENTIALLABS_*`
n'étaient lues nulle part, et la couche sémantique **n'avait pas d'embeddings** : le vecteur pgvector était un hachage
lexical (SHA-256 de trigrammes, 384 dimensions), aveugle aux synonymes.

| Volet | Réalisation |
|---|---|
| Registre | `src/llm/llm-registry.service.ts` : fournisseurs et modèles en base, amorcés depuis le `.env` (vos noms de variables), clés chiffrées (`DATASOURCE_SECRET`). Deux protocoles couvrent tout : compatible OpenAI et Ollama natif (local et ollama.com). Text-to-SQL, narration, enrichissement de la couche sémantique et MCP passent tous par lui. |
| Bascule | Ordre : modèle choisi → défaut ★ → autres par priorité. Sur 429 / 5xx / réseau : pause du fournisseur (`Retry-After`, 30 s sinon) et passage immédiat au suivant ; une erreur 4xx de requête ne le pénalise pas. |
| Admin → Modèles IA | Ajout / modification de fournisseurs, Tester, Synchroniser (liste réelle des modèles), usages, défaut par usage, prix ($/M tokens) repris par le monitoring. Réservé aux Admin (403 sinon). |
| Liste déroulante | Alimentée par l'API (« Fournisseur — modèle », ★ défaut, « en pause »). Le serveur n'accepte qu'un identifiant au format attendu ; un modèle absent ou désactivé retombe sur le défaut. |
| Docker | Services `ollama` (volume `ollama-data`, port hôte 11435, limite 8 Go) et `ollama-init` qui télécharge `OLLAMA_LOCAL_EMBEDDING` (bge-m3) et `OLLAMA_LOCAL_SQL_MODEL` (sqlcoder:7b) à chaque lancement (instantané s'ils sont déjà là). La gateway attend que le serveur Ollama réponde, pas la fin du téléchargement. |
| Embeddings | Colonne `dense_embedding` (pgvector, dimension libre) + `dense_model`. Calcul par lots via `/api/embed` à l'indexation ; recherche hybride 0,7 dense + 0,3 lexical, puis MMR. Vecteurs NaN refusés (bug connu de bge-m3 sur certains GPU). Modèle changé ou Ollama absent à l'indexation : recalcul automatique à partir du texte indexé ; en attendant, recherche lexicale. |

**Vérifié**
- 13 tests unitaires du registre contre un vrai serveur HTTP local (`test/llm-registry.spec.ts`) : amorçage, ordre, protocoles, usage Groq `x_groq`, embeddings, NaN, 429.
- Scénario E2E `scripts/e2e/llm.e2e.mjs` : **25/25** sur gateway réelle + PostgreSQL/pgvector, avec un faux Ollama
  (`fake-llm-server.mjs`) — clé chiffrée en base, 44/44 entrées vectorisées en 1024 dimensions, modèle choisi
  réellement appelé, bascule en 30 ms sur un fournisseur à 429 (`Retry-After: 60`) sans le rappeler ensuite.
- Non-régression : jest 125/126 (seul échec : les 4 évaluations historiques), évaluations 47/51, E2E 21/21, 17/17, 5/5, 3/3.

**Limites honnêtes**
- Ici, ni Docker ni accès à ollama.com : le téléchargement réel de bge-m3 / sqlcoder:7b et la qualité de leurs
  réponses n'ont pas pu être mesurés. Le faux serveur prouve le câblage, pas la qualité du modèle.
- sqlcoder:7b est un modèle de 2023 entraîné surtout sur l'anglais ; sur CPU, comptez plusieurs secondes à quelques
  dizaines de secondes par requête. Gardez un fournisseur cloud en défaut et sqlcoder en secours, et comparez dans le monitoring.
- Recherche dense exacte (filtrée par source), sans index HNSW dédié : largement suffisant pour une couche sémantique
  (quelques centaines à milliers d'entrées).
- Le `.env` n'amorce le registre qu'une fois. Ensuite, la base fait foi : changez les modèles dans Admin → Modèles IA.

## 2 quinquies. Revue de la version 2.2 de l'équipe (18/12/2026)

Changements apportés par l'équipe depuis le 14/12, relus dans le code :

| Changement | Fichiers | Avis |
|---|---|---|
| Accès au frontend depuis l'hôte d'une VM : le proxy Vite vise le service Docker `api-gateway` (`VITE_API_PROXY_TARGET`, `VITE_API_BASE_URL`) | `frontend/vite.config.ts`, `docker-compose.yml`, `README.md` | ✅ Correct |
| Délai d'attente des appels API porté de 30 s à **90 s**, message clair sur 504 / 408 / dépassement | `frontend/src/services/api/client.ts`, `copilot.store.ts` | ✅ Adapté au modèle local lent sans GPU |
| `ollama_local` placé en **dernier** pour le SQL (+500 dans le classement) | `src/llm/llm-registry.service.ts` | ✅ Cohérent : sqlcoder:7b ne sert qu'en secours. ⚠️ Même choisi explicitement dans la liste, il passe en tête, mais en mode « Auto » il ne sera presque jamais utilisé. |
| Délai de 15 s maximum pour les embeddings | `src/llm/llm-registry.service.ts` | ✅ Évite qu'une question attende un lot d'embeddings bloqué |
| **Cache sémantique des requêtes** (`app_semantic_query_cache`, similarité ≥ 0,92) | `src/copilot/semantic-query-cache.service.ts` | ✅ Branché (décembre 2026) : SQL approuvé, même utilisateur et même source, mêmes nombres et valeurs filtrées, revalidé |
| **Historique MongoDB** (`query_history`) | `src/history/mongo-history.*`, dépendance `mongodb` | ✅ Branché : une entrée par question générée (décembre 2026) |

**Points à corriger avant de brancher ces deux services**

1. `MongoHistoryService` est fourni deux fois : par `MongoHistoryModule` (importé) **et** dans les `providers` du module central. Nest crée donc **deux instances**, qui ouvrent chacune une connexion MongoDB au démarrage. Il faut garder l'un des deux, pas les deux.
2. Le cache sémantique doit rester **isolé par utilisateur et par source**, et ne renvoyer que du SQL **déjà approuvé** pour cet utilisateur. Sinon, il contournerait le registre de SQL approuvé (§2, sécurité).
3. Le cache stocke `embedding vector(1024)` : la colonne doit mémoriser le **modèle** qui a produit le vecteur (comme `dense_model`). Sinon, un changement de modèle d'embedding comparerait des vecteurs incompatibles.
4. Ajouter des tests pour ces deux services avant de les activer. Les chiffres du §1 et du §2 quater ne les couvrent pas.

---

## 3. ⚠️ À faire de votre côté avant de démarrer

1. **`DATASOURCE_SECRET`** : s'il n'était pas défini, les identifiants de vos sources ont été chiffrés avec `JWT_SECRET`. Mettez `DATASOURCE_SECRET` = **la valeur actuelle de `JWT_SECRET`** pour continuer à les lire. Sinon, recréez les sources.
2. **Compte démo** : si vous l'utilisez en soutenance, ajoutez dans `.env` : `SEED_DEMO_USER=true`, `DEMO_USER_PASSWORD=<8 caractères min.>`, et `VITE_DEMO_EMAIL` / `VITE_DEMO_PASSWORD` pour le bouton de la page de connexion.
3. **Admin** : `ADMIN_EMAILS=votre@email` pour voir le monitoring.
4. Votre `.env` contient `SQL_GENERATION_MAX_COMPLETION_TOKENS=512` : passez-le à 1024. Je n'ai ni lu ni modifié ce fichier. Les variables `EXPERIENTIALLABS_*` et `OLLAMA_*CLOUD*` sont désormais lues (voir 2 quater) ; révoquez les clés si l'archive a circulé.
5. `pnpm install` à la racine : les `node_modules` ne sont pas inclus dans l'archive.
6. Créez pour chaque source un **rôle PostgreSQL en lecture seule** (exemple : `scripts/e2e/seed-ventes.sql`).

**Changements de comportement visibles**
- Un Analyst ne peut plus exécuter ni enregistrer dans un widget du SQL modifié à la main. Il doit régénérer depuis une question.
- Un refresh token ne sert qu'une fois : deux onglets qui rafraîchissent en même temps peuvent déconnecter l'un des deux.

---

## 4. Tests de bout en bout réalisés

Environnement : PostgreSQL 16 + pgvector réels, gateway + `metadata-service` + `dashboard-service` compilés et démarrés, base `ventes` (300 commandes), rôle `lecteur`.

**Sécurité, 21/21**
- inscription ; doublon → 409 ;
- route protégée sans jeton → 401 ; `/health` reste public ;
- refresh OK ; refresh réutilisé → 401 ; refresh après logout → 401 ;
- compte démo codé en dur refusé ; 6e tentative de connexion → 429 ;
- monitoring : 403 pour un Analyst, 200 pour un Admin ;
- base de la plateforme et `redis` refusés comme sources ;
- source réelle créée ; couche sémantique générée (2 tables) ;
- SQL généré puis exécuté : 3 lignes, montants en nombres ;
- SQL forgé par le client refusé ; Admin : SQL manuel accepté, `"pg_sleep"(…)` bloqué.

**Dashboards, 5/5**
- widget avec SQL généré accepté ;
- widget avec SQL manuel → 403 ;
- rafraîchissement OK ; widget créé avant le contrôle toujours rafraîchissable ;
- 404 du service transmis tel quel.

**Exécution, 5/5**
- `INSERT` refusé (« cannot execute INSERT in a read-only transaction ») ; aucune ligne écrite ;
- dry-run : colonne inconnue détectée ; SQL valide accepté ;
- dry-run : mauvais mot de passe classé comme erreur de connexion et non comme erreur SQL ;
- `COUNT` et `SUM` renvoyés en nombres.

---

## 5. Non réalisé, et pourquoi

| Réf. | Recommandation | Raison |
|---|---|---|
| — | 4 évaluations en échec : `revenue_by_clients_joined_dimension`, `revenue_by_products_joined_dimension`, `business_intent_monthly_revenue_trend_dw` (LIMIT 48 au lieu de 24), `business_intent_online_vs_physical_store_revenue` (`nom_magasin` au lieu de `type_magasin`) | Elles échouaient déjà à l'audit 1. Ce sont des règles métier du planificateur heuristique (4 500 lignes), à trancher avec vous : quelle limite attendez-vous, quelle dimension pour « en ligne vs physique » ? |
| B2 | Vrais embeddings | ✅ **Réalisé le 14/12** avec **bge-m3** via Ollama (1 024 dimensions, recherche hybride) : voir §2 quater. Qualité réelle à mesurer sur la machine de démonstration. |
| B7 | Brancher `QueryContract` comme chemin principal | Refonte du cœur du pipeline (prompt, plan, exécution) qui change le produit : à mener comme un chantier dédié, avec les évaluations comme filet. |
| C2 | Découper `text-to-sql-generator.service.ts` | Gros refactoring sans changement fonctionnel. À faire maintenant que les tests, la CI et les évaluations sont en place. |
| C3 | Un seul client LLM | ✅ **Réalisé le 14/12** : registre IA unique, deux protocoles (OpenAI et Ollama) : voir §2 quater. |
| C5 | Migrations (`node-pg-migrate`) | Demande de figer le schéma existant de votre base ; les nouvelles tables utilisent `CREATE TABLE IF NOT EXISTS`, comme le reste du code. |
| A8 | Rotation des clés de chiffrement | Changer le format du chiffré sans procédure de migration rendrait vos sources illisibles (voir §3.1). |
| A9 | Dockerfiles de production, Redis/Mongo avec mot de passe | Pas de démon Docker dans l'environnement de travail : non testable. `docker compose config` valide en revanche les deux fichiers compose. |
| C1 | Supprimer les 6 services fictifs | Décision d'architecture pour votre soutenance : ils sont signalés dans le README. |
| D1 | Exécution MongoDB / CSV / Excel (DuckDB) | Nouvelle fonctionnalité ; le README annonce désormais le périmètre réel. |
| — | ESLint ; renommage de `SemanticMcpEnricherService` | Cosmétique ; le renommage toucherait des routes appelées par le frontend. |
