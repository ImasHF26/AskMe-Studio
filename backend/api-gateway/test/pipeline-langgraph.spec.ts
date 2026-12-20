import { MemorySaver } from '@langchain/langgraph';
import { END, GraphSpec, runGraph } from '../src/copilot/pipeline/graph';
import { runWithLangGraph } from '../src/copilot/pipeline/langgraph-runner';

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

describe('runWithLangGraph (même GraphSpec, moteur LangGraph)', () => {
  it('donne le même état final et les mêmes étapes que le moteur intégré', async () => {
    const stepsA: string[] = [];
    const stepsB: string[] = [];
    const a = await runGraph(counter, { n: 0, trail: [] }, { onStep: (e) => stepsA.push(e.node) });
    const b = await runWithLangGraph(counter, { n: 0, trail: [] }, { onStep: (e) => stepsB.push(e.node) });
    expect(b).toEqual(a);
    expect(stepsB).toEqual(stepsA);
  });

  it('arrête une boucle infinie', async () => {
    const loop: GraphSpec<S> = { ...counter, edges: { inc: 'inc', finish: END } };
    await expect(runWithLangGraph(loop, { n: 0, trail: [] }, { maxSteps: 10 })).rejects.toThrow();
  });

  it('enregistre chaque étape dans le checkpointer sous le fil donné', async () => {
    const checkpointer = new MemorySaver();
    await runWithLangGraph(counter, { n: 0, trail: [] }, { checkpointer, threadId: 'session-1' });
    const saved = await checkpointer.getTuple({ configurable: { thread_id: 'session-1' } });
    expect(saved?.checkpoint.channel_values).toMatchObject({ state: { n: 3, done: true } });
  });
});
