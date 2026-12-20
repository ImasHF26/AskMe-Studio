# Semantic Layer Design

> **État réel (mise à jour décembre 2026).** Chaque élément de la couche sémantique est indexé dans `app_semantic_search_entries` avec deux vecteurs : un vecteur **lexical** (384 dimensions, hachage) et un vecteur **dense** calculé par **bge-m3** (1 024 dimensions, colonne `dense_embedding`, modèle mémorisé dans `dense_model`). La recherche combine 0,7 × dense + 0,3 × lexical, puis applique un MMR. L'enrichissement par l'IA passe par le modèle « semantic » du registre IA, sans envoi d'échantillons de données personnelles, et chaque formule de KPI est validée à la création.

## 1) Purpose
The semantic layer converts raw technical schema into business context that the copilot can trust. It improves SQL quality and reduces hallucinations.

## 2) Data Model

### SemanticTable
- `id`
- `datasource_id`
- `dataset_name`
- `technical_name`
- `business_name`
- `description`
- `table_type` (`fact` or `dimension`)

### SemanticColumn
- `id`
- `semantic_table_id`
- `technical_name`
- `business_name`
- `semantic_type` (`measure`, `dimension`, `date`, `identifier`)
- `data_type`
- `is_nullable`

### SemanticRelationship
- `id`
- `from_table_id`
- `from_column_id`
- `to_table_id`
- `to_column_id`
- `join_type`
- `cardinality` (`1:1`, `1:n`, `n:1`, `n:n`)

### SemanticKPI
- `id`
- `name`
- `sql_formula`
- `description`
- `formatting`
- `grain`

### SemanticSynonym
- `id`
- `term`
- `normalized_term`
- `mapped_entity_type` (`table`, `column`, `kpi`)
- `mapped_entity_id`

## 3) Auto-Generation Workflow
1. Metadata service inspects schema and samples.
2. Heuristics assign initial fact/dimension labels.
3. Column semantic types are inferred.
4. FK patterns infer relationships.
5. KPI templates are proposed (`sum`, `avg`, `count distinct`, ratios).
6. Synonyms are generated from aliases and business terms.
7. Analyst validates and edits before production use.

## 4) Anti-Hallucination Policy
- LLM sees only semantic objects plus approved query templates.
- Query generator cannot reference undefined tables/columns.
- Any unknown field request triggers rejection message:
  - `This question cannot be answered with available data.`

## 5) Query Contract Dependency

Single-aggregate query construction derives its measure, dimensions, and KPI references from the validated semantic objects above. The full contract, validation rules, and visualization mapping are specified in `single-aggregate-query-spec.md`.

## 6) Example Synonyms
- `revenue = sales = chiffre d'affaires`
- `customer = client`
