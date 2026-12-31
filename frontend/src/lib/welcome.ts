/** Accueil du chat : suggestions et compteurs tirés de la couche sémantique de la source active. */
import type { SemanticColumn, SemanticLayer } from '../types';

type Lang = 'fr' | 'en';

const TEMPLATES: Record<Lang, { monthly: (k: string) => string; top: (d: string, k: string) => string; by: (k: string, d: string) => string; forecast: (k: string) => string; total: (m: string) => string }> = {
  fr: {
    monthly: (k) => `${k} par mois`,
    top: (d, k) => `Top 5 ${d} par ${k}`,
    by: (k, d) => `${k} par ${d}`,
    forecast: (k) => `${k} : prévision sur les 3 prochains mois`,
    total: (m) => `Total ${m}`
  },
  en: {
    monthly: (k) => `${k} by month`,
    top: (d, k) => `Top 5 ${d} by ${k}`,
    by: (k, d) => `${k} by ${d}`,
    forecast: (k) => `${k}: 3-month forecast`,
    total: (m) => `Total ${m}`
  }
};

// Au milieu d'une phrase : « Volume vendu » → « volume vendu », mais « CA net » reste « CA net ».
const inner = (label: string) => (/^\p{Lu}{2}/u.test(label) ? label : label.charAt(0).toLocaleLowerCase() + label.slice(1));

const named = (columns: SemanticColumn[], types: string[]) =>
  [...new Set(columns.filter((c) => types.includes(c.semanticType) && c.businessName.trim()).map((c) => c.businessName.trim()))];

/** Jusqu'à quatre questions qui s'appuient uniquement sur ce que la couche déclare (KPI, dimensions, dates). */
export function sourceSuggestions(layer: SemanticLayer, locale: string): string[] {
  const t = TEMPLATES[locale === 'en' ? 'en' : 'fr'];
  const columns = layer.tables.flatMap((table) => table.columns);
  const measures = layer.kpis.length
    ? layer.kpis.map((kpi) => kpi.name.trim()).filter(Boolean)
    : named(columns, ['measure']).map((m) => t.total(inner(m)));
  const dims = named(columns, ['dimension', 'attribute']);
  const hasDate = columns.some((c) => c.semanticType === 'date');
  const [k1, k2 = k1] = measures;
  const [d1, d2 = d1] = dims;
  if (!k1) return [];
  const out = [
    hasDate && t.monthly(k1),
    d1 && t.top(inner(d1), inner(k1)),
    d2 && t.by(k2, inner(d2)),
    hasDate && t.forecast(k1)
  ].filter((q): q is string => Boolean(q));
  return [...new Set(out)];
}

/** Accueil : les questions que l'IA a tirées de la couche, sinon des modèles remplis avec ses mesures et dimensions. */
export function welcomeSuggestions(layer: SemanticLayer, locale: string): string[] {
  return layer.questions?.length ? layer.questions.slice(0, 4) : sourceSuggestions(layer, locale);
}

export const layerStats = (layer: SemanticLayer) => ({
  tables: layer.tables.length,
  kpis: layer.kpis.length,
  synonyms: layer.synonyms.length,
  relationships: layer.relationships.length
});
