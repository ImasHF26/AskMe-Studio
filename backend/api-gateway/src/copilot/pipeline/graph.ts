/**
 * Graphe d'étapes du pipeline Text-to-SQL (plan V3, lot V3-1).
 *
 * Un nœud lit l'état et renvoie les champs qu'il change ; une arête désigne le nœud suivant, directement ou selon
 * l'état. La même description sert au moteur intégré ci-dessous et à LangGraph (lot V3-2) : le comportement ne dépend
 * pas du moteur. La fusion remplace chaque champ (pas de réducteur), comme le canal par défaut de LangGraph.
 */
export const END = '__end__';

export type NodeFn<S> = (state: S) => Partial<S> | Promise<Partial<S>>;
export type Edge<S> = string | ((state: S) => string);

export interface GraphSpec<S> {
  name: string;
  start: string;
  nodes: Record<string, NodeFn<S>>;
  edges: Record<string, Edge<S>>;
}

export interface StepEvent {
  graph: string;
  node: string;
  durationMs: number;
}

export interface RunOptions {
  onStep?: (event: StepEvent) => void;
  maxSteps?: number;
}

export async function runGraph<S extends object>(spec: GraphSpec<S>, initial: S, options: RunOptions = {}): Promise<S> {
  const maxSteps = options.maxSteps ?? 100;
  let state = initial;
  let current = spec.start;
  for (let step = 0; current !== END; step += 1) {
    if (step >= maxSteps) throw new Error(`Graphe ${spec.name} : plus de ${maxSteps} étapes, boucle probable.`);
    const node = spec.nodes[current];
    if (!node) throw new Error(`Graphe ${spec.name} : nœud inconnu « ${current} ».`);
    const started = Date.now();
    state = { ...state, ...(await node(state)) };
    options.onStep?.({ graph: spec.name, node: current, durationMs: Date.now() - started });
    const edge = spec.edges[current];
    if (edge === undefined) throw new Error(`Graphe ${spec.name} : aucune arête après « ${current} ».`);
    current = typeof edge === 'function' ? edge(state) : edge;
  }
  return state;
}
