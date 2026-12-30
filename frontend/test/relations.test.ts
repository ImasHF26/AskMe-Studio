import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardinalityLabel, relationGraph, relationsOf } from '../src/lib/relations.ts';
import type { SemanticRelationship } from '../src/types/index.ts';

const rel = (from: string, to: string, cardinality: SemanticRelationship['cardinality'] = 'n:1', confidence = 1): SemanticRelationship => ({
  fromTableTechnicalName: from,
  fromColumnTechnicalName: `${to}_id`,
  toTableTechnicalName: to,
  toColumnTechnicalName: 'id',
  joinType: 'left',
  cardinality,
  confidence
});
const tables = [
  { technicalName: 'fact_sales', businessName: 'Ventes' },
  { technicalName: 'dim_product', businessName: 'Produit' },
  { technicalName: 'dim_region', businessName: 'Région' },
  { technicalName: 'dim_unused', businessName: 'Sans lien' }
];
const rels = [rel('fact_sales', 'dim_product'), rel('fact_sales', 'dim_region')];

test('la cardinalité est écrite en clair', () => {
  assert.equal(cardinalityLabel('n:1'), 'plusieurs → un');
  assert.equal(cardinalityLabel('1:n'), 'un → plusieurs');
  assert.equal(cardinalityLabel('1:1'), 'un → un');
  assert.equal(cardinalityLabel('n:n'), 'plusieurs ↔ plusieurs');
});

test('schéma en étoile : la table la plus reliée au centre, seules les tables reliées apparaissent', () => {
  const { nodes, edges } = relationGraph(tables, rels);
  assert.deepEqual(nodes.map((n) => n.id), ['fact_sales', 'dim_product', 'dim_region']);
  assert.deepEqual(nodes[0].position, { x: 0, y: 0 });
  assert.equal(nodes[0].label, 'Ventes');
  assert.ok(nodes.slice(1).every((n) => Math.hypot(n.position.x, n.position.y) > 100), 'les autres tables autour du centre');
  assert.deepEqual(edges.map((e) => [e.source, e.target, e.label]), [
    ['fact_sales', 'dim_product', 'plusieurs → un'],
    ['fact_sales', 'dim_region', 'plusieurs → un']
  ]);
});

test('une table inconnue de la couche garde son nom technique', () => {
  const { nodes } = relationGraph(tables, [rel('fact_sales', 'dim_store')]);
  assert.equal(nodes.find((n) => n.id === 'dim_store')?.label, 'dim_store');
});

test('filtrer par table garde les relations où elle apparaît, de chaque côté', () => {
  assert.equal(relationsOf(rels, 'dim_region').length, 1);
  assert.equal(relationsOf(rels, 'fact_sales').length, 2);
  assert.equal(relationsOf(rels, '').length, 2);
});

test('aucune relation : schéma vide', () => {
  assert.deepEqual(relationGraph(tables, []), { nodes: [], edges: [] });
});
