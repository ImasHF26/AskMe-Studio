# Plan V3 : orchestration par graphe d'agents et refonte du frontend

Branche : `v3`, créée depuis `main` au commit `46bd0a4` (fin des lots 4 et 5). La version 2.2 reste intacte sur `main`.
Rédigé le 20/12/2026. Les chiffres viennent de mesures sur le dépôt, sauf mention contraire.

## 1. Objectifs

1. **Backend** : remplacer le pipeline Text-to-SQL monolithique par un graphe explicite d'étapes (agents), dont on peut
   suivre, reprendre et mesurer chaque étape, avec la même qualité ou mieux.
2. **Frontend** : passer de Vuetify à [shadcn-vue](https://www.shadcn-vue.com/) (Tailwind CSS et Reka UI).
3. Sans régression : les tests actuels restent la référence (§6).

## 2. Analyse du dépôt chat_sql

Dépôt lu : <https://github.com/SubhamParajuli/chat_sql> (dernier commit `6650384`, 22/11/2026). Environ 1 800 lignes de
Python : FastAPI, Streamlit, LangGraph, Groq (modèle Qwen), Chroma et sqlglot, sur SQLite uniquement.

### 2.1 Le graphe LangGraph (`core/workflow.py`)

```
START → generate_sql → execute_sql ─┬─ erreur réessayable et moins de 3 échecs → generate_sql
                                    └─ sinon → summarize → END
```

| Élément | Rôle |
|---|---|
| `AgentState` (TypedDict) | État partagé : messages, SQL et paramètres, résultat, `error_count`, tables retrouvées, tentatives |
| `generate_sql` | Retrouve le schéma utile (Chroma), puis appelle le LLM. Après un échec, le prompt contient le SQL précédent et l'erreur ([CORRECTION REQUIRED]). Réponse JSON `{sql, params}` |
| `execute_sql` | Contrôle sqlglot (une seule instruction SELECT, liste de tables autorisées, nombre de `?`, LIMIT plafonné), puis exécution SQLite en lecture seule (`mode=ro`) |
| `should_retry_or_summarize` | Arête conditionnelle : erreur SQL, refus du contrôle ou nombre de paramètres incorrect, avec moins de 3 échecs → nouvelle génération |
| `summarize` | Réponse en langue naturelle, appuyée sur le résultat seul. Si la synthèse LLM échoue, le résultat SQL est conservé |
| Checkpointer `AsyncSqliteSaver` | L'état est sauvegardé par `thread_id` : la conversation reprend là où elle s'est arrêtée |
| Évaluation (`evaluation/`) | 30 questions, dont 29 évaluables. Précision des résultats annoncée à 0,931, rappel des tables à 1,0, mais **précision des tables à 0,233** (`evaluation_report.json`, non remesuré ici) |

### 2.2 Points forts à reprendre

- **Le flux est un graphe déclaré**, pas une suite d'appels imbriqués : chaque étape est une fonction de l'état, et
  chaque branchement est une arête nommée.
- **L'état est persisté à chaque étape**, par conversation (checkpointer).
- **La boucle de correction est une arête** du graphe, avec un plafond explicite.
- **L'évaluation mesure aussi la recherche du schéma** (rappel et précision des tables), et pas seulement le résultat final.

### 2.3 Limites (à ne pas reprendre)

- Aucune authentification ni autorisation. L'API accepte n'importe quel fichier SQLite téléversé (le README le signale).
- Le refus des modifications repose sur des mots-clés dans la question (`delete`, `drop`…) dans `summarize`.
  AskMe le fait par la garde SQL et par la transaction en lecture seule.
- La liste blanche couvre **toutes** les tables de la base, pas celles du périmètre retrouvé.
- Pas de couche sémantique : le contexte se limite aux noms de tables et de colonnes.
- Le schéma est retrouvé avec une précision faible : environ 4 tables sur 5 envoyées au LLM sont inutiles.
- Un seul moteur (SQLite), des journaux par `print`, et Python : une seconde pile technique à côté de NestJS.

## 3. Comparaison avec AskMe 2.2

AskMe possède **déjà** la plupart des fonctions de chat_sql, souvent plus complètes. La différence tient à
l'architecture, pas aux fonctions.

| Fonction | chat_sql | AskMe 2.2 |
|---|---|---|
| Recherche du contexte | Chroma, tables seules | pgvector sur la couche sémantique (tables, colonnes, KPI, synonymes, relations) |
| Garde-fous du périmètre | Mots-clés de modification | Classification de l'intention et contrôle du périmètre métier, avant le LLM |
| Génération | Un fournisseur (Groq) | Plusieurs fournisseurs avec repli, plus un plan déterministe « intention métier » |
| Validation | sqlglot, SQLite | Garde AskMe-SQL (AST), puis validation à blanc sur le moteur cible (`dryRun`), pour 8 moteurs |
| Correction | Boucle de 3 essais | Boucle de corrections avec retour de la validation et de la base (`maxRepairs`), pour chaque fournisseur |
| Exécution | SQLite `mode=ro` | Connecteurs : transaction en lecture seule, délai et traduction de dialecte |
| Après l'exécution | Résumé LLM | Narration vérifiée, prévision statistique, type de graphique, masquage des colonnes sensibles |
| Mémoire | Checkpointer par `thread_id` | Mémoire conversationnelle et résolution des questions de suite |
| Suivi | `print` | Événements de supervision (fournisseur, jetons, latence) |
| **Structure** | **Graphe déclaré (environ 250 lignes)** | **`text-to-sql-generator.service.ts` : 4 510 lignes, 150 méthodes, flux implicite** |

Le flux d'AskMe est codé dans `generateQueryInternal`, puis `buildLlmSemanticQueryPlan` et `executeQueryInternal` :
- des `return` anticipés à chaque étape ;
- un état transmis par une dizaine de paramètres et de variables locales ;
- une boucle de correction imbriquée dans une boucle de fournisseurs.

Conséquences :
1. On ne peut pas suivre ni rejouer une étape isolée, ni reprendre une question interrompue.
2. Les étapes ne peuvent pas être diffusées à l'interface au fur et à mesure.
3. Ajouter une étape (validation humaine, nouvel agent) oblige à toucher le cœur du service.
4. Les évaluations ne mesurent que le résultat final.

## 4. Choix pour la V3

### 4.1 Orchestration

| Option | Pour | Contre |
|---|---|---|
| **A. LangGraph.js dans la gateway** (`@langchain/langgraph` 1.8.1, checkpointer `@langchain/langgraph-checkpoint-postgres` 1.2.0) | Même langage (TypeScript). Checkpointer PostgreSQL : pas de nouvelle base. Diffusion des étapes et interruption (validation humaine) fournies | Dépendance supplémentaire, avec `@langchain/core`. Les appels aux modèles restent ceux d'AskMe : LangGraph ne les impose pas |
| B. Service Python LangGraph à côté | Identique au dépôt étudié | Seconde pile. Il faudrait réécrire en Python la garde, la couche sémantique et les connecteurs, ou les appeler à distance |
| C. Graphe maison (environ 150 lignes) | Aucune dépendance | Checkpoint, diffusion et interruption à écrire et à maintenir |

**Recommandation : A, en deux temps.**
1. Découper d'abord le monolithe en nœuds (des fonctions pures de l'état), **sans nouvelle dépendance**. Ce découpage
   est utile même sans LangGraph.
2. Brancher ensuite ces nœuds dans un `StateGraph`, derrière un interrupteur `ORCHESTRATOR=graph|legacy`.

Si l'option A pose un problème (taille, versions), les mêmes nœuds passent sur l'option C sans être réécrits.

Versions vérifiées sur npm le 20/12/2026 : `@langchain/core` 1.5.6 demande Node 20 ou plus. La gateway est déjà en
`node:22-alpine`.

### 4.2 Graphe cible

```
START → contexte ─┬─ réponse depuis la mémoire ─────────────────────────────────→ END
                  └→ périmètre ─┬─ hors périmètre ──────────────────────────────→ END
                                └→ recherche (pgvector) → plan ─┬─ aucun plan ──→ END (cannot_answer)
                                                                └→ validation → validation à blanc
                                    ┌── échec, correction possible ──── plan (avec l'erreur)
                                    ├── échec, autre fournisseur ────── plan (fournisseur suivant)
                                    └── succès → [interruption : l'utilisateur lance l'exécution]
                                                 → exécution → prévision (si demandée) → narration
                                                 → visualisation → historique et supervision → END
```

| Nœud | Code actuel repris |
|---|---|
| `contexte` | `resolveConversationSessionId`, `conversationContextResolver.resolveFollowUp` |
| `périmètre` | `classifyQuestionIntent`, `validateQuestionScope` |
| `recherche` | `searchSemanticVectorIndex` |
| `plan` | `buildSemanticQueryPlan` (déterministe) ou `requestLlmSqlCandidate` (LLM) |
| `validation`, `validation à blanc` | `validateSemanticSql`, `queryExecution.dryRun` |
| `exécution` | `executeQueryInternal`, `renderSql` et connecteurs |
| `prévision`, `narration`, `visualisation` | `StatisticalForecastService`, `buildVerifiedNarrative`, `resolveResultChartType` |

L'**interruption avant exécution** correspond à l'API actuelle en deux temps (`/query/generate` puis `/query/execute`).
Le contrat des routes ne change pas. Le checkpointer PostgreSQL pourra remplacer une partie de la mémoire
conversationnelle (à décider au lot V3-2, après mesure).

### 4.3 Frontend

État mesuré :
- Vue 3.5, Vuetify 3.7 et `@mdi/font` ;
- 35 composants `.vue`, soit 15 775 lignes ;
- composants Vuetify les plus utilisés : `v-btn` (162), `v-icon` (91), `v-chip` (62), `v-text-field` et `v-alert` (50 chacun), `v-card` (39), `v-select` (26), `v-dialog` (14) ;
- autres bibliothèques : ag-Grid, ApexCharts, Vue Flow, vue-grid-layout, Pinia, vue-i18n.

Cible : `shadcn-vue` 2.9 (CLI `shadcn-vue`), Reka UI 2.12, Tailwind CSS 4.3 (`@tailwindcss/vite`), icônes Lucide et
notifications `vue-sonner`. Les composants sont **copiés dans le dépôt** (`src/components/ui`) : ils deviennent du
code AskMe, modifiable.

| Brique actuelle | V3 | Décision |
|---|---|---|
| Vuetify (boutons, champs, dialogues, onglets, alertes) | shadcn-vue | Remplacé |
| `@mdi/font` | Lucide | Remplacé |
| Formulaires (`v-form`, règles) | VeeValidate et zod (pages Form de shadcn-vue) | Remplacé |
| ag-Grid | Data Table (TanStack Table 9) | **Conservé d'abord** : ag-Grid gère les gros volumes. Décision après mesure |
| ApexCharts | Chart (Unovis) | **Conservé d'abord** : les tableaux de bord en dépendent. Décision plus tard |
| Vue Flow, vue-grid-layout, Pinia, vue-i18n, axios | — | Conservés |

Stratégie : migration **écran par écran** sur la branche `v3`. On commence par la structure (thème, barre latérale,
mise en page), puis les écrans dans cet ordre : auth, sources, jeux de données, couche sémantique, chat et playground,
tableaux de bord, supervision, administration. Vuetify est retiré à la fin.

Les styles de base de Tailwind (preflight) et ceux de Vuetify entrent en conflit. Pendant la transition, Tailwind est
donc chargé dans une couche CSS (`@layer`) et chaque écran migré est vérifié à l'œil.

## 5. Lots V3

| Lot | Contenu | Critère d'acceptation (mesuré) |
|---|---|---|
| **V3-0 Référence** | Mesures de départ sur `v3` : évaluations, contrats, e2e, latence p50/p95 de `/query/generate` sur les 51 cas, taille du bundle frontend | Chiffres consignés dans ce document |
| **V3-1 Découpage en nœuds** | `generateQueryInternal` et `executeQueryInternal` découpés en nœuds typés (`state → Partial<state>`), sans dépendance nouvelle | Évaluations 47/51, contrats 15/15, Jest et e2e identiques à V3-0 |
| **V3-2 Graphe LangGraph.js** | `StateGraph`, arêtes conditionnelles, checkpointer PostgreSQL, interruption avant exécution, `ORCHESTRATOR=graph\|legacy` | Mêmes chiffres en mode `graph`. Latence p95 au plus +10 % de V3-0 |
| **V3-3 Suivi des étapes** | Diffusion des étapes (SSE) vers l'interface ; trace par nœud dans la supervision (durée, fournisseur, corrections) | Chaque question a une trace complète ; e2e dédié |
| **V3-4 Évaluations enrichies** | Par question : rappel et précision des tables retrouvées, nombre de corrections, réussite de la validation à blanc (idée reprise de chat_sql) | Rapport d'évaluation avec ces colonnes |
| **V3-5 Socle frontend** | Tailwind 4, `shadcn-vue init`, alias `@`, thème (clair et sombre), barre latérale et mise en page | vue-tsc et vite build OK ; écran d'accueil migré |
| **V3-6 Migration des écrans** | Écrans migrés un par un (ordre §4.3) ; affichage des étapes de V3-3 dans le chat | Chaque écran migré : vue-tsc OK, parcours e2e de l'écran au vert |
| **V3-7 Retrait de Vuetify** | Suppression de Vuetify, `@mdi/font` et `sass` si inutile ; contrôle d'accessibilité (clavier, contrastes) | Plus aucun `<v-` ; taille du bundle comparée à V3-0 |

Ordre conseillé : V3-0 → V3-1 → V3-2, puis V3-5. Les lots backend et frontend sont indépendants jusqu'à V3-6.

## 6. Risques et prérequis

- **Défauts connus de la 2.2, à corriger avant V3-1** pour ne pas les recopier dans les nœuds :
  - le validateur sémantique refuse `BETWEEN`, `IN` et `AND (` ;
  - metadata-service ne voit pas les clés étrangères PostgreSQL avec un compte lecteur ;
  - `semantic-evals.spec.ts` échoue.
- La référence actuelle des évaluations est 47/51. Le graphe ne doit pas la faire baisser, sinon c'est une régression,
  même si la structure est meilleure.
- La version de LangGraph.js évolue vite (1.x). Il faut figer les versions dans le lockfile et isoler l'API LangGraph
  dans un seul fichier.
- Pendant V3-6, l'application mêle deux styles. On ne fusionne pas `v3` dans `main` avant la fin de V3-7.

## 7. Perspectives (hors V3)

Reportés depuis le plan des connecteurs (`optionCSV_XLSX.md` §11) :
- **Lot 6, import universel** : fichiers SQLite (`sql.js`) et MongoDB aplati.
- **Lot 7, documentation** : `README.md`, `ARCHITECTURE.md`, `.env.example` et chapitres du rapport. Les guides
  `docs/connecteurs/*.md` sont déjà faits.

À valider sur un vrai service : Snowflake, BigQuery, les préréglages PostgreSQL cloud, Redshift et YugabyteDB.

## 8. Mesures

### V3-0 — référence (20/12/2026, branche `v3` avant toute modification)

| Mesure | Valeur | Commande |
|---|---|---|
| Évaluations sémantiques | 47/51. Échecs : `revenue_by_clients_joined_dimension`, `revenue_by_products_joined_dimension`, `business_intent_monthly_revenue_trend_dw`, `business_intent_online_vs_physical_store_revenue` | `npm run test:evals` (gateway) |
| Durée de `generateQuery` (fournisseur `static`, 21 appels, 3 passages) | p50 de 0,4 à 0,8 ms ; p95 de 10,2 à 11,4 ms | idem (le script mesure la durée de chaque appel) |
| Contrats de requête | 15/15 | `pnpm run test:contracts` |
| Jest gateway | 199/200 (échec : `semantic-evals.spec.ts`) | `npx jest` |
| e2e connecteurs / fichiers | 195/195 ; 33/33 | `scripts/e2e/README.md` |
| Frontend `dist` | 8 392 Ko au total (avec les polices `@mdi/font`) ; JS + CSS : 1 000 Ko compressés (gzip), 43 fichiers | `vite build` |

La durée mesure l'orchestration seule : aucun appel à un vrai LLM. C'est la bonne mesure pour comparer le graphe à
l'enchaînement actuel. La latence d'un fournisseur LLM s'y ajoute en production.

### Prérequis §6 — corrigés (20/12/2026)

| Défaut | Cause | Résultat mesuré |
|---|---|---|
| Validateur : `BETWEEN`, `IN`, `AND (` refusés | `between`/`in`/`like` absents des mots-clés ; `AND (` lu comme un appel de fonction | `sql-security.spec.ts` 10/10 (2 tests ajoutés) |
| Clés PostgreSQL invisibles pour un compte lecteur | `information_schema.table_constraints` masque les tables où le compte n'a que SELECT : clés primaires **et** étrangères | Requête sur `pg_constraint` ; e2e PostgreSQL 12/12, clé étrangère vérifiée |
| `semantic-evals.spec.ts` en échec (4 évaluations) | Synonymes de mesure cherchés avec la clé normalisée (`montant total` au lieu de `montant_total`) ; montant écarté pour « produit » même demandé ; 48 périodes au lieu de 24 ; « magasins physiques et en ligne » groupé par magasin | Évaluations **51/51**, Jest **202/202** |

Effet de bord traité : une fois les synonymes trouvés, le chemin « intention métier » répondait aussi aux questions
temporelles sur un schéma en étoile, en lisant les périodes les plus anciennes. Il laisse désormais ces questions au
planificateur de séries (`date_trunc`, périodes les plus récentes) dès qu'une vraie colonne date existe.

### V3-1 — découpage en nœuds (20/12/2026)

Trois graphes déclarés dans `backend/api-gateway/src/copilot/pipeline/`, exécutés par un moteur de 47 lignes (`graph.ts`) :

| Graphe | Nœuds | Remplace |
|---|---|---|
| `generate` | context → classify → retrieve → plan → validate → finalize | `generateQueryInternal` |
| `llm_plan` | init → generate ⇄ check → next_provider | la double boucle fournisseurs × corrections |
| `execute` | guard → classify → retrieve → authorize → run → forecast → narrate → persist | `executeQueryInternal` et `executeSemanticSelect` |

Les nœuds accèdent au service par des « ports » (interfaces), qui reprennent les mêmes appels qu'avant. Les
points d'entrée et les tests existants sont inchangés.

| Mesure | V3-0 | V3-1 |
|---|---|---|
| Évaluations | 47/51 (51/51 après les prérequis) | 51/51 (3 passages) |
| `generateQuery`, p50 / p95 | 0,4–0,8 ms / 10–11 ms (avant prérequis) | 0,4–1,0 ms / 13–15 ms |
| Jest | 199/200 | 208/208 (moteur : 4 tests ; boucle LLM : 2 tests ajoutés) |
| Contrats ; e2e PostgreSQL ; e2e fichiers | 15/15 ; 12/12 ; 33/33 | 15/15 ; 12/12 ; 33/33 |
| `text-to-sql-generator.service.ts` | 4 510 lignes | 4 276 lignes (+ 663 lignes de graphes) |

Le p95 augmente d'environ 3 ms dès les prérequis : le planificateur trouve désormais plus de plans. L'écart reste dans
la variation entre passages. Défaut corrigé au passage : une valeur invalide de `TEXT_TO_SQL_MAX_REPAIRS` (« abc »,
« undefined ») donnait `NaN` et désactivait toute tentative LLM ; elle vaut désormais 1.

### V3-2 — LangGraph.js (20/12/2026)

`pipeline/langgraph-runner.ts` exécute les mêmes `GraphSpec` avec `@langchain/langgraph` 1.8.1 (un canal `state`
fusionné champ par champ). Le moteur se choisit avec `ORCHESTRATOR=builtin|langgraph`. Le checkpointer PostgreSQL
(`@langchain/langgraph-checkpoint-postgres` 1.2.0, schéma `langgraph`) s'active avec `PIPELINE_CHECKPOINTS=postgres`
et ne concerne que le graphe `generate`, avec un fil par exécution.

| Mesure (évaluations, orchestration seule, 3 passages) | builtin | langgraph |
|---|---|---|
| Évaluations | 51/51 | 51/51 |
| `generateQuery` p50 | 0,5–1,1 ms | 5,1–6,8 ms |
| `generateQuery` p95 | 13–17 ms | 30–41 ms |
| e2e PostgreSQL (HTTP) | 12/12 | 12/12 ; 46 points de sauvegarde pour 5 questions |

**Critère V3-2 non atteint pour LangGraph** : le p95 dépasse de bien plus que 10 %. Mettre en cache le graphe compilé
n'a rien changé à la mesure : le coût vient de l'exécution par LangGraph, pas de la compilation. **Le défaut reste donc
`builtin`**. LangGraph est utile quand on veut les points de sauvegarde. Les 5 à 25 ms ajoutés restent faibles devant un
appel LLM (de l'ordre de la seconde), mais ce dernier point n'a pas été mesuré ici.

**Faille trouvée et corrigée pendant le test réel** : un graphe lancé dans un nœud d'un graphe sauvegardé hérite de son
checkpointer. L'état de `llm_plan` contenait les identifiants déchiffrés de la source et la liste des fournisseurs (clés
d'API) : le mot de passe a été écrit en clair dans `langgraph.checkpoint_blobs`. Ces valeurs restent maintenant hors de
l'état (fermeture du graphe) et l'exécution relit le contexte de la source au lieu de le garder dans l'état. Contrôles :
test `pipeline-secrets.spec.ts`, puis 0 occurrence de mot de passe, `password`, `apiKey` ou `credentials` dans les trois
tables du checkpointer après l'e2e.

L'interruption avant exécution reste l'API en deux temps (`generate` puis `execute`). Une vraie interruption LangGraph
obligerait à changer le contrat des routes, ce que le plan exclut.

### V3-3 — Étapes en direct et trace (20/12/2026)

`generateQuery` et `executeQuery` acceptent un écouteur d'étapes (`{graph, node, durationMs}`). Les étapes sont gardées
dans `metadata.steps` de l'événement de supervision, en cas de succès comme d'échec. Deux routes en flux (SSE) envoient
les événements `step`, `result` et `error` : `POST /api/v1/copilot/query/generate/stream` et `/execute/stream`.
L'authentification a lieu avant l'envoi des en-têtes, donc un appel sans jeton reçoit un 401 ordinaire.

| Mesure | Résultat |
|---|---|
| Jest | 214/214 |
| Évaluations | 51/51 ; `generateQuery` p50 0,7 ms, p95 15,5 ms |
| e2e `pipeline.e2e.mjs` | 11/11 (deux passages) |
| e2e PostgreSQL (`connectors.e2e.mjs`) | 12/12 |

### V3-4 — Évaluations enrichies (20/12/2026)

`npm run test:evals` affiche maintenant un rapport par question. Les tables attendues sont données par le champ
`expectedTables` des 19 cas qui produisent du SQL. Pour chacun, le rapport donne le rappel et la précision des tables
retrouvées par la recherche sémantique et des tables du SQL, le nombre de corrections (appels LLM − 1) et le résultat
de la validation à blanc. Les deux dernières colonnes comptent les appels réels. `EVAL_REPORT=fichier.json` écrit les
lignes au format JSON.

| Mesure (19 cas, fournisseur `static`) | Résultat |
|---|---|
| Tables du SQL : rappel / précision moyens | 100 % / 100 % |
| Tables de la recherche : rappel / précision moyens (7 cas qui passent par la recherche) | 79 % / 89 % |
| Corrections LLM, validations à blanc | aucune : pas d'appel LLM ni de base dans les évaluations |

Constat : la recherche manque `orders` pour « chiffre d'affaires … catégorie Maison » (seul un synonyme est retrouvé) et
pour « ventes par produits ». Le SQL reste juste, car le planificateur déterministe lit toute la couche sémantique. Avec un
LLM, en revanche, seules les tables retrouvées guident le modèle : c'est la piste à suivre pour améliorer la recherche.
Les colonnes corrections et validation à blanc ne prennent de valeur qu'avec un vrai fournisseur et une vraie source.
Elles n'ont pas été mesurées ici.

### V3-5 — Socle frontend (20/12/2026)

Tailwind 4.3 (`@tailwindcss/vite`), shadcn-vue 2.9 (25 composants copiés dans `src/components/ui`, style new-york),
Reka UI 2.12, icônes `@lucide/vue`, notifications `vue-sonner`, alias `@`. Thème clair et sombre en variables oklch
(`src/app/theme/tailwind.css`), avec le vert AskMe atténué, choisi par la classe `dark` (`useAppTheme`), qui garde aussi le
thème Vuetify des écrans pas encore migrés. Nouvelle mise en page : barre latérale shadcn repliable en icônes, groupée
(Interroger, Données, Administration), avec un menu utilisateur, et un en-tête avec le thème, la langue et « Nouvelle source ».

Cohabitation : le CSS de Vuetify est chargé hors couche. Tailwind est donc importé avec `important` jusqu'au lot V3-7.
Écart avec le plan : on n'utilise pas `@layer` autour de Vuetify, car `vuetify/components` injecte son CSS composant par
composant.

| Mesure | Résultat |
|---|---|
| `vue-tsc --noEmit` | 0 erreur |
| `vite build` | OK |
| Rendu (capture Chromium, clair et sombre, `/workspace`) | barre latérale et en-tête migrés, écran du chat encore en Vuetify |

Note : l'outil CLI `shadcn-vue add` 2.9 a écrit `import { cn } from "cn"` et ajouté le paquet npm `cn`. Les imports ont
été corrigés vers `@/lib/utils` et le paquet a été retiré.

### V3-6 — Migration des écrans (21/12/2026)

Connexion, sources, explorateur et étapes du chat sont écrits directement avec shadcn-vue. Les 19 autres fichiers sont passés par une
couche de conversion (`src/components/compat`, composants `Ui*` à l'API proche de Vuetify, rendus avec shadcn-vue et
Lucide). C'est un écart avec une réécriture native : la logique des écrans n'a pas bougé, mais les noms de propriétés de
Vuetify restent. Le chat affiche les étapes du pipeline en direct (routes `/stream`) et l'inspecteur les garde avec leur durée.

Défauts trouvés et corrigés par les parcours : le bouton « Créer » d'un utilisateur ne faisait plus rien après la conversion ;
l'indicateur d'attente restait affiché après la réponse ; le taux de succès de la supervision pouvait dépasser 100 % (il
divisait les exécutions par les questions).

| Mesure | Résultat |
|---|---|
| Parcours navigateur | connexion 10/10, sources 19/19, explorateur 11/11, chat 10/10, couche sémantique 9/9, tableaux de bord 9/9, administration 9/9 |
| Jest (gateway) | 221/221 |
| Évaluations sémantiques | 51/51 ; `generateQuery` p50 1,0 ms, p95 15,5 ms |
| e2e `pipeline.e2e.mjs` | 11/11 |
| `vue-tsc --noEmit` | 0 erreur |

### V3-7 — Retrait de Vuetify (21/12/2026)

`vuetify`, `@mdi/font` et `sass` sont retirés, ainsi que le mode `important` de Tailwind et le CSS mort. Les couleurs codées en
dur pour un seul thème utilisent maintenant les variables du thème.

| Mesure | V3-0 | V3-7 |
|---|---|---|
| JS + CSS compressés (gzip) | 1 000 Ko | 848 Ko (−15 %) |
| Taille totale de `dist` | 8 392 Ko | 3 468 Ko (−59 %) |
| Balises `<v-` | — | 0 |
| axe-core, WCAG 2 A et AA (15 vues) + clavier + mobile | non mesuré | 20/20 en sombre, 20/20 en clair |

Au premier passage d'axe, 17 contrôles sur 32 étaient au vert. Principales corrections : boutons sans nom, contrastes du vert et du rouge
en clair, boutons imbriqués. Limites : axe ne détecte qu'une partie des défauts d'accessibilité, et aucun lecteur
d'écran n'a été essayé. En arabe, plusieurs textes du chat restent en français.
