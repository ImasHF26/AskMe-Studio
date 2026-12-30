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
export type Side = 'top' | 'right' | 'bottom' | 'left';
const facing = (dx: number, dy: number): [Side, Side] =>
  Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ['right', 'left'] : ['left', 'right']) : dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];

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
  const pos = new Map(nodes.map((n) => [n.id, n.position]));
  const edges = relationships.map((r, i) => {
    const a = pos.get(r.fromTableTechnicalName)!;
    const b = pos.get(r.toTableTechnicalName)!;
    const [from, to] = facing(b.x - a.x, b.y - a.y);
    return {
      id: `r${i}`,
      source: r.fromTableTechnicalName,
      target: r.toTableTechnicalName,
      // Côtés qui se font face : sans cela, un lien vers une table placée au-dessus fait une boucle.
      sourceHandle: `s-${from}`,
      targetHandle: `t-${to}`,
      label: cardinalityLabel(r.cardinality)
    };
  });
  return { nodes, edges };
}
