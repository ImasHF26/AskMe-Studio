/**
 * Exécute un GraphSpec avec LangGraph.js (plan V3, lot V3-2). Seul fichier qui dépend de l'API LangGraph.
 *
 * L'état AskMe tient dans un seul canal `state`, fusionné champ par champ : même sémantique que `runGraph`.
 * LangGraph apporte le checkpointer (état sauvegardé après chaque nœud, par fil `thread_id`) et la limite de
 * récursion ; les nœuds et les arêtes restent ceux du GraphSpec.
 */
import { Annotation, END as LG_END, START, StateGraph, type BaseCheckpointSaver } from '@langchain/langgraph';
import { randomUUID } from 'node:crypto';
import { END, type GraphSpec, type RunOptions } from './graph';

export interface LangGraphRunOptions extends RunOptions {
  checkpointer?: BaseCheckpointSaver;
  threadId?: string;
}

export async function runWithLangGraph<S extends object>(spec: GraphSpec<S>, initial: S, options: LangGraphRunOptions = {}): Promise<S> {
  const State = Annotation.Root({
    state: Annotation<S>({ reducer: (current, update) => ({ ...current, ...update }), default: () => ({}) as S })
  });
  // Types de LangGraph trop stricts pour des noms de nœuds connus seulement à l'exécution.
  // shortcut: graphe recompilé à chaque appel ; un cache par forme n'a rien changé à la durée mesurée (évals, p50 ≈ 5 ms).
  const graph = new StateGraph(State) as any;
  for (const [name, node] of Object.entries(spec.nodes)) {
    graph.addNode(name, async ({ state }: { state: S }) => {
      const started = Date.now();
      const update = await node(state);
      options.onStep?.({ graph: spec.name, node: name, durationMs: Date.now() - started });
      return { state: update };
    });
  }
  graph.addEdge(START, spec.start);
  for (const [name, edge] of Object.entries(spec.edges)) {
    if (typeof edge === 'string') {
      graph.addEdge(name, edge === END ? LG_END : edge);
    } else {
      graph.addConditionalEdges(name, ({ state }: { state: S }) => {
        const next = edge(state);
        return next === END ? LG_END : next;
      });
    }
  }

  const final = await graph.compile({ checkpointer: options.checkpointer }).invoke(
    { state: initial },
    {
      recursionLimit: options.maxSteps ?? 100,
      // Un fil par exécution : un fil réutilisé fusionnerait l'état de la question précédente.
      ...(options.checkpointer ? { configurable: { thread_id: options.threadId || `${spec.name}:${randomUUID()}` } } : {})
    }
  );
  return final.state as S;
}
