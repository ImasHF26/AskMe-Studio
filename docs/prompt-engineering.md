# Prompt Engineering and Text-to-SQL Pipeline

## 1) Pipeline
```txt
User Question
  -> Intent Analysis
  -> Semantic Layer Retrieval
  -> Hybrid search in PgVector: 0.7 x bge-m3 embedding + 0.3 x lexical, then MMR
  -> Prompt Construction
  -> Text-to-SQL LLM Generation via the AI registry (chosen model -> default -> others; pause + fallback on HTTP 429)
  -> Guard + EXPLAIN dry-run -> repair loop (TEXT_TO_SQL_MAX_REPAIRS)
  -> Deterministic Semantic Planner Fallback
  -> SQL/Mongo Validation
  -> Secure Execution
  -> Results + Provenance + Narrative (registry "narrative" model) + Forecast (linear regression) + Chart Recommendation
```

## 2) Configuration des fournisseurs et modèles (mise à jour décembre 2026)

Les fournisseurs et modèles sont stockés en base et gérés dans **Administration → Modèles IA**. Le `.env` sert uniquement à amorcer ce registre au **premier** démarrage.

```env
# auto = registre (défaut ★ puis secours par priorité) ; static = planificateur seul
TEXT_TO_SQL_PROVIDER=auto

# Cloud (désactivés automatiquement si la clé vaut « change-me » ou est vide)
GROQ_API_KEY=change-me
GROQ_SQL_MODEL=llama-3.1-8b-instant
OPENROUTER_API_KEY=change-me
OPENROUTER_SQL_MODEL=openai/gpt-4o-mini

# Ollama local (service Docker « ollama », modèles téléchargés par « ollama-init »)
OLLAMA_LOCAL_SQL_MODEL=sqlcoder:7b
OLLAMA_LOCAL_EMBEDDING=bge-m3

# Ollama Cloud
OLLAMA_BASE_CLOUD_API=
OLLAMA_SQL_CLOUD_MODEL=

TEXT_TO_SQL_TIMEOUT_MS=15000
TEXT_TO_SQL_MAX_REPAIRS=1
LLM_RATE_LIMIT_MAX_WAIT_MS=8000
SEMANTIC_HYBRID_DENSE_WEIGHT=0.7
```

Every LLM output is treated as an untrusted SQL candidate. It must pass the same semantic validation as deterministic SQL, then an `EXPLAIN` dry-run. On failure, the exact error is sent back to the model for a repair attempt (configurable). If every model fails or is paused, AskMe falls back to the deterministic semantic planner (confidence capped at 0.5) or refuses with an explanation. The prompt context is compacted before each call to keep the model focused on relevant semantic objects.

Forecast questions: the model is told to return the **history** only; AskMe computes the forecast itself (linear regression, R², CAGR).

## 3) Prompt Template (SQL)
```txt
System:
You are an analytics query generator.
Rules:
1) Use only tables/columns listed in semantic context.
2) Generate read-only SQL.
3) Always include LIMIT <= 500.
4) Never use blocked keywords: DELETE, UPDATE, DROP, ALTER, INSERT, TRUNCATE.
5) If question cannot be answered, output: CANNOT_ANSWER.
6) Never return synthetic rows as a fallback for failed execution.
7) PgVector hits are hints only; SQL may reference only validated semantic objects.
8) Semantic layer language changes business labels/descriptions/synonyms only; technical names and SQL formulas stay unchanged.
9) Return JSON only.
10) Do not use table aliases, subqueries, comments, CTEs, DDL, mutations, or multiple statements.
11) Never use SELECT *; list explicit semantic columns.

Semantic Context:
- Tables: ...
- Columns: ...
- Relationships: ...
- KPIs: ...
- Synonyms: ...

User Question:
{{question}}

Output JSON:
{
  "sql": "...",
  "explanation": "...",
  "confidence": 0.0,
  "used_entities": [],
  "provenance": {
    "table": "...",
    "columns": [],
    "sql_validated": true
  },
  "warnings": []
}
```

## 4) Validation Steps
- SQL parser validation.
- Entity whitelist check against semantic model.
- Read-only keyword enforcement.
- Automatic LIMIT injection if missing.
- Timeout and estimated cost checks.
- Empty result with explicit `cannot_answer`, `validation_error`, or `execution_error` status when validation/execution fails.
- LLM narrative can run only after secure execution and must use only returned rows.

## 5) Retry and Repair Strategy
1. Parse/execute fails.
2. Return bounded error context to LLM.
3. Retry once with stricter instruction.
4. If still invalid, return:
   - `This question cannot be answered with available data.`
5. Do not fabricate chart rows, trend values, top segments, or KPI totals.

## 6) Chart Recommendation Rules
- Time series + continuous date: line/area chart.
- Categorical aggregation: bar chart.
- Part-to-whole: pie chart.
- Multi-metric comparison: grouped bar/scatter.
- Record listing requests: table result with selected non-identifier columns.
- Simple dimension filters: same-table `WHERE` predicates only; relationship joins require explicit semantic relationships.

## 7) Narrative Template
```txt
Summary: <one-line trend>
Key drivers: <top dimensions and values>
Anomalies: <spike/drop + date>
Recommendation: <next action>
```
