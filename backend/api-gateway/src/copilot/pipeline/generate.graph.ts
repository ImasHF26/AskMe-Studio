/**
 * Génération d'une requête (POST /copilot/query/generate), en étapes :
 *
 *   context ─┬─ réponse issue de la mémoire / pas de source ──→ END
 *            └→ classify ─┬─ hors périmètre ─────────────────→ END
 *                         └→ retrieve ─┬─ question hors couche ─→ END
 *                                      └→ plan ─┬─ aucun plan ──→ END
 *                                               └→ validate ─┬─ refusé ──→ END
 *                                                            └→ finalize → END
 *
 * Le nœud `plan` choisit le plan déterministe (« intention métier ») ou appelle la boucle LLM (llm-plan.graph.ts).
 * Chaque sortie anticipée remplit `result` ; les arêtes testent ce champ.
 */
import type { AuthUser } from '../../auth/auth.service';
import type { DatasourceResolvedContext } from '../../datasources/datasource-manager.service';
import type { ConversationContext, ConversationIntent } from '../../conversation/conversation-memory.service';
import type { FollowUpResolution } from '../../conversation/conversation-context-resolver.service';
import type { SemanticLayerResponse, SemanticSearchHit } from '../../semantic-layer/semantic.types';
import type { SqlValidationResult } from '../sql-security-guard.service';
import type {
  GenerateQueryResult,
  IntentClassificationResult,
  LlmSqlPlanResult,
  ScopeValidationResult,
  SemanticQueryPlan,
  TextToSqlProvider
} from '../copilot.types';
import { END, type GraphSpec } from './graph';

export interface MonitoringUsage {
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  usageReported: boolean;
  llmLatencyMs?: number;
}

export type GenerateResult = GenerateQueryResult & { monitoringUsage?: MonitoringUsage };

export interface GeneratePorts {
  resolveSession(userId: string, datasourceId?: string, sessionId?: string): { sessionId: string; warning?: string };
  getContext(sessionId: string): Promise<ConversationContext | null | undefined>;
  resolveFollowUp(question: string, context: ConversationContext | null | undefined): FollowUpResolution;
  saveMemoryAnswer(state: GenerateState, answer: string): Promise<void>;
  classify(question: string): IntentClassificationResult;
  getLayer(user: AuthUser, datasourceId: string): Promise<SemanticLayerResponse>;
  search(userId: string, datasourceId: string, question: string, layer: SemanticLayerResponse): Promise<SemanticSearchHit[]>;
  validateScope(question: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[], intent: IntentClassificationResult): ScopeValidationResult;
  invalidResult(datasourceId: string, scope: IntentClassificationResult | ScopeValidationResult, warnings: string[]): GenerateResult;
  preferBusinessPlan(question: string, layer: SemanticLayerResponse, inherited?: ConversationIntent): boolean;
  semanticPlan(question: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[]): SemanticQueryPlan | null;
  llmPlan(
    question: string,
    layer: SemanticLayerResponse,
    hits: SemanticSearchHit[],
    provider: TextToSqlProvider | undefined,
    inherited: ConversationIntent | undefined,
    context: DatasourceResolvedContext | undefined
  ): Promise<LlmSqlPlanResult>;
  /** SQL d'une question très proche déjà posée (cache sémantique), revalidé ensuite comme un SQL de modèle. */
  cachedPlan(userId: string, datasourceId: string, question: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[]): Promise<SemanticQueryPlan | null>;
  cacheSql(userId: string, datasourceId: string, question: string, sql: string): Promise<void>;
  datasourceContext(userId: string, datasourceId: string): Promise<DatasourceResolvedContext | undefined>;
  validate(sql: string, layer: SemanticLayerResponse, plan: SemanticQueryPlan): SqlValidationResult;
  saveContext(state: GenerateState): Promise<void>;
  result(kind: 'no_datasource' | 'memory' | 'no_plan' | 'invalid' | 'ok', state: GenerateState): GenerateResult;
}

export interface GenerateState {
  user: AuthUser;
  question: string;
  datasourceId?: string;
  provider?: TextToSqlProvider;
  sessionId?: string;
  dashboardId?: string;

  conversationSessionId?: string;
  conversationWarnings: string[];
  previousContext?: ConversationContext | null;
  followUp?: FollowUpResolution;
  effectiveQuestion: string;
  inheritedIntent?: ConversationIntent;
  intent?: IntentClassificationResult;
  layer?: SemanticLayerResponse;
  hits: SemanticSearchHit[];
  providerMode?: string;
  deterministicPlan?: SemanticQueryPlan | null;
  llmPlan?: LlmSqlPlanResult;
  plan?: SemanticQueryPlan | null;
  usedSemanticFallback?: boolean;
  planningWarnings: string[];
  monitoringUsage?: MonitoringUsage;
  validation?: SqlValidationResult;
  result?: GenerateResult;
}

export function initialGenerateState(input: Pick<GenerateState, 'user' | 'question' | 'datasourceId' | 'provider' | 'sessionId' | 'dashboardId'>): GenerateState {
  return { ...input, conversationWarnings: [], effectiveQuestion: input.question, hits: [], planningWarnings: [] };
}

const SEMANTIC_FALLBACK_WARNING =
  'Le modèle Text-to-SQL n’a pas fourni de SQL exploitable ; AskMe a généré une requête de secours à partir de la couche sémantique.';

const CACHE_NOTICE = 'SQL repris d’une question très proche déjà posée (cache sémantique), puis revalidé.';

export function buildGenerateGraph(ports: GeneratePorts): GraphSpec<GenerateState> {
  const stopIfResult = (next: string) => (state: GenerateState) => (state.result ? END : next);

  return {
    name: 'generate',
    start: 'context',
    nodes: {
      context: async (state) => {
        const session = ports.resolveSession(state.user.id, state.datasourceId, state.sessionId);
        const base: Partial<GenerateState> = {
          conversationSessionId: session.sessionId,
          conversationWarnings: session.warning ? [session.warning] : []
        };
        if (!state.datasourceId) return { ...base, result: ports.result('no_datasource', { ...state, ...base }) };

        const previousContext = await ports.getContext(session.sessionId);
        const followUp = ports.resolveFollowUp(state.question, previousContext);
        if (followUp.isFollowUp) console.log(`[conversation-context] follow-up detected: ${session.sessionId}`);
        const next = { ...state, ...base, previousContext, followUp, inheritedIntent: followUp.inheritedIntent };

        if (followUp.action === 'answer_from_memory' && followUp.answer) {
          await ports.saveMemoryAnswer(next, followUp.answer);
          return { ...next, result: ports.result('memory', next) };
        }
        if (followUp.action === 'reuse_context_generate_sql' && followUp.resolvedQuestion) {
          console.log(`[conversation-context] context reused for SQL: ${session.sessionId}`);
          return { ...next, effectiveQuestion: followUp.resolvedQuestion };
        }
        return next;
      },

      classify: (state) => {
        const intent = ports.classify(state.effectiveQuestion);
        if (intent.category !== 'IN_SCOPE_BI') {
          return { intent, result: ports.invalidResult(state.datasourceId!, intent, state.conversationWarnings) };
        }
        return { intent };
      },

      retrieve: async (state) => {
        const layer = await ports.getLayer(state.user, state.datasourceId!);
        const hits = await ports.search(state.user.id, state.datasourceId!, state.effectiveQuestion, layer);
        const scope = ports.validateScope(state.effectiveQuestion, layer, hits, state.intent!);
        if (!scope.ok) return { layer, hits, result: ports.invalidResult(state.datasourceId!, scope, state.conversationWarnings) };
        return { layer, hits };
      },

      plan: async (state) => {
        const layer = state.layer!;
        const providerMode = String(state.provider || process.env.TEXT_TO_SQL_PROVIDER || 'auto').trim();
        const deterministicPlan =
          providerMode === 'static' && ports.preferBusinessPlan(state.effectiveQuestion, layer, state.inheritedIntent)
            ? ports.semanticPlan(state.effectiveQuestion, layer, state.hits)
            : null;
        // Cache seulement en mode automatique hors suivi : un modèle choisi doit répondre lui-même, un suivi dépend du contexte.
        const cachedPlan =
          !deterministicPlan && providerMode === 'auto' && !state.followUp?.isFollowUp
            ? await ports.cachedPlan(state.user.id, state.datasourceId!, state.effectiveQuestion, layer, state.hits).catch(() => null)
            : null;
        const llmPlan: LlmSqlPlanResult = deterministicPlan || cachedPlan
          ? { warnings: cachedPlan ? [CACHE_NOTICE] : [] }
          : await ports.llmPlan(
              state.effectiveQuestion,
              layer,
              state.hits,
              state.provider,
              state.inheritedIntent,
              await ports.datasourceContext(state.user.id, state.datasourceId!).catch(() => undefined)
            );
        const plan = deterministicPlan || cachedPlan || llmPlan.plan || ports.semanticPlan(state.effectiveQuestion, layer, state.hits);
        const usedSemanticFallback = providerMode !== 'static' && !deterministicPlan && !cachedPlan && !llmPlan.plan && Boolean(plan);
        const planningWarnings = Array.from(new Set([...llmPlan.warnings, ...(usedSemanticFallback ? [SEMANTIC_FALLBACK_WARNING] : [])]));
        const monitoringUsage: MonitoringUsage = llmPlan.provider
          ? {
              provider: llmPlan.provider,
              model: llmPlan.model || 'unknown',
              inputTokens: llmPlan.inputTokens,
              outputTokens: llmPlan.outputTokens,
              totalTokens: llmPlan.totalTokens,
              usageReported: llmPlan.usageReported ?? false,
              llmLatencyMs: llmPlan.llmLatencyMs
            }
          : cachedPlan
            ? { provider: 'semantic-cache', model: 'semantic-cache', usageReported: false }
            : { provider: 'semantic', model: deterministicPlan ? 'business-intent' : 'semantic-fallback', usageReported: false };
        const next = { ...state, providerMode, deterministicPlan, llmPlan, plan, usedSemanticFallback, planningWarnings, monitoringUsage };
        return plan ? next : { ...next, result: ports.result('no_plan', next) };
      },

      validate: (state) => {
        const validation =
          state.llmPlan?.plan && state.llmPlan.validation ? state.llmPlan.validation : ports.validate(state.plan!.sql, state.layer!, state.plan!);
        const next = { ...state, validation };
        return validation.ok ? { validation } : { validation, result: ports.result('invalid', next) };
      },

      finalize: async (state) => {
        await ports.saveContext(state);
        if (state.llmPlan?.plan && !state.followUp?.isFollowUp) {
          void ports.cacheSql(state.user.id, state.datasourceId!, state.effectiveQuestion, state.llmPlan.plan.sql).catch(() => undefined);
        }
        return { result: ports.result('ok', state) };
      }
    },
    edges: {
      context: stopIfResult('classify'),
      classify: stopIfResult('retrieve'),
      retrieve: stopIfResult('plan'),
      plan: stopIfResult('validate'),
      validate: stopIfResult('finalize'),
      finalize: END
    }
  };
}
