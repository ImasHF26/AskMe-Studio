/**
 * Exécution d'une requête validée (POST /copilot/query/execute), en étapes :
 *
 *   guard ─┬─ pas de source ─────────────────────────────────────────────→ persist
 *          └→ classify ─┬─ hors périmètre ───────────────────────────────→ persist
 *                       └→ retrieve ─┬─ question hors couche ────────────→ persist
 *                                    └→ authorize ─┬─ refusé / moteur absent → persist
 *                                                  └→ run ─┬─ erreur ───────→ persist
 *                                                          └→ forecast → narrate → persist → END
 *
 * `persist` écrit l'historique ; il enregistre aussi le contexte de conversation, sauf après une sortie anticipée
 * (pas de source, hors périmètre), comme avant le découpage.
 */
import type { AuthUser } from '../../auth/auth.service';
import type { DatasourceResolvedContext } from '../../datasources/datasource-manager.service';
import type { SemanticLayerResponse, SemanticSearchHit } from '../../semantic-layer/semantic.types';
import type { SqlValidationResult } from '../sql-security-guard.service';
import type { ExecuteQueryResult, IntentClassificationResult, ScopeValidationResult, SemanticQueryPlan } from '../copilot.types';
import type { ResultRow } from '../../connectors/connector';
import { END, type GraphSpec } from './graph';

export interface ForecastOutcome {
  isForecastRequested: boolean;
  hasSufficientHistory: boolean;
  enrichedRows: ResultRow[];
  enrichedColumns: string[];
  explanation: string;
}

export interface ExecutePorts {
  resolveSession(userId: string, datasourceId?: string, sessionId?: string): { sessionId: string };
  fallback(state: ExecuteState, reason: string, status: ExecuteQueryResult['status'], validation?: SqlValidationResult): ExecuteQueryResult;
  failedValidation(reason: string): SqlValidationResult;
  classify(question: string): IntentClassificationResult;
  getLayer(user: AuthUser, datasourceId: string): Promise<SemanticLayerResponse>;
  search(userId: string, datasourceId: string, question: string, layer: SemanticLayerResponse): Promise<SemanticSearchHit[]>;
  validateScope(question: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[], intent: IntentClassificationResult): ScopeValidationResult;
  planFromSql(question: string, sql: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[]): SemanticQueryPlan | undefined;
  semanticPlan(question: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[]): SemanticQueryPlan | null;
  datasourceContext(userId: string, datasourceId: string): Promise<DatasourceResolvedContext>;
  isApproved(user: AuthUser, datasourceId: string, sql: string): Promise<boolean>;
  validate(sql: string, layer: SemanticLayerResponse, plan?: SemanticQueryPlan): SqlValidationResult;
  supports(type: DatasourceResolvedContext['type']): boolean;
  /** Résout lui-même le contexte de la source : l'état ne contient jamais les identifiants déchiffrés. */
  execute(userId: string, datasourceId: string, sql: string): Promise<{ columns: string[]; rows: ResultRow[] }>;
  forecast(question: string, columns: string[], rows: ResultRow[]): ForecastOutcome;
  narrate(
    question: string,
    rows: ResultRow[],
    columns: string[],
    plan: SemanticQueryPlan | undefined,
    forecastExplanation?: string
  ): Promise<{ narrative: string; warnings: string[] }>;
  assemble(state: ExecuteState): ExecuteQueryResult;
  addHistory(userId: string, question: string, sql: string): Promise<void>;
  saveContext(state: ExecuteState): Promise<void>;
}

export interface ExecuteState {
  user: AuthUser;
  question: string;
  sql: string;
  datasourceId?: string;
  sessionId?: string;
  dashboardId?: string;
  startedAt: number;

  conversationSessionId?: string;
  intent?: IntentClassificationResult;
  layer?: SemanticLayerResponse;
  hits: SemanticSearchHit[];
  plan?: SemanticQueryPlan;
  datasourceType?: DatasourceResolvedContext['type'];
  validation?: SqlValidationResult;
  columns?: string[];
  rows?: ResultRow[];
  forecast?: ForecastOutcome;
  narrative?: { narrative: string; warnings: string[] };
  /** Texte enregistré dans l'historique à la place du SQL (sorties anticipées). */
  historySql?: string;
  /** Sortie anticipée : pas de contexte de conversation enregistré. */
  skipContext?: boolean;
  result?: ExecuteQueryResult;
}

export function initialExecuteState(
  input: Pick<ExecuteState, 'user' | 'question' | 'sql' | 'datasourceId' | 'sessionId' | 'dashboardId'>
): ExecuteState {
  return { ...input, startedAt: Date.now(), hits: [] };
}

const unique = (values: Array<string | undefined>) => Array.from(new Set(values)) as string[];

export function buildExecuteGraph(ports: ExecutePorts): GraphSpec<ExecuteState> {
  const persistIfResult = (next: string) => (state: ExecuteState) => (state.result ? 'persist' : next);
  // Toute erreur après l'autorisation (exécution, prévision, narration) donne un résultat execution_error.
  const executionError = (state: ExecuteState, error: unknown) =>
    ports.fallback(state, `SQL execution failed: ${error instanceof Error ? error.message : 'unknown error'}.`, 'execution_error', state.validation);

  return {
    name: 'execute',
    start: 'guard',
    nodes: {
      guard: (state) => {
        const conversationSessionId = ports.resolveSession(state.user.id, state.datasourceId, state.sessionId).sessionId;
        if (state.datasourceId) return { conversationSessionId };
        const next = { ...state, conversationSessionId };
        return {
          conversationSessionId,
          skipContext: true,
          historySql: state.sql || '[not executed: no datasource]',
          result: ports.fallback(next, 'Aucune source de données n’est sélectionnée. Sélectionnez une source avant d’exécuter une requête.', 'cannot_answer')
        };
      },

      classify: (state) => {
        const intent = ports.classify(state.question);
        if (intent.category === 'IN_SCOPE_BI') return { intent };
        const result = ports.fallback(
          state,
          intent.reason,
          intent.category === 'DESTRUCTIVE_REQUEST' ? 'validation_error' : 'cannot_answer',
          ports.failedValidation(intent.category)
        );
        return {
          intent,
          skipContext: true,
          historySql: state.sql || `[not executed: ${intent.category}]`,
          result: { ...result, warnings: unique([intent.category, intent.reason, intent.reformulation]) }
        };
      },

      retrieve: async (state) => {
        const layer = await ports.getLayer(state.user, state.datasourceId!);
        const hits = await ports.search(state.user.id, state.datasourceId!, state.question, layer);
        const scope = ports.validateScope(state.question, layer, hits, state.intent!);
        if (scope.ok) return { layer, hits };
        const result = ports.fallback({ ...state, layer, hits }, scope.reason, 'cannot_answer', ports.failedValidation(scope.category));
        return {
          layer,
          hits,
          skipContext: true,
          historySql: state.sql || `[not executed: ${scope.category}]`,
          result: { ...result, warnings: unique([scope.category, scope.reason, scope.reformulation]) }
        };
      },

      authorize: async (state) => {
        const layer = state.layer!;
        const plan = ports.planFromSql(state.question, state.sql, layer, state.hits) || ports.semanticPlan(state.question, layer, state.hits) || undefined;
        const { type: datasourceType } = await ports.datasourceContext(state.user.id, state.datasourceId!);
        const approved = await ports.isApproved(state.user, state.datasourceId!, state.sql);
        const validation = approved
          ? ports.validate(state.sql, layer, plan)
          : ports.failedValidation('Ce SQL n’a pas été généré par AskMe pour cette source. Relancez la question pour obtenir une requête validée.');
        const next = { ...state, plan, datasourceType, validation };
        if (!validation.ok) {
          return {
            plan,
            datasourceType,
            validation,
            result: ports.fallback(next, `Query rejected by semantic validation: ${validation.reason || 'unknown validation error'}.`, 'validation_error', validation)
          };
        }
        if (!ports.supports(datasourceType)) {
          return {
            plan,
            datasourceType,
            validation,
            result: ports.fallback(next, `Execution is not yet available for datasource type ${datasourceType}.`, 'cannot_answer', validation)
          };
        }
        return { plan, datasourceType, validation };
      },

      run: async (state) => {
        try {
          // Lecture seule, délai et traduction de dialecte appliqués par QueryExecutionService.
          const executed = await ports.execute(state.user.id, state.datasourceId!, state.sql);
          // Séries lues « des plus récentes » (LIMIT) : remises dans l'ordre chronologique pour les graphiques.
          const rows = /order\s+by\s+period\s+desc\s+limit\s+\d+\s*;?\s*$/i.test(state.sql) ? [...executed.rows].reverse() : executed.rows;
          return { columns: executed.columns, rows };
        } catch (error) {
          return { result: executionError(state, error) };
        }
      },

      forecast: (state) => {
        try {
          const forecast = ports.forecast(state.question, state.columns!, state.rows!);
          return forecast.isForecastRequested && forecast.hasSufficientHistory
            ? { forecast, rows: forecast.enrichedRows, columns: forecast.enrichedColumns }
            : { forecast };
        } catch (error) {
          return { result: executionError(state, error) };
        }
      },

      narrate: async (state) => {
        try {
          const explanation = state.forecast?.isForecastRequested ? state.forecast.explanation : '';
          const narrative = await ports.narrate(state.question, state.rows!, state.columns!, state.plan, explanation || undefined);
          return { narrative, result: ports.assemble({ ...state, narrative }) };
        } catch (error) {
          return { result: executionError(state, error) };
        }
      },

      persist: async (state) => {
        await ports.addHistory(state.user.id, state.question, state.historySql ?? state.sql);
        if (!state.skipContext && state.datasourceId) await ports.saveContext(state);
        return {};
      }
    },
    edges: {
      guard: persistIfResult('classify'),
      classify: persistIfResult('retrieve'),
      retrieve: persistIfResult('authorize'),
      authorize: persistIfResult('run'),
      run: persistIfResult('forecast'),
      forecast: persistIfResult('narrate'),
      narrate: 'persist',
      persist: END
    }
  };
}
