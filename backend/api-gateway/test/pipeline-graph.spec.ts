import { END, GraphSpec, runGraph } from '../src/copilot/pipeline/graph';

type S = { n: number; trail: string[]; done?: boolean };

const counter: GraphSpec<S> = {
  name: 'compteur',
  start: 'inc',
  nodes: {
    inc: (s) => ({ n: s.n + 1, trail: [...s.trail, 'inc'] }),
    finish: async (s) => ({ done: true, trail: [...s.trail, 'finish'] })
  },
  edges: {
    inc: (s) => (s.n < 3 ? 'inc' : 'finish'),
    finish: END
  }
};

describe('runGraph (moteur de graphe du pipeline)', () => {
  it('suit les arêtes conditionnelles jusqu’à END et fusionne les états partiels', async () => {
    const final = await runGraph(counter, { n: 0, trail: [] });
    expect(final).toEqual({ n: 3, trail: ['inc', 'inc', 'inc', 'finish'], done: true });
  });

  it('signale chaque étape avec sa durée', async () => {
    const steps: string[] = [];
    await runGraph(counter, { n: 2, trail: [] }, { onStep: (event) => steps.push(`${event.graph}:${event.node}`) });
    expect(steps).toEqual(['compteur:inc', 'compteur:finish']);
  });

  it('arrête une boucle infinie', async () => {
    const loop: GraphSpec<S> = { ...counter, edges: { inc: 'inc', finish: END } };
    await expect(runGraph(loop, { n: 0, trail: [] }, { maxSteps: 10 })).rejects.toThrow(/10 étapes/);
  });

  it('refuse une arête vers un nœud inconnu', async () => {
    const broken: GraphSpec<S> = { ...counter, edges: { inc: 'absent', finish: END } };
    await expect(runGraph(broken, { n: 0, trail: [] })).rejects.toThrow(/absent/);
  });
});
