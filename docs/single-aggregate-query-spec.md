# Spécification : Construction de requêtes à agrégat unique et alignement requête/visualisation

> **État réel (mise à jour décembre 2026).** Le contrat est désormais validé dans `backend/libs/common` (`query-contract.ts` : bornes de `rowLimit` et `limitTop`, granularité temporelle, formules KPI) et vérifié par 15/15 cas (`evals/query-contract-cases.json`). Les services `ai-copilot-service`, `query-executor-service` et `semantic-layer-service` cités ci-dessous ne sont pas déployés : la logique correspondante vit dans l'API Gateway (`src/copilot/`).

Statut : Phase 1 en cours d'implémentation — moteur déterministe posé dans `backend/libs/common/src/contracts` (contrat, resolver de visualisation, builder SQL), fixtures `evals/query-contract-cases.json` (cas A–J, erreurs, avertissement, deux secteurs) et runner `scripts/run-query-contract-evals.cjs` (lancement : `pnpm test:contracts`). Intégration à l'api-gateway et au frontend non démarrée.
Date : 2026-12-11
Portée : ai-copilot-service, query-executor-service, semantic-layer-service, frontend (ChartWidget, KPIWidget, copilot.store)

## 1) Problème

Lorsque l'utilisateur demande un seul agrégat (« Quel est le chiffre d'affaires total ? », « CA par région », « Ventes par région et par mois »), la chaîne actuelle ne garantit pas l'homogénéité entre la requête SQL générée et la représentation graphique :

- L'analyse d'intention (`backend/services/ai-copilot-service/src/app.service.ts`, méthode `analyzeIntent`) produit déjà une intention `metric | time_series | breakdown`, mais ce signal n'est pas propagé comme contrat structuré jusqu'au rendu.
- Le choix de la représentation repose sur des heuristiques de noms de colonnes côté frontend (`frontend/src/components/dashboard/ChartWidget.vue` : détection de la colonne valeur par mots-clés `total`, `ca`, `montant`..., hiérarchie temporelle devinée depuis les en-têtes `year/quarter/month`).
- `QueryExecuteResponse.chartType` (`frontend/src/types/index.ts`) existe mais n'est pas dérivé d'un contrat validé ; un résultat à une seule ligne/colonne peut donc être rendu en tableau ou en courbe incohérente.

Conséquence : la requête et la visualisation peuvent se contredire (un agrégat scalaire rendu en tableau, une série temporelle rendue en camembert), ce qui viole l'exigence de perception d'ensemble (« loi de Gestalt ») et dégrade la confiance dans le copilote.

## 2) Objectifs et non-objectifs

Objectifs :
1. Définir un mécanisme déterministe reliant la structure de la requête (nombre de dimensions, type d'agrégat, type des dimensions) au composant de visualisation.
2. Garantir l'homogénéité requête ↔ visualisation par un contrat unique validé côté backend et consommé tel quel par le frontend.
3. Formaliser la validation des contraintes : un agrégat sans dimension → KPI ; un agrégat avec une dimension → graphique à une axe catégoriel ou temporel ; un agrégat avec n dimensions → représentation n-dimensionnelle ou repli contrôlé.
4. Séparer la couche logique (orchestrateur de requêtes) de la couche présentation (résolution du type de graphique), tout en les synchronisant par le contrat.
5. Spécifier les règles d'erreur et les messages utilisateurs, alignés sur la politique anti-hallucination existante (`docs/semantic-layer.md`, section 4).
6. Garantir la généricité totale du mécanisme : aucune règle ne dépend du domaine métier (ventes, RH, finance, logistique, santé...). Le moteur ne connaît que la couche sémantique de la datasource interrogée — approche comparable à Wren AI, où le sens vient des métadonnées déclarées, jamais du code.

Non-objectifs :
- Les requêtes multi-agrégats (plusieurs mesures) : traitées dans une itération ultérieure ; le présent contrat réserve déjà un tableau `metrics[]` pour cela.
- L'OLAP complet (drill-down arbitraire, roll-up ad hoc) : seul le drill temporel déjà présent dans ChartWidget est conservé.
- La génération MongoDB : même mécanisme applicable, mais spécifiée séparément.

## 3) Concepts et terminologie

- **Mesure (measure)** : colonne sémantique de type `measure` (ou KPI) sur laquelle s'applique l'agrégation.
- **Dimension** : colonne sémantique de type `dimension` ou `date` servant de axe de découpage.
- **Grain** : ensemble des dimensions du GROUP BY ; définit la cardinalité du résultat.
- **QueryContract** : objet validé décrivant la requête logique : datasource, mesure(s), fonction d'agrégation, dimensions, filtres, tri, limite.
- **VisualizationSpec** : objet dérivé du contrat décrivant la représentation : type de composant, mappage colonnes → rôles visuels (label, série, valeur), format de nombre.
- **Shape du résultat** : classification du contrat en `scalar | series | matrix`, calculée à partir du grain, jamais devinée depuis les lignes retournées.

## 4) Architecture cible

### 4.1 Diagramme de flux

```mermaid
flowchart LR
  U[Question NL ou sélecteurs UI] --> INT[Intent Analyzer<br/>ai-copilot-service]
  SL[(Semantic Layer<br/>tables, colonnes, KPIs, synonymes)] --> INT
  INT --> QC[QueryContract Builder<br/>+ validation métier]
  QC -->|contract| SQL[SQL Builder<br/>static ou LLM contraint]
  QC --> VIS[Visualization Resolver]
  SQL --> QE[Query Executor<br/>lint, LIMIT, timeout]
  QE --> RES[Résultats normalisés + contract]
  RES --> FE[Frontend<br/>KPIWidget / ChartWidget]
  VIS --> FE
```

### 4.2 Diagramme de couches

```mermaid
flowchart TB
  subgraph L[ Couche logique ]
    IA[Intent Analyzer]
    CB[Contract Builder + Validation]
    SB[SQL Builder]
  end
  subgraph P[ Couche présentation ]
    VR[Visualization Resolver]
    CW[ChartWidget / KPIWidget]
  end
  CB -- QueryContract --> VR
  CB -- QueryContract --> SB
  VR -- VisualizationSpec --> CW
```

Règle d'or : la couche présentation ne « devine » jamais. Toute décision visuelle est prise par le Visualization Resolver à partir du QueryContract ; le frontend se contente d'exécuter la spec (rôles de colonnes explicites au lieu d'heuristiques de noms).

### 4.3 Placement dans les services existants

| Responsabilité | Service | Emplacement proposé |
|---|---|---|
| Analyse d'intention | ai-copilot-service | `src/services/intent-analyzer.service.ts` (extraction depuis `app.service.ts`) |
| Construction + validation du contrat | ai-copilot-service | `src/services/query-contract.service.ts` |
| Résolution de la visualisation | ai-copilot-service (V1, colocalisée pour éviter un aller-retour réseau) puis service dédié si besoin | `src/services/visualization-resolver.service.ts` |
| Génération SQL à partir du contrat | ai-copilot-service + query-executor-service (lint) | `src/services/sql-builder.service.ts` |
| Exécution et normalisation | query-executor-service | modules existants à créer |
| Types partagés du contrat | `backend/libs/common/contracts` | `query-contract.ts`, `visualization-spec.ts` |

Le contrat partagé vit dans `backend/libs/common/contracts` et est répliqué côté frontend dans `frontend/src/types/` (génération de types à envisager en production).

## 5) Généricité indépendante du domaine

Le moteur est conçu pour n'importe quel sujet et contexte traité par l'application. Cette exigence se traduit par des règles structurelles :

1. **Aucune connaissance métier dans le code du moteur.** `deriveShape`, le SQL Builder, le Visualization Resolver et les validations VAL-* ne référencent que des métadonnées de la couche sémantique : `semanticType` (`measure`, `dimension`, `date`, `identifier`), `dataType`, `formatting`, cardinalités estimées, relations. Aucune liste de mots-clés métier (`vente`, `sales`, `ca`, `montant`, `client`...) ne peut apparaître dans le code du contrat ou de la résolution visuelle. Les heuristiques actuelles de `ChartWidget.vue` (mots-clés `total`, `ca`, `vente`, `sales` pour deviner la colonne valeur) sont précisément l'anti-pattern à éliminer : elles fonctionnent pour un jeu de ventes et échouent sur tout autre domaine.
2. **Le sens vient de la couche sémantique de la datasource.** Un KPI, une mesure ou une dimension n'existent que si l'analyste les a déclarés et validés dans l'éditeur de couche sémantique (`/semantic/:sourceId`). Le moteur agrège ce qui est déclaré, jamais ce qu'il devine depuis des noms de colonnes brutes.
3. **Le secteur n'influence que l'enrichissement, jamais le mécanisme.** Le secteur métier (`SemanticBusinessSector` : ventes/distribution, finance/comptabilité, RH, logistique, production, marketing/CRM, santé, éducation, banque/assurance, immobilier/construction — cf. `frontend/src/types/index.ts`) est une entrée de l'enrichissement sémantique (`McpEnrichRequest.businessSector`) : il oriente la proposition des libellés métier, des KPI candidats et des exemples de questions. Il n'a aucun effet sur la validation du contrat, la génération SQL ou la résolution du composant, qui traitent toutes les datasource avec les mêmes règles.
4. **Les libellés générés sont des gabarits paramétrés par les noms métier déclarés.** Les titres (« Total {mesure} par {dimension} », « Nombre de {entité} distinctes par {dimension} ») utilisent les `businessName` de la couche sémantique et, à défaut, les noms techniques. Ils ne contiennent aucun vocabulaire sectoriel codé en dur.
5. **Le typage des dimensions est déclaré, pas déduit.** Le rôle `categorical`/`temporal` vient du `semanticType` (`date` → temporal, `dimension` → catégoriel) et du `dataType` ; la colonne `sale_date` n'a aucun statut particulier face à `delivery_date`, `hire_date` ou `transaction_date`.
6. **Les tests contractuels couvrent au minimum deux secteurs distincts** (fixtures dans `evals/`), pour prouver qu'aucune règle ne capture accidentellement un vocabulaire d'un seul domaine.

Conséquence de la règle 1 : la conformité est vérifiable mécaniquement — un grep sur le code du moteur ne doit trouver aucun mot du lexique métier français/anglais/arabe sectoriel. Ce contrôle est ajouté aux critères de sortie de la Phase 1.

## 6) Le QueryContract

### 6.1 Schéma

```ts
type AggregationFn = 'sum' | 'avg' | 'count' | 'count_distinct' | 'min' | 'max' | 'ratio';
type DimensionRole = 'categorical' | 'temporal';
type ResultShape = 'scalar' | 'series' | 'matrix';

interface QueryContract {
  traceId: string;
  datasourceId: string;
  metric: {
    source: 'column' | 'kpi';
    technicalName: string;      // colonne mesure ou nom du KPI
    agg: AggregationFn;
    formatting: 'currency' | 'number' | 'percent' | 'integer';
  };
  dimensions: Array<{
    technicalName: string;
    role: DimensionRole;
    temporalGrain?: 'year' | 'quarter' | 'month' | 'day'; // si role = temporal
    sort?: 'asc' | 'desc';
    limitTop?: number;          // ex: top 10 régions
  }>;
  filters: Array<{
    technicalName: string;
    operator: 'eq' | 'neq' | 'in' | 'gt' | 'lt' | 'between' | 'like';
    value: unknown;
  }>;
  shape: ResultShape;          // dérivé, jamais saisi
}
```

### 6.2 Règles par fonction d'agrégation

Chaque fonction d'agrégation porte sa sémantique SQL, ses contraintes de type, son formatage par défaut et son profil d'additivité. Ce profil conditionne à la fois le SQL généré et la cohérence de la visualisation.

| Fonction | Expression SQL générée | Contraintes de type | Formatage par défaut | Additivité |
|---|---|---|---|---|
| `sum` | `SUM(<col>)` | colonne numérique obligatoire | `currency` ou `number` | Additive : la somme des groupes égale le total global ; toute ajout de dimension reste cohérent. |
| `avg` | `AVG(<col>)` | colonne numérique obligatoire ; NULL exclus | `number` (2 décimales) | Non additive : la moyenne des moyennes ≠ moyenne globale. Le KPI scalaire et la série au même grain restent cohérents ; tout changement de grain (drill, roll-up) doit recalculer depuis le grain brut, jamais agréger des moyennes déjà calculées. |
| `count` | `COUNT(<col>)` — valeurs non nulles ; `COUNT(*)` si aucune colonne n'est fournie | toute colonne valide | `integer` | Additive sur les lignes du même périmètre (hors jointures dupliquantes, d'où le lint). |
| `count_distinct` | `COUNT(DISTINCT <col>)` | colonne `identifier` ou `dimension` privilégiée ; `measure` interdit | `integer` | Non additive : la somme des comptes distincts par groupe est ≥ au compte distinct global. Toute représentation multi-dimensions (≥ 2) est signalée à l'utilisateur (Q-WARN-005). |
| `min` / `max` | `MIN(<col>)` / `MAX(<col>)` | numérique ou date | `number`, ou `date` brute | Neutre : cohérent à tout grain. |
| `ratio` | formule du KPI (`a / b`) encapsulée `NULLIF(b, 0)` | KPI validé uniquement (VAL-006) | `percent` | Non additive : recalculée depuis le grain brut à chaque changement de dimension. |

Le titre des visualisations est dérivé de la fonction, pas deviné : `sum` → « Total <mesure> [par <dimension>] » ; `avg` → « <Mesure> moyenne [par <dimension>] » ; `count` → « Nombre de <entité> [par <dimension>] » ; `count_distinct` → « Nombre de <entité> distinctes [par <dimension>] » ; `min`/`max` → « <Mesure> minimale/maximale [par <dimension>] ».

Le SQL Builder traduit chaque entrée du contrat selon cette table ; le Visualization Resolver en dérive le `numberFormat` (`metric.formatting` explicite prime, sinon le défaut de la fonction) et l'étiquette du titre.

### 6.3 Règle de dérivation de la shape (mécanisme central)

La shape est calculée par le Contract Builder, pas par le LLM ni par le frontend :

```ts
function deriveShape(dimensions: ContractDimension[]): ResultShape {
  if (dimensions.length === 0) return 'scalar';
  if (dimensions.length === 1) return 'series';
  return 'matrix';   // 2 dimensions ou plus
}
```

C'est cette fonction qui matérialise le lien dynamique entre la structure de la requête et la famille de représentation :

| Dimensions | Shape | Famille de représentation |
|---|---|---|
| 0 | `scalar` | KPI (KPIWidget) |
| 1 catégorielle | `series` | Barres (triées, top N) |
| 1 temporelle | `series` | Ligne |
| 2 dont ≥ 1 temporelle | `matrix` | Barres groupées ou ligne multi-séries |
| 2 catégorielles | `matrix` | Barres empilées, ou heatmap si cardinalité élevée |
| ≥ 3 | `matrix` | Tableau croisé / table avec tri, après avertissement |

### 6.4 Contraintes de validation (règles métier)

| Code | Règle | Sanction |
|---|---|---|
| `VAL-001` | La mesure doit exister dans la couche sémantique (colonne `measure` ou KPI). | Rejet : message `Q-ERR-001` |
| `VAL-002` | Chaque dimension doit exister et être de type `dimension` ou `date`. | Rejet : `Q-ERR-002` |
| `VAL-003` | Un agrégat unique = au plus une mesure ; toute seconde mesure est ignorée avec avertissement tant que le multi-agrégats n'est pas livré. | Avertissement `Q-WARN-001` |
| `VAL-004` | Contrôles par fonction : `sum`/`avg` exigent une colonne numérique ; `count` s'applique à toute colonne (compte les valeurs non nulles, `COUNT(*)` seulement sans colonne) ; `count_distinct` cible une colonne `identifier`/`dimension` (jamais une `measure`) ; `min`/`max` acceptent numérique ou date ; `avg`/`ratio` refusent les types non numériques. | Rejet : `Q-ERR-003` |
| `VAL-005` | La shape doit être dérivée uniquement par `deriveShape` ; toute incohérence détectée côté exécution (une ligne pour une shape `series`, etc.) produit un avertissement de diagnostic, jamais un changement silencieux de composant. | Avertissement `Q-WARN-002` |
| `VAL-006` | La fonction d'agrégation `ratio` exige un KPI avec `sql_formula` référençant uniquement des entités validées. | Rejet : `Q-ERR-004` |
| `VAL-007` | Cardinalité estimée d'une dimension (statistiques du metadata-service) > seuil configuré (défaut 200) → obligation d'un `limitTop` ou bascule en tableau. | Avertissement `Q-WARN-003` |

Toute erreur de validation court-circuite avant génération SQL : aucun SQL n'est produit pour un contrat invalide, conformément à la politique « pas de données de repli synthétiques ».

## 7) Visualization Resolver

### 7.1 Table de mapping déterministe

Le resolver consomme le contrat et produit une `VisualizationSpec` :

```ts
type ChartComponent = 'kpi' | 'bar' | 'line' | 'stacked_bar' | 'grouped_bar' | 'heatmap' | 'table';

interface VisualizationSpec {
  component: ChartComponent;
  title: string;                      // libellé métier de la mesure + dimensions
  valueColumn: string;                // colonne résultat portant l'agrégat
  labelColumn?: string;               // axe x (dimension 1)
  seriesColumn?: string;              // légende (dimension 2)
  numberFormat: 'currency' | 'number' | 'percent' | 'integer';
  sortDirection: 'asc' | 'desc';
  topN?: number;
  temporalGrain?: 'year' | 'quarter' | 'month' | 'day';
}
```

Règles de résolution (évaluées dans l'ordre) :

1. `shape = scalar` → `component = 'kpi'` ; `valueColumn` = alias de l'agrégat ; pas de label/series.
2. `shape = series`, dimension `temporal` → `line` ; `temporalGrain` propagé (alimente le drill existant de ChartWidget).
3. `shape = series`, dimension `categorical` → `bar` ; tri descendant sur la mesure, `topN` par défaut 10 si cardinalité > 12.
4. `shape = matrix`, une dimension temporelle → `line` multi-séries si la seconde dimension a une cardinalité ≤ 8, sinon `grouped_bar` avec `topN`.
5. `shape = matrix`, aucune temporelle, produit des cardinalités ≤ 8 × 8 → `stacked_bar` ; sinon `heatmap` si la mesure est numérique continue (`avg`/`sum`), sinon `table`.
6. `shape = matrix` avec ≥ 3 dimensions → `table` triée par la mesure décroissante + avertissement `Q-WARN-004` suggérant de réduire le grain.
7. Cas non couvert → `table` (repli explicite, jamais une « belle » visualisation fausse). Un pie chart n'est jamais choisi automatiquement : réservé à la sélection manuelle (limite de lisibilité Gestalt).

### 7.2 Alignement avec l'existant frontend

- `ChartWidget.vue` reçoit la `VisualizationSpec` et supprime progressivement ses heuristiques (`valueColumn` deviné par mots-clés, `timeHierarchyColumns` deviné depuis les en-têtes) : les rôles viennent de la spec ; la détection temporelle ne sert que de repli pour les widgets de tableau de bord enregistrés avant la migration.
- `QueryExecuteResponse` (`frontend/src/types/index.ts`) est étendu : `chartType` est conservé pour compatibilité, et complété par `visualization?: VisualizationSpec` ; le composant choisit selon `visualization.component` quand il est présent.
- `KPIWidget.vue` consomme `component = 'kpi'` : `title` = libellé métier, `value` = valeur unique, `caption` = période/filtres actifs (caption aujourd'hui fixée à « Aucune donnée » par défaut).

## 8) Orchestrateur : pseudo-code

```ts
async function orchestrate(question: string, datasourceId: string, user: AuthContext): Promise<Answer> {
  const layer = await semanticLayer.loadValidated(datasourceId);       // tables, colonnes, KPIs, synonymes, relations
  const intent = analyzeIntent(question, layer);                        // metric | time_series | breakdown + entités matchées
  if (!intent.answerable) return reject('Q-ERR-001', 'Cette question ne peut pas être répondue avec les données disponibles.');

  const draft = buildContractDraft(intent, layer);                      // mesure, dimensions candidates, filtres
  const contract = validateContract(draft, layer);                       // VAL-001..VAL-007 ; lève QueryContractError
  const sql = buildSql(contract, layer);                                // SELECT agg, dims FROM ... JOIN ... WHERE ... GROUP BY ... ORDER BY ... LIMIT
  const linted = await queryExecutor.lint(sql);                         // mots-clés bloqués, LIMIT auto, timeout
  if (!linted.ok) return reject('Q-ERR-005', linted.reason);

  const spec = resolveVisualization(contract);                          // règles 6.1, déterministe
  const executed = await queryExecutor.execute(sql, user);              // lignes normalisées + provenance
  return {
    status: executed.rows.length ? 'ok' : 'empty',
    sql, contract, spec,
    rows: executed.rows,
    narrative: await narrate(executed.rows, contract, spec)             // ancré sur les lignes exécutées uniquement
  };
}

function buildContractDraft(intent: Intent, layer: SemanticLayer): QueryContractDraft {
  const metric = resolveMetric(intent.matched.kpis, intent.matched.columns, layer);   // KPI prioritaire, sinon colonne mesure
  const dims = resolveDimensions(intent, layer);                          // date → temporalGrain si intention time_series
  return { metric, dimensions: dims, filters: resolveFilters(intent, layer) };
}

function resolveVisualization(contract: QueryContract): VisualizationSpec {
  switch (deriveShape(contract.dimensions)) {
    case 'scalar':  return kpiSpec(contract);
    case 'series':  return contract.dimensions[0].role === 'temporal'
                      ? lineSpec(contract) : barSpec(contract);
    case 'matrix':  return matrixSpec(contract);      // règles 4–6 de la section 7.1
  }
}
```

### 8.1 Exemples générés

Les exemples s'appuient sur deux jeux d'essai sectoriels distincts (qui deviendront les fixtures de `evals/`, cf. section 5 règle 6) pour démontrer que les règles produisent exactement les mêmes familles de requêtes et de composants quel que soit le domaine :

- **Jeu d'essai 1 — ventes/distribution** : `sales(sale_id, sale_date, amount, region_id)`, `region(region_id, region_name)`, `customer(customer_id, region_id)`.
- **Jeu d'essai 2 — ressources humaines** : `employee(employee_id, hire_date, salary, department_id)`, `department(department_id, department_name)`.

**Cas A — KPI (0 dimension)**
Question : « Quel est le chiffre d'affaires total ? »
Contrat : metric `{technicalName: 'amount', agg: 'sum', formatting: 'currency'}`, dimensions `[]`, shape `scalar`.
SQL :
```sql
SELECT SUM(s.amount) AS total_amount
FROM sales AS s;
```
Spec : `{component: 'kpi', valueColumn: 'total_amount', numberFormat: 'currency', title: 'Chiffre d'affaires total'}`.

**Cas B — série catégorielle (1 dimension)**
Question : « CA total par région »
Contrat : dimensions `[{technicalName: 'region_name', role: 'categorical', sort: 'desc', limitTop: 10}]`, shape `series`.
SQL :
```sql
SELECT r.region_name AS region_name,
       SUM(s.amount)  AS total_amount
FROM sales AS s
JOIN region AS r ON r.region_id = s.region_id
GROUP BY r.region_name
ORDER BY SUM(s.amount) DESC
LIMIT 10;
```
Spec : `{component: 'bar', labelColumn: 'region_name', valueColumn: 'total_amount', numberFormat: 'currency', sortDirection: 'desc'}`.

**Cas C — série temporelle (1 dimension)**
Question : « Évolution mensuelle du CA »
Contrat : dimensions `[{technicalName: 'sale_date', role: 'temporal', temporalGrain: 'month', sort: 'asc'}]`, shape `series`.
SQL :
```sql
SELECT DATE_TRUNC('month', s.sale_date) AS sale_month,
       SUM(s.amount)                    AS total_amount
FROM sales AS s
GROUP BY DATE_TRUNC('month', s.sale_date)
ORDER BY sale_month ASC;
```
Spec : `{component: 'line', labelColumn: 'sale_month', valueColumn: 'total_amount', temporalGrain: 'month', numberFormat: 'currency'}`.

**Cas D — matrice (2 dimensions)**
Question : « CA par région et par mois »
Contrat : dimensions `[region_name (catégorielle, cardinalité ≤ 8), sale_date→month (temporelle)]`, shape `matrix`.
SQL :
```sql
SELECT r.region_name                          AS region_name,
       DATE_TRUNC('month', s.sale_date)       AS sale_month,
       SUM(s.amount)                          AS total_amount
FROM sales AS s
JOIN region AS r ON r.region_id = s.region_id
GROUP BY r.region_name, DATE_TRUNC('month', s.sale_date)
ORDER BY sale_month ASC, region_name ASC
LIMIT 500;
```
Spec : `{component: 'line', labelColumn: 'sale_month', seriesColumn: 'region_name', valueColumn: 'total_amount', temporalGrain: 'month'}`.

**Cas E — matrice (3 dimensions)**
Question : « CA par région, par mois et par produit »
Contrat : shape `matrix` ; règle 6 → composant `table` + avertissement `Q-WARN-004`.

**Cas F — COUNT sans dimension (KPI)**
Question : « Combien de ventes y a-t-il eu ? »
Contrat : metric `{technicalName: 'sale_id', agg: 'count', formatting: 'integer'}`, dimensions `[]`, shape `scalar`.
SQL :
```sql
SELECT COUNT(s.sale_id) AS total_sales
FROM sales AS s;
```
Spec : `{component: 'kpi', valueColumn: 'total_sales', numberFormat: 'integer', title: 'Nombre de ventes'}`.

**Cas G — COUNT DISTINCT avec une dimension**
Question : « Combien de clients distincts par région ? » (table `customer(customer_id, region_id)`)
Contrat : metric `{technicalName: 'customer_id', agg: 'count_distinct', formatting: 'integer'}`, dimensions `[{technicalName: 'region_name', role: 'categorical'}]`, shape `series`.
SQL :
```sql
SELECT r.region_name                AS region_name,
       COUNT(DISTINCT c.customer_id) AS distinct_customers
FROM customer AS c
JOIN region AS r ON r.region_id = c.region_id
GROUP BY r.region_name
ORDER BY COUNT(DISTINCT c.customer_id) DESC;
```
Spec : `{component: 'bar', labelColumn: 'region_name', valueColumn: 'distinct_customers', numberFormat: 'integer', title: 'Nombre de clients distincts par région'}`.
Avec une seconde dimension (ex. « par région et par mois »), le contrat passe en shape `matrix` et l'avertissement `Q-WARN-005` est attaché : la somme des comptes distincts par groupe sur-estimerait le total global.

**Cas H — AVG mensuel**
Question : « Montant moyen des ventes par mois »
Contrat : metric `{technicalName: 'amount', agg: 'avg', formatting: 'number'}`, dimensions `[{technicalName: 'sale_date', role: 'temporal', temporalGrain: 'month', sort: 'asc'}]`, shape `series`.
SQL :
```sql
SELECT DATE_TRUNC('month', s.sale_date) AS sale_month,
       AVG(s.amount)                    AS avg_amount
FROM sales AS s
GROUP BY DATE_TRUNC('month', s.sale_date)
ORDER BY sale_month ASC;
```
Spec : `{component: 'line', labelColumn: 'sale_month', valueColumn: 'avg_amount', temporalGrain: 'month', numberFormat: 'number', title: 'Montant moyen des ventes par mois'}`.
Le drill temporel (année → trimestre → mois) régénère la requête au grain cible : le roll-up annuel exécute `AVG(s.amount)` sur le grain année, il n'agrège jamais les moyennes mensuelles déjà calculées (non-additivité, section 6.2).

**Cas I — COUNT DISTINCT sur le jeu RH (0 dimension)**
Question : « Combien d'employés actifs ? »
Contrat : metric `{technicalName: 'employee_id', agg: 'count_distinct', formatting: 'integer'}`, dimensions `[]`, shape `scalar`.
SQL :
```sql
SELECT COUNT(DISTINCT e.employee_id) AS total_employees
FROM employee AS e;
```
Spec : `{component: 'kpi', valueColumn: 'total_employees', numberFormat: 'integer', title: 'Nombre d'employés distincts'}`.
Aucune règle du moteur ne mentionne les employés : seuls le `semanticType` (`identifier`) et le `businessName` déclaré (« Employé ») pilotent la validation et le titre.

**Cas J — AVG avec une dimension catégorielle sur le jeu RH**
Question : « Salaire moyen par département »
Contrat : metric `{technicalName: 'salary', agg: 'avg', formatting: 'number'}`, dimensions `[{technicalName: 'department_name', role: 'categorical', sort: 'desc'}]`, shape `series`.
SQL :
```sql
SELECT d.department_name AS department_name,
       AVG(e.salary)     AS avg_salary
FROM employee AS e
JOIN department AS d ON d.department_id = e.department_id
GROUP BY d.department_name
ORDER BY AVG(e.salary) DESC;
```
Spec : `{component: 'bar', labelColumn: 'department_name', valueColumn: 'avg_salary', numberFormat: 'number', title: 'Salaire moyen par département'}`.
Même shape, même composant, même formatage que le Cas B du secteur ventes : la comparaison A↔F/I et B↔J entre les deux jeux d'essai constitue le test de non-régression de la généricité. Le KPI de salaire moyen reste additif par départements pour `sum` (masse salariale) mais pas pour `avg` : le profil d'additivité (section 6.2) provient de la fonction, pas du secteur.

## 9) Interface utilisateur : sélecteurs et preview

- Panneau de composition (DashboardStudioComposer / QueryPreviewPanel existants) : trois sélecteurs alimentés par la couche sémantique — mesure (avec fonction d'agrégation), dimensions (jusqu'à 3, ordonnées), filtres (colonne/opérateur/valeur).
- Toute composition passe par le même Contract Builder que la question en langage naturel : un seul chemin de validation (aucune génération SQL « d'UI » parallèle).
- Preview : le contrat est affiché sous forme lisible (mesure, agrégation, dimensions, filtres), accompagné du SQL généré et d'un aperçu de la visualisation sur un échantillon (LIMIT réduit), avant exécution complète et avant enregistrement du widget.
- La modification manuelle du type de graphique est possible mais bornée à la famille autorisée par la shape (`kpi` ne propose que KPI ; `series` propose bar/line selon le rôle de la dimension ; `matrix` propose stacked/grouped/heatmap/table). Le pie chart reste un choix manuel explicite.

## 10) Gestion des erreurs et messages

Codes et messages utilisateurs (français par défaut, alignés sur les langues `en/fr/ar` de l'enrichissement sémantique) :

| Code | Condition | Message utilisateur |
|---|---|---|
| `Q-ERR-001` | Aucune mesure/KPI exploitable trouvé | « Cette question ne peut pas être répondue avec les données disponibles. Précisez une mesure déclarée dans la couche sémantique de cette source. » |
| `Q-ERR-002` | Dimension inconnue de la couche sémantique | « La découpe demandée « X » n'existe pas dans ce jeu de données. » |
| `Q-ERR-003` | Agrégat incompatible avec le type de la colonne | « Impossible de calculer une somme/moyenne sur une colonne non numérique. » |
| `Q-ERR-004` | Formule de KPI référençant des entités invalides | « Le KPI demandé est mal défini ; contactez l'administrateur de la couche sémantique. » |
| `Q-ERR-005` | SQL refusé par le linter (écriture, timeout...) | « La requête générée a été refusée pour des raisons de sécurité. » |
| `Q-WARN-001` | Plusieurs mesures demandées, seule la première est utilisée | « Une seule mesure est prise en charge pour l'instant ; seule « M » est affichée. » |
| `Q-WARN-002` | Écart entre shape dérivée et résultat exécuté | « La structure du résultat diffère de la représentation prévue ; affichage en tableau. » |
| `Q-WARN-003` | Cardinalité élevée sans limite | « La dimension « X » comporte trop de valeurs ; seules les 10 premières sont affichées. » |
| `Q-WARN-004` | ≥ 3 dimensions | « Trop de niveaux de découpe pour un graphique ; résultat affiché en tableau. Réduisez le nombre de dimensions. » |
| `Q-WARN-005` | `count_distinct` (ou `avg`/`ratio`) demandé avec ≥ 2 dimensions | « Ce calcul (comptage distinct / moyenne) n'est pas additif : la somme des groupes ne correspond pas au total global. Les valeurs par groupe restent exactes. » |

Résultat vide : statut `empty` avec message « Aucune donnée pour cette période / ces filtres », sans donnée synthétique, conformément à `docs/backend-architecture.md` section 2.

## 11) Principe de Gestalt appliqué

L'exigence « obéir à la loi de Gestalt » est traduite en règles vérifiables :

- **Figure/fond** : un seul élément dominant par représentation — pour une shape `scalar`, la valeur du KPI est la figure ; le chrome (bordures, légendes) reste en retrait. Un tableau n'est jamais rendu pour un scalaire.
- **Simplicité / bonne forme** : la shape la plus simple qui représente fidèlement le grain est choisie (barres plutôt que heatmap dès que 2 dimensions catégorielles suffisent).
- **Proximité** : les éléments d'une même catégorie (barres d'une même série, cellules d'une même ligne) sont regroupés visuellement ; les dimensions du contrat correspondent aux groupements visuels affichés.
- **Similarité** : une seule série de données = un seul encodage (une couleur unique) ; plusieurs séries = palette ordonnée, identique d'un widget à l'autre.
- **Clôture et continuité** : la ligne temporelle reste continue (trous explicités), les séries multi-dimensions partagent les axes.
- **Common fate / synchronisation** : requête et visualisation forment un tout : toute mutation du contrat (changement de dimension, de filtre) régénère SQL et spec ensemble, jamais l'un sans l'autre.

Ces règles sont des critères d'acceptation des revues UX (Phase 2) et un chapitre du guide de contribution.

## 12) Plan en 3 phases

### Phase 1 — MVP (base déterministe)
- Contrat partagé (`backend/libs/common/contracts`) + `deriveShape` + validation VAL-001..VAL-004 (support complet des agrégats `sum`, `count`, `count_distinct`, `avg`, `min`, `max` dès cette phase : chaque fonction porte son expression SQL, son formatage et son titre dérivés de la table de la section 6.2, sans exception).
- Resolver V1 : composants `kpi`, `bar`, `line`, `table` uniquement.
- `QueryExecuteResponse` étendu avec `visualization` ; ChartWidget/KPIWidget consomment la spec quand présente (repli heuristique conservé).
- Deux cas d'usage démontrés : Cas A (KPI) et Cas B (barres) de bout en bout.
- Critères de sortie : 0 divergence shape/composant sur la suite de tests contractuels ; preview SQL visible.

### Phase 2 — Itérations
- Dimensions temporelles (`DATE_TRUNC`, grain, drill existant alimenté par `temporalGrain`), matrix 2 dimensions (stacked/grouped multi-séries).
- Sélecteurs UI complets (mesure/dimensions/filtres) passant par le Contract Builder ; preview avec échantillon.
- Codes d'erreur complets (Q-ERR-005, Q-WARN-001..005) et messages localisés.
- Additivité appliquée au drill : le roll-up temporel régénère la requête au grain cible pour `avg`, `count_distinct` et `ratio` (jamais d'agrégation de valeurs déjà agrégées) ; avertissement Q-WARN-005 affiché sur toute représentation multi-dimensions d'une mesure non additive.
- Cardinalités estimées via les statistiques du metadata-service (VAL-007).
- Critères de sortie : Cas C et Cas D démontrés ; messages d'erreur testés ; mutation de contrat régénère SQL + spec.

### Phase 3 — Production
- Migration des widgets existants vers la spec (repli heuristique retiré), heatmap et ≥ 3 dimensions.
- Génération des types frontend depuis `libs/common/contracts` ; tests contractuels automatisés (contrat → SQL → résultats factices → spec attendue) en CI.
- Cache des contrats par question/datasource, observabilité (traceId déjà présent) avec métriques de divergence et taux de rejet par code d'erreur.
- Extension multi-mesures et adaptation Mongo (même contrat, builder différent).

## 13) Livrables et emplacements

| Livrable | Emplacement |
|---|---|
| Présente spécification | `docs/single-aggregate-query-spec.md` |
| Contrat + spec partagés | `backend/libs/common/contracts/query-contract.ts`, `visualization-spec.ts` (à créer) |
| Orchestrateur | `backend/services/ai-copilot-service/src/services/` : `intent-analyzer.service.ts`, `query-contract.service.ts`, `visualization-resolver.service.ts`, `sql-builder.service.ts` (à créer) |
| Consommation frontend | `frontend/src/types/index.ts` (extension), `ChartWidget.vue`, `KPIWidget.vue` (adaptations Phase 2) |
| Tests contractuels | `evals/` (cas A–E comme fixtures) |

## 14) Risques et décisions ouvertes

- Colocaliser le resolver dans ai-copilot-service (V1) versus service dédié : décision différée au moment où un second consommateur (dashboard builder autonome) apparaît.
- Seuil de cardinalité (200 / top 10) : à calibrer sur les jeux de données réels du projet.
- Pie chart interdit en automatique : décision de design Gestalt, à confirmer avec les utilisateurs lors de la Phase 2.
- La compatibilité descendante des widgets existants impose de conserver `chartType` : retirer les heuristiques de repli reste un travail explicite de Phase 3.
