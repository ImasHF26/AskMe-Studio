/** Onglet « Relations » de la couche sémantique : cardinalité lisible et schéma en étoile des jointures. */
import type { SemanticRelationship } from '../types';

const CARDINALITY: Record<SemanticRelationship['cardinality'], string> = {
  'n:1': 'plusieurs → un',
  '1:n': 'un → plusieurs',
  '1:1': 'un → un',
  'n:n': 'plusieurs ↔ plusieurs'
};
export const cardinalityLabel = (cardinality: SemanticRelationship['cardinality']) => CARDINALITY[cardinality] || cardinality;

export const relationsOf = (relationships: SemanticRelationship[], table: string) =>
  table ? relationships.filter((r) => r.fromTableTechnicalName === table || r.toTableTechnicalName === table) : relationships;

const RADIUS = 260;

/**
 * Table la plus reliée au centre, les autres sur un cercle autour : la forme naturelle d'un schéma en étoile.
 * shortcut: un flocon profond (dimensions de dimensions) reste lisible mais pas optimal ; passer à un vrai algorithme
 * de placement (dagre, elk) si des sources à plusieurs niveaux apparaissent.
 */
export function relationGraph(tables: Array<{ technicalName: string; businessName: string }>, relationships: SemanticRelationship[]) {
  const degree = new Map<string, number>();
  for (const r of relationships) {
    for (const t of [r.fromTableTechnicalName, r.toTableTechnicalName]) degree.set(t, (degree.get(t) || 0) + 1);
  }
  const ids = [...degree.keys()].sort((a, b) => degree.get(b)! - degree.get(a)!);
  const label = (id: string) => tables.find((t) => t.technicalName === id)?.businessName || id;
  const nodes = ids.map((id, i) => {
    const angle = ((i - 1) / Math.max(ids.length - 1, 1)) * 2 * Math.PI - Math.PI / 2;
    const position = i === 0 ? { x: 0, y: 0 } : { x: Math.round(RADIUS * Math.cos(angle)), y: Math.round(RADIUS * Math.sin(angle)) };
    return { id, label: label(id), position };
  });
  const edges = relationships.map((r, i) => ({
    id: `r${i}`,
    source: r.fromTableTechnicalName,
    target: r.toTableTechnicalName,
    label: cardinalityLabel(r.cardinality)
  }));
  return { nodes, edges };
}
