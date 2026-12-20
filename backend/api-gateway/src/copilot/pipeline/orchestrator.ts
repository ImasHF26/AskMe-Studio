/**
 * Choix du moteur des graphes du pipeline (plan V3, lot V3-2).
 *
 * ORCHESTRATOR=builtin (défaut) | langgraph : mêmes nœuds et arêtes, moteur différent. Mesuré sur les évaluations
 * (orchestration seule, sans LLM) : builtin p50 ≈ 0,5 ms, p95 ≈ 15 ms ; langgraph p50 ≈ 5 ms, p95 ≈ 35 ms.
 * LangGraph apporte les points de sauvegarde (checkpointer) ; il n'est utile que si on les active.
 * PIPELINE_CHECKPOINTS=postgres : chaque étape du graphe `generate` est sauvegardée dans PostgreSQL (POSTGRES_URL),
 * pour suivre ou rejouer une question. Le graphe `execute` n'est jamais sauvegardé : son état contient les lignes de
 * résultat. Aucun graphe ne garde d'identifiants de source dans son état.
 */
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { runGraph, type GraphSpec, type RunOptions } from './graph';
import { runWithLangGraph } from './langgraph-runner';

let checkpointer: Promise<BaseCheckpointSaver | undefined> | undefined;

function pipelineCheckpointer(): Promise<BaseCheckpointSaver | undefined> {
  checkpointer ??= (async () => {
    const url = process.env.POSTGRES_URL;
    if (process.env.PIPELINE_CHECKPOINTS !== 'postgres' || !url) return undefined;
    const { PostgresSaver } = await import('@langchain/langgraph-checkpoint-postgres');
    const saver = PostgresSaver.fromConnString(url, { schema: 'langgraph' });
    await saver.setup();
    return saver;
  })().catch((error) => {
    console.warn(`[pipeline] checkpointer PostgreSQL indisponible : ${error instanceof Error ? error.message : error}`);
    return undefined;
  });
  return checkpointer;
}

export function orchestratorName(): 'langgraph' | 'builtin' {
  return process.env.ORCHESTRATOR === 'langgraph' ? 'langgraph' : 'builtin';
}

export async function runPipeline<S extends object>(
  spec: GraphSpec<S>,
  initial: S,
  options: RunOptions & { checkpoint?: boolean } = {}
): Promise<S> {
  if (orchestratorName() === 'builtin') return runGraph(spec, initial, options);
  return runWithLangGraph(spec, initial, {
    ...options,
    checkpointer: options.checkpoint ? await pipelineCheckpointer() : undefined
  });
}
