/**
 * Boucle LLM du Text-to-SQL : un fournisseur propose un SQL, la couche sémantique, la garde et la base le
 * vérifient ; une erreur est renvoyée au même fournisseur (correction), puis on passe au suivant.
 *
 *   init ─┬─ aucun fournisseur ─────────────────────────────→ END
 *         └→ generate ─┬─ pas de SQL ───────────────────────→ next_provider
 *                      └→ check ─┬─ validé ─────────────────→ END
 *                                ├─ erreur, essai restant ──→ generate
 *                                └─ erreur, plus d'essai ───→ next_provider ─┬→ generate
 *                                                                            └→ END
 */
import type { DatasourceResolvedContext } from '../../datasources/datasource-manager.service';
import type { LlmCandidate } from '../../llm/llm-registry.service';
import type { ConversationIntent } from '../../conversation/conversation-memory.service';
import type { SemanticLayerResponse, SemanticSearchHit } from '../../semantic-layer/semantic.types';
import type { SqlValidationResult } from '../sql-security-guard.service';
import type { LlmSqlCandidate, LlmSqlPlanResult, SemanticQueryPlan } from '../copilot.types';
import { END, type GraphSpec } from './graph';

type Usage = Pick<LlmSqlPlanResult, 'provider' | 'model' | 'inputTokens' | 'outputTokens' | 'totalTokens' | 'usageReported' | 'llmLatencyMs'>;

export interface LlmPlanPorts {
  candidates(requested: string): Promise<LlmCandidate[]>;
  requestCandidate(
    candidate: LlmCandidate,
    question: string,
    layer: SemanticLayerResponse,
    hits: SemanticSearchHit[],
    intent: ConversationIntent | undefined,
    previousAttempt: { sql: string; error: string } | undefined
  ): Promise<LlmSqlCandidate>;
  planFromSql(question: string, sql: string, layer: SemanticLayerResponse, hits: SemanticSearchHit[], candidate: LlmSqlCandidate): SemanticQueryPlan | undefined;
  /** Ce que le SQL refusé par planFromSql a de faux, en clair (renvoyé au modèle). */
  rejectionReason?(question: string, sql: string, layer: SemanticLayerResponse): string | undefined;
  validate(sql: string, layer: SemanticLayerResponse, plan: SemanticQueryPlan): SqlValidationResult;
  dryRun(context: DatasourceResolvedContext, sql: string): Promise<{ ok: true } | { ok: false; error: string; sqlError: boolean } | undefined>;
}

export interface LlmPlanState {
  question: string;
  layer: SemanticLayerResponse;
  hits: SemanticSearchHit[];
  requested: string;
  intent?: ConversationIntent;
  maxRepairs: number;
  /** Heure limite (ms) : au-delà, plus aucun nouvel essai. */
  deadline?: number;
  /** Nombre de fournisseurs ; la liste elle-même (clés d'API déchiffrées) reste hors de l'état. */
  providerCount?: number;
  providerIndex: number;
  attempt: number;
  previousAttempt?: { sql: string; error: string };
  candidate?: LlmSqlCandidate;
  usage: Usage;
  warnings: string[];
  /** Issue du dernier contrôle : `retry` (corriger), `next` (fournisseur suivant), `done` (résultat prêt). */
  outcome?: 'retry' | 'next' | 'done';
  result?: LlmSqlPlanResult;
}

/** Nombre de corrections : 0 à 3 ; valeur invalide → 1 (NaN désactiverait toute tentative). */
export function maxRepairsFromEnv(raw: string | undefined): number {
  const value = Number(raw ?? 1);
  return Number.isFinite(value) ? Math.max(0, Math.min(3, Math.trunc(value))) : 1;
}

/** Temps total laissé aux modèles pour une question ; un modèle lent ne doit pas bloquer la réponse. */
export function budgetMsFromEnv(raw: string | undefined): number {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1000 ? value : 45_000;
}

const addTokens = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a || 0) + (b || 0));
/**
 * `datasourceContext` (identifiants déchiffrés) et la liste des fournisseurs (clés d'API) restent dans la fermeture
 * de cet appel : l'état, qui peut être sauvegardé par le checkpointer, n'en garde que des compteurs.
 */
export function buildLlmPlanGraph(ports: LlmPlanPorts, datasourceContext?: DatasourceResolvedContext): GraphSpec<LlmPlanState> {
  let providers: LlmCandidate[] = [];
  const label = (state: LlmPlanState) => {
    const current = providers[state.providerIndex];
    return `${current.provider.name}/${current.model.model}`;
  };
  const expired = (state: LlmPlanState) => state.deadline !== undefined && Date.now() > state.deadline;
  // Échec d'un essai : on corrige tant qu'il reste des essais, sinon fournisseur suivant.
  const failed = (state: LlmPlanState, previousAttempt: { sql: string; error: string }, warning: string): Partial<LlmPlanState> => ({
    previousAttempt,
    warnings: [...state.warnings, warning],
    outcome: state.attempt < state.maxRepairs && !expired(state) ? 'retry' : 'next',
    attempt: state.attempt + 1
  });

  return {
    name: 'llm_plan',
    start: 'init',
    nodes: {
      init: async (state) => {
        if (state.requested === 'static') return { result: { warnings: [] } };
        providers = await ports.candidates(state.requested);
        if (!providers.length) return { result: { warnings: ['LLM Text-to-SQL ignoré : aucun modèle SQL activé (Admin → Modèles IA).'] } };
        return { providerCount: providers.length, providerIndex: 0, attempt: 0, previousAttempt: undefined };
      },

      generate: async (state) => {
        const candidate = await ports.requestCandidate(
          providers[state.providerIndex],
          state.question,
          state.layer,
          state.hits,
          state.intent,
          state.previousAttempt
        );
        let usage = state.usage;
        if (candidate.requestCompleted) {
          // Les tentatives de correction s'additionnent dans le coût suivi par le monitoring.
          const same = usage.provider === candidate.provider && state.attempt > 0;
          usage = {
            provider: candidate.provider,
            model: candidate.model,
            inputTokens: same ? addTokens(usage.inputTokens, candidate.inputTokens) : candidate.inputTokens,
            outputTokens: same ? addTokens(usage.outputTokens, candidate.outputTokens) : candidate.outputTokens,
            totalTokens: same ? addTokens(usage.totalTokens, candidate.totalTokens) : candidate.totalTokens,
            usageReported: candidate.usageReported,
            llmLatencyMs: same ? (usage.llmLatencyMs || 0) + (candidate.llmLatencyMs || 0) : candidate.llmLatencyMs
          };
        }
        if (!candidate.sql) {
          return {
            candidate,
            usage,
            outcome: 'next',
            warnings: candidate.requestCompleted ? state.warnings : [...state.warnings, ...candidate.warnings]
          };
        }
        return { candidate, usage, outcome: undefined, warnings: [...state.warnings, ...candidate.warnings] };
      },

      check: async (state) => {
        const candidate = state.candidate!;
        const plan = ports.planFromSql(state.question, candidate.sql, state.layer, state.hits, candidate);
        if (!plan) {
          const error =
            ports.rejectionReason?.(state.question, candidate.sql, state.layer) ||
            'Le SQL utilise des tables ou colonnes absentes du contexte sémantique fourni.';
          return failed(state, { sql: candidate.sql, error }, `Text-to-SQL ${label(state)}, tentative ${state.attempt + 1} : ${error}`);
        }
        const validation = ports.validate(plan.sql, state.layer, plan);
        if (!validation.ok) {
          const error = validation.reason || 'erreur de validation inconnue';
          return failed(
            state,
            { sql: candidate.sql, error },
            `Candidat Text-to-SQL ${label(state)} rejeté par la validation (tentative ${state.attempt + 1}) : ${error}.`
          );
        }
        // Validation à blanc sur la base réelle : une colonne inexistante est détectée avant d'afficher le SQL.
        if (datasourceContext) {
          const dry = await ports.dryRun(datasourceContext, plan.sql);
          if (dry && !dry.ok && dry.sqlError) {
            return failed(
              state,
              { sql: candidate.sql, error: dry.error },
              `Candidat Text-to-SQL ${label(state)} refusé par la base (tentative ${state.attempt + 1}) : ${dry.error}`
            );
          }
        }
        // Les échecs surmontés intéressent l'exploitant, pas la personne qui pose la question.
        const overcome = state.warnings.filter((warning) => !candidate.warnings.includes(warning));
        if (overcome.length) console.warn(`[Text-to-SQL] ${overcome.join(' | ')}`);
        return {
          outcome: 'done',
          result: {
            plan,
            validation,
            ...state.usage,
            warnings: Array.from(
              new Set([
                ...candidate.warnings,
                ...validation.warnings,
                `Text-to-SQL généré par ${candidate.provider}/${candidate.model} et validé avec la couche sémantique${
                  state.attempt > 0 ? ` après ${state.attempt} correction(s)` : ''
                }.`
              ])
            )
          }
        };
      },

      next_provider: (state) => {
        const providerIndex = state.providerIndex + 1;
        if (providerIndex < (state.providerCount ?? 0) && !expired(state)) return { providerIndex, attempt: 0, previousAttempt: undefined };
        return { result: { ...state.usage, warnings: Array.from(new Set(state.warnings)) } };
      }
    },
    edges: {
      init: (state) => (state.result ? END : 'generate'),
      generate: (state) => (state.outcome === 'next' ? 'next_provider' : 'check'),
      check: (state) => (state.outcome === 'done' ? END : state.outcome === 'retry' ? 'generate' : 'next_provider'),
      next_provider: (state) => (state.result ? END : 'generate')
    }
  };
}
