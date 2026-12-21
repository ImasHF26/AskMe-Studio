import type { ChartType } from './chart-advisor';
import type {
  SemanticColumn,
  SemanticKpi,
  SemanticRelationship,
  SemanticSearchEntityType,
  SemanticTable,
  SemanticType
} from '../semantic-layer/semantic.types';

/**
 * Choix du modèle Text-to-SQL : 'auto' (ordre du registre), 'static' (sans LLM), un identifiant de modèle du
 * registre (« groq::llama-3.1-8b-instant ») ou un nom de fournisseur historique (« groq », « openrouter », « ollama »).
 */
export type TextToSqlProvider = string;
/** Identifiant du fournisseur qui a produit le SQL (id du registre). */
export type LlmTextToSqlProvider = string;

export type IntentCategory =
  | 'IN_SCOPE_BI'
  | 'OUT_OF_SCOPE'
  | 'INSUFFICIENT_CONTEXT'
  | 'DESTRUCTIVE_REQUEST'
  | 'UNSUPPORTED_ANALYSIS';

export interface IntentClassificationResult {
  category: IntentCategory;
  reason: string;
  reformulation: string;
}

export interface ScopeValidationResult extends IntentClassificationResult {
  ok: boolean;
}

export interface QueryEntity {
  type: 'table' | 'column' | 'kpi';
  name: string;
  technicalName?: string;
}

export interface QueryProvenance {
  datasourceId?: string;
  retrieval?: Array<{
    entityType: SemanticSearchEntityType;
    entityName: string;
    score: number;
  }>;
  table?: {
    businessName: string;
    technicalName: string;
  };
  metric?: string;
  kpi?: string;
  columns: Array<{
    businessName: string;
    technicalName: string;
    semanticType: SemanticType;
  }>;
  sqlValidated: boolean;
  validationReason?: string;
}

export interface GenerateQueryResult {
  traceId?: string;
  status: 'ok' | 'cannot_answer';
  sql: string;
  language: 'sql';
  canExecute: boolean;
  confidence: number;
  reasoning: string;
  usedEntities: QueryEntity[];
  provenance: QueryProvenance;
  warnings: string[];
  /** Origine de la réponse : modèle LLM validé, planificateur heuristique de secours, ou mémoire de conversation. */
  answerSource?: 'llm' | 'heuristic' | 'memory';
}

export interface ExecuteQueryResult {
  status: 'ok' | 'cannot_answer' | 'validation_error' | 'execution_error';
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  chartType: ChartType;
  /** Règle de visualisation appliquée, affichée sous le graphique. */
  chartReason?: string;
  narrative: string;
  executionMs: number;
  confidence: number;
  usedEntities: QueryEntity[];
  provenance: QueryProvenance;
  warnings: string[];
}

export interface SemanticQueryFilter {
  table?: SemanticTable;
  column: SemanticColumn;
  value: string;
}

export interface SemanticQueryPlan {
  intent: 'metric' | 'time_series' | 'breakdown' | 'list_records';
  sql: string;
  confidence: number;
  reasoning: string;
  table: SemanticTable;
  metricAlias: string;
  metricFormula: string;
  matchedKpi?: SemanticKpi;
  measureColumn?: SemanticColumn;
  selectedColumns?: SemanticColumn[];
  dimensionTable?: SemanticTable;
  dimensionColumn?: SemanticColumn;
  dateColumn?: SemanticColumn;
  dateGranularity?: 'day' | 'month' | 'year';
  filters?: SemanticQueryFilter[];
  joinRelationship?: SemanticRelationship;
}

export interface BusinessIntent {
  entity?: string;
  groupByEntities?: string[];
  metric?: string;
  /** La question nomme la mesure (montant, chiffre d'affaires, marge…) : pas de substitution par la quantité. */
  metricExplicit?: boolean;
  aggregation?: 'sum' | 'avg' | 'count';
  ranking?: boolean;
  sort?: 'asc' | 'desc';
  topN?: number;
}

export interface SemanticJoinSelection {
  table: SemanticTable;
  labelColumn: SemanticColumn;
  sourceColumn: SemanticColumn;
  targetColumn: SemanticColumn;
  relationship?: SemanticRelationship;
}

export interface BusinessIntentDimensionSelection {
  table: SemanticTable;
  labelColumn: SemanticColumn;
  sourceColumn: SemanticColumn;
  targetColumn: SemanticColumn;
  relationship?: SemanticRelationship;
}

export interface LlmSqlCandidate {
  provider: LlmTextToSqlProvider;
  model: string;
  requestCompleted?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  usageReported?: boolean;
  llmLatencyMs?: number;
  sql: string;
  intent?: SemanticQueryPlan['intent'];
  confidence: number;
  reasoning: string;
  warnings: string[];
}

export interface LlmSqlPlanResult {
  plan?: SemanticQueryPlan;
  validation?: any;
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  usageReported?: boolean;
  llmLatencyMs?: number;
  warnings: string[];
}

export interface ChatSessionSummary {
  id: string;
  datasourceId?: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSessionDetail extends ChatSessionSummary {
  messages: Array<Record<string, unknown>>;
}
