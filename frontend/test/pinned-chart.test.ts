import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freePosition, widgetFromAnswer } from '../src/lib/pinned-chart.ts';

const at = (x: number, y: number, w: number, h: number) => ({ position: { x, y, w, h } });

test('place libre : à gauche, puis à droite, puis dessous', () => {
  assert.deepEqual(freePosition([], 6, 6), { x: 0, y: 0, w: 6, h: 6 });
  assert.deepEqual(freePosition([at(0, 0, 6, 6)], 6, 6), { x: 6, y: 0, w: 6, h: 6 });
  assert.deepEqual(freePosition([at(0, 0, 6, 6), at(6, 0, 6, 6)], 6, 6), { x: 0, y: 6, w: 6, h: 6 });
  assert.deepEqual(freePosition([at(0, 0, 6, 6)], 12, 5), { x: 0, y: 6, w: 12, h: 5 });
});

test('le widget garde la requête et la source, pour pouvoir être rafraîchi', () => {
  const widget = widgetFromAnswer(
    { messageId: 'm1', narrative: 'n', columns: ['a', 'b'], rows: [{ a: 'x', b: 1 }], chartType: 'bar', info: { question: ' Ventes  par marque ', sql: 'SELECT 1', datasourceId: 'ds' } },
    { widgets: [] }
  );
  assert.deepEqual([widget.title, widget.type, widget.query, widget.chartType], ['Ventes par marque', 'chart', 'SELECT 1', 'bar']);
  assert.deepEqual([widget.config.datasourceId, widget.config.sourceMessageId, widget.config.prompt], ['ds', 'm1', ' Ventes  par marque ']);
});
