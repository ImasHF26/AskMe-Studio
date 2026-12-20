import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSse, readEventStream } from '../src/services/api/sse.ts';

test('parseSse découpe les événements complets et garde le reste', () => {
  const { events, rest } = parseSse('event: step\ndata: {"node":"plan"}\n\nevent: result\ndata: {"sql"');
  assert.deepEqual(events, [{ event: 'step', data: { node: 'plan' } }]);
  assert.equal(rest, 'event: result\ndata: {"sql"');
});

test('readEventStream rassemble des morceaux coupés au milieu d’un événement', async () => {
  const chunks = ['event: step\nda', 'ta: {"node":"retrieve","durationMs":3}\n\nevent: res', 'ult\ndata: {"sql":"SELECT 1"}\n\n'];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
      controller.close();
    }
  });
  const seen: Array<{ event: string; data: unknown }> = [];
  await readEventStream(body, (e) => seen.push(e));
  assert.deepEqual(seen, [
    { event: 'step', data: { node: 'retrieve', durationMs: 3 } },
    { event: 'result', data: { sql: 'SELECT 1' } }
  ]);
});
