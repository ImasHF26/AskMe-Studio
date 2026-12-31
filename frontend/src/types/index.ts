import type { ChartType } from '../lib/chart';
import type { PipelineStep } from '../services/api/client';

export type UserRole = 'Admin' | 'Analyst' | 'Viewer';

/** `csv` / `excel` : sources alimentées par import de fichier (tables PostgreSQL côté serveur). */
export type DatasourceType =
  | 'postgresql' | 'mysql' | 'mariadb' | 'sqlserver' | 'oracle' | 'snowflake' | 'bigquery' | 'clickhouse'
  | 'mongodb' | 'csv' | 'excel';

/** Entrée du catalogue des sources (GET /datasources/engines) ; `file` = dépôt CSV / XLSX. */
export interface EngineDescriptor {
  id: string;
  label: string;
  family: 'relational' | 'warehouse' | 'nosql' | 'file';
  mode: 'direct' | 'import' | 'profiling';
  queryable: boolean;
  defaultPort?: number;
  fields: Array<{ key: string; label: string; required: boolean; secret?: boolean; multiline?: boolean; placeholder?: string }>;
  /** Préréglage : type réellement enregistré (ex. supabase → postgresql). */
  engine?: string;
  sslRequired?: boolean;
  note?: string;
  verified?: boolean;
}

export const isImportedDatasource = (type: DatasourceType) => type === 'csv' || type === 'excel';
/** Text-to-SQL disponible : PostgreSQL et fichiers importés ; MongoDB reste en profilage seul. */
export const isQueryableDatasource = (type: DatasourceType) => type !== 'mongodb';

export interface FileImportOptions {
  delimiter?: string;
  header: boolean;
}

export interface FileImportReport {
  format: 'csv' | 'excel';
  fileName: string;
  encoding?: string;
  delimiter?: string;
  tables: Array<{
    name: string;
    sourceName: string;
    rowCount: number;
    columns: Array<{
      name: string;
      originalName: string;
      type: string;
      example: string | null;
      /** Rôle mesuré par l'EDA (absent des imports antérieurs). */
      role?: 'dimension' | 'measure' | 'date' | 'identifier' | 'attribute';
      profile?: { empty: number; missingMarkers: number; distinct: number; distinctCapped: boolean; outliers?: number };
      derivedFrom?: { column: string; kind: 'tranche'; edges: number[] };
    }>;
    eda?: { totalRowsExcluded: number; duplicateRows?: number; derivedColumns: string[] };
  }>;
  warnings: string[];
}
/** 'auto', 'static' ou identifiant de modèle du registre (« groq::llama-3.1-8b-instant »). */
export type TextToSqlProvider = string;

/** Modèle proposé dans une liste déroulante (GET /copilot/providers, /llm/models). */
export interface PublicLlmModel {
  id: string;
  label: string;
  model: string;
  providerId: string;
  providerName: string;
  isDefault: boolean;
  status: 'ready' | 'cooldown';
  statusMessage?: string;
}

export interface CopilotModelConfiguration {
  defaultTextToSqlProvider: TextToSqlProvider;
  sqlModels: PublicLlmModel[];
  semanticModels: PublicLlmModel[];
  narrativeModels: PublicLlmModel[];
}

export type LlmPurpose = 'sql' | 'narrative' | 'semantic' | 'embedding';

export interface LlmProviderView {
  id: string;
  name: string;
  kind: 'openai' | 'ollama';
  baseUrl: string;
  enabled: boolean;
  priority: number;
  timeoutMs: number;
  hasApiKey: boolean;
  apiKeyHint: string;
  coolingDownUntil: string | null;
  lastError: string | null;
}

export interface LlmModelView {
  id: string;
  providerId: string;
  model: string;
  label: string;
  purposes: LlmPurpose[];
  defaultFor: LlmPurpose[];
  enabled: boolean;
  inputPricePerMillion: number | null;
  outputPricePerMillion: number | null;
  dimensions: number | null;
}

export interface Datasource {
  id: string;
  name: string;
  type: DatasourceType;
  createdAt: string;
  schema?: string;
}

export interface QueryGenerateResponse {
  traceId?: string;
  status: 'ok' | 'cannot_answer';
  sql: string;
  language: 'sql';
  canExecute: boolean;
  confidence: number;
  reasoning: string;
  usedEntities?: QueryEntity[];
  provenance?: QueryProvenance;
  warnings?: string[];
  /** llm : SQL du modèle validé ; heuristic : requête de secours (à vérifier) ; memory : réponse issue de la conversation. */
  answerSource?: 'llm' | 'heuristic' | 'memory';
}

export interface QueryExecuteResponse {
  status?: 'ok' | 'cannot_answer' | 'validation_error' | 'execution_error';
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  chartType: ChartType;
  /** Pourquoi ce graphique : règle de lisibilité appliquée au résultat. */
  chartReason?: string;
  visualization?: VisualizationSpec;
  contract?: QueryContractPayload;
  warningsList?: QueryContractIssue[];
  narrative: string;
  executionMs: number;
  confidence?: number;
  usedEntities?: QueryEntity[];
  provenance?: QueryProvenance;
  warnings?: string[];
}

export interface QueryEntity {
  type: 'table' | 'column' | 'kpi';
  name: string;
  technicalName?: string;
}

export interface QueryProvenance {
  datasourceId?: string;
  retrieval?: Array<{
    entityType: string;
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

export interface ChatAnswerInfo {
  traceId?: string;
  feedbackScore?: 1 | -1;
  question: string;
  sql: string;
  status?: QueryExecuteResponse['status'] | QueryGenerateResponse['status'];
  chartType?: QueryExecuteResponse['chartType'];
  chartReason?: string;
  confidence?: number;
  reasoning?: string;
  executionMs?: number;
  rowsCount?: number;
  columns?: string[];
  rows?: Array<Record<string, string | number | null>>;
  datasourceId?: string;
  warnings?: string[];
  usedEntities?: QueryEntity[];
  provenance?: QueryProvenance;
  answerSource?: QueryGenerateResponse['answerSource'];
  /** Étapes du pipeline reçues en flux (génération puis exécution). */
  steps?: PipelineStep[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  answerInfo?: ChatAnswerInfo;
  result?: QueryExecuteResponse;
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
  messages: ChatMessage[];
}

// Aligné sur les types sémantiques produits par la gateway.
export type SemanticType =
  | 'measure'
  | 'dimension'
  | 'date'
  | 'identifier'
  | 'attribute'
  | 'technical_date'
  | 'boolean_flag'
  | 'sensitive'
  | 'unknown';
export type SemanticTableType = 'fact' | 'dimension' | 'unknown';
export type SemanticProposalSource = 'metadata' | 'heuristic' | 'ai' | 'user';
export type SemanticKpiFormatting = 'currency' | 'number' | 'percent' | 'integer';
export type SemanticLayerLanguage = 'en' | 'fr' | 'ar' | 'auto';
export type SemanticBusinessSector =
  | 'general'
  | 'sales_distribution'
  | 'finance_accounting'
  | 'human_resources'
  | 'logistics_supply_chain'
  | 'manufacturing_production'
  | 'marketing_crm'
  | 'healthcare'
  | 'education_training'
  | 'banking_insurance'
  | 'real_estate_construction';

export interface SemanticColumn {
  id: string;
  technicalName: string;
  businessName: string;
  semanticType: SemanticType;
  dataType: string;
  isNullable: boolean;
}

export interface SemanticTable {
  id: string;
  technicalName: string;
  businessName: string;
  description: string;
  tableType: SemanticTableType;
  columns: SemanticColumn[];
}

export interface SemanticKpi {
  id: string;
  name: string;
  sqlFormula: string;
  description: string;
  formatting: string;
}

export interface SemanticSynonym {
  id: string;
  term: string;
  mappedValue: string;
}

export interface SemanticRelationship {
  fromTableTechnicalName: string;
  fromColumnTechnicalName: string;
  toTableTechnicalName: string;
  toColumnTechnicalName: string;
  joinType: 'inner' | 'left';
  cardinality: '1:1' | '1:n' | 'n:1' | 'n:n';
  confidence: number;
}

export interface SemanticLayer {
  tables: SemanticTable[];
  kpis: SemanticKpi[];
  synonyms: SemanticSynonym[];
  relationships: SemanticRelationship[];
  /** Questions suggérées par l'IA à partir de la couche ; l'accueil du copilote les propose. */
  questions?: string[];
}

export interface SemanticTableProposal {
  technicalName: string;
  businessName: string;
  description: string;
  tableType: SemanticTableType;
  confidence: number;
  source: SemanticProposalSource;
}

export interface SemanticColumnProposal {
  tableTechnicalName: string;
  technicalName: string;
  businessName: string;
  semanticType: SemanticType;
  dataType: string;
  isNullable: boolean;
  confidence: number;
  source: SemanticProposalSource;
  warnings?: string[];
}

export interface SemanticKpiProposal {
  id?: string;
  name: string;
  sqlFormula: string;
  description: string;
  formatting: SemanticKpiFormatting;
  confidence: number;
  source: 'heuristic' | 'ai' | 'user';
}

export interface SemanticSynonymProposal {
  term: string;
  mappedValue: string;
  confidence: number;
  source: 'heuristic' | 'ai' | 'user';
}

export interface SemanticProposal {
  datasourceId: string;
  confidence: number;
  tables: SemanticTableProposal[];
  columns: SemanticColumnProposal[];
  kpis: SemanticKpiProposal[];
  synonyms: SemanticSynonymProposal[];
  relationships: SemanticRelationship[];
  warnings: string[];
  questions?: string[];
}

export type DashboardWidgetType = 'kpi' | 'chart' | 'table' | 'text';
export type DashboardChartType = ChartType;

export interface DashboardWidgetPosition {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DashboardWidget {
  id: string;
  dashboardId: string;
  title: string;
  type: DashboardWidgetType;
  position: DashboardWidgetPosition;
  query: string;
  chartType: DashboardChartType;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Dashboard {
  id: string;
  datasourceId: string;
  name: string;
  description: string;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  widgets: DashboardWidget[];
}

/* ------------------------------------------------------------------ */
/* Query contract & visualization spec (mirror of backend/libs/common  */
/* contracts — see docs/single-aggregate-query-spec.md). Keep both     */
/* sides in sync until type generation is wired (spec Phase 3).        */
/* ------------------------------------------------------------------ */

export type ContractAggregationFn = 'sum' | 'avg' | 'count' | 'count_distinct' | 'min' | 'max' | 'ratio';
export type ContractDimensionRole = 'categorical' | 'temporal';
export type ContractResultShape = 'scalar' | 'series' | 'matrix';
export type ContractTemporalGrain = 'year' | 'quarter' | 'month' | 'day';
export type DashboardNumberFormat = SemanticKpiFormatting;

export interface QueryContractMetric {
  source: 'column' | 'kpi';
  technicalName: string;
  agg: ContractAggregationFn;
  formatting?: DashboardNumberFormat;
  tableTechnicalName?: string;
}

export interface QueryContractDimension {
  technicalName: string;
  role: ContractDimensionRole;
  tableTechnicalName?: string;
  temporalGrain?: ContractTemporalGrain;
  sort?: 'asc' | 'desc';
  limitTop?: number;
}

export interface QueryContractFilters {
  technicalName: string;
  operator: 'eq' | 'neq' | 'in' | 'gt' | 'lt' | 'between' | 'like';
  value: unknown;
  tableTechnicalName?: string;
}

export interface QueryContractPayload {
  traceId: string;
  datasourceId: string;
  metric: QueryContractMetric;
  dimensions: QueryContractDimension[];
  filters?: QueryContractFilters[];
  shape?: ContractResultShape;
}

export type VisualizationComponent =
  | 'kpi'
  | 'bar'
  | 'line'
  | 'stacked_bar'
  | 'grouped_bar'
  | 'heatmap'
  | 'table';

export interface VisualizationSpec {
  component: VisualizationComponent;
  title: string;
  valueColumn: string;
  labelColumn?: string;
  seriesColumn?: string;
  numberFormat: DashboardNumberFormat;
  sortDirection: 'asc' | 'desc';
  topN?: number;
  temporalGrain?: ContractTemporalGrain;
  additiveWarning?: boolean;
}

export interface QueryContractIssue {
  code:
    | 'Q-ERR-001'
    | 'Q-ERR-002'
    | 'Q-ERR-003'
    | 'Q-ERR-004'
    | 'Q-ERR-005'
    | 'Q-WARN-001'
    | 'Q-WARN-002'
    | 'Q-WARN-003'
    | 'Q-WARN-004'
    | 'Q-WARN-005';
  message: string;
}
