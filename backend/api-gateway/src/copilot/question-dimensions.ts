/**
 * Contrôle d'un SQL face à la question, avec le seul vocabulaire de la couche sémantique (noms, synonymes, KPI) :
 * aucun mot propre à un métier. Un doute n'est jamais un refus : une expression inconnue de la couche est ignorée.
 */
import type { SemanticColumn, SemanticLayerResponse, SemanticTable } from '../semantic-layer/semantic.types';

export interface RequestedDimension {
  /** Mots de la question qui désignent la dimension. */
  phrase: string;
  /** Colonnes possibles : une seule suffit. */
  columns: Array<{ table: SemanticTable; column: SemanticColumn }>;
}

const ARTICLES = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'de', 'des', 'du', 'd', 'the', 'chaque', 'each']);
// Un axe temporel s'écrit de plusieurs façons (date_trunc, extract, dimension calendrier) : il n'est pas vérifié ici.
const TEMPORAL = /\b(an|annee|annuel|year|mois|month|mensuel|trimestre|quarter|semaine|week|jour|day|date|periode|period|temps|time)\b/;
const YEAR = /\b(?:19|20)\d{2}\b/g; // « entre 2024 et 2025 » parle de temps sans dire « année »
const TABLE_PREFIX = /^(dim|fact|fct|d|f|tbl|ref|referentiel)\s+/;
const LABEL_WORDS = /\b(nom|name|libelle|label|intitule|title|titre)\b/g;

const words = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word));

/** Forme comparable d'un nom : sans accent, articles ni pluriel. */
export const comparable = (value: string) => words(value).filter((word) => !ARTICLES.has(word)).join(' ');
const withoutLabel = (value: string) => value.replace(LABEL_WORDS, ' ').replace(/\s+/g, ' ').trim();
const unqualified = (name: string) => name.split('.').pop() || name;

/** La question porte sur un axe de temps. */
export const mentionsTime = (question: string) =>
  question.search(YEAR) >= 0 ||
  /\b(evolution|tendance|trend|prevision|prevoir|predire|forecast)\b/.test(words(question).join(' ')) || TEMPORAL.test(words(question).join(' '));

function dimensionNames(layer: SemanticLayerResponse) {
  const names = new Map<string, RequestedDimension['columns']>();
  const add = (name: string, table: SemanticTable, column: SemanticColumn) => {
    const key = comparable(name);
    if (!key) return;
    const known = names.get(key) || [];
    if (!known.some((item) => item.column === column)) names.set(key, [...known, { table, column }]);
  };
  for (const table of layer.tables) {
    const dimensions = table.columns.filter((column) => column.semanticType === 'dimension');
    for (const column of dimensions) {
      for (const name of [column.technicalName, column.businessName]) {
        add(name, table, column);
        add(withoutLabel(comparable(name)), table, column);
      }
      for (const synonym of layer.synonyms) {
        if ([column.technicalName, column.businessName].some((name) => comparable(name) === comparable(synonym.mappedValue))) {
          add(synonym.term, table, column);
        }
      }
      if (table.tableType === 'dimension') {
        for (const name of [unqualified(table.technicalName), table.businessName]) add(comparable(name).replace(TABLE_PREFIX, ''), table, column);
      }
    }
  }
  return names;
}

/** Dimensions citées après « par », « by », « selon », « empilé par », puis « et ». */
export function requestedDimensions(question: string, layer: SemanticLayerResponse): RequestedDimension[] {
  const names = dimensionNames(layer);
  const tokens = words(question);
  const found: RequestedDimension[] = [];
  let grouping = false;
  for (let i = 0; i < tokens.length; i += 1) {
    if (['par', 'per', 'by', 'selon', 'suivant'].includes(tokens[i])) grouping = true;
    else if (!(grouping && ['et', 'and', 'puis'].includes(tokens[i]))) continue;
    const next = tokens.slice(i + 1).filter((word, index, all) => !(ARTICLES.has(word) && all.slice(0, index).every((w) => ARTICLES.has(w))));
    for (let size = Math.min(4, next.length); size > 0; size -= 1) {
      const phrase = next.slice(0, size).filter((word) => !ARTICLES.has(word)).join(' ');
      const columns = names.get(phrase);
      if (!columns) continue;
      if (!TEMPORAL.test(phrase) && !found.some((item) => item.phrase === phrase)) found.push({ phrase, columns });
      break;
    }
  }
  return found;
}

const identifiersOf = (sql: string) => new Set(sql.replace(/'[^']*'/g, ' ').match(/[\p{L}_][\p{L}\p{N}_]*/gu)?.map((name) => name.toLowerCase()) || []);

/** Dimensions demandées mais absentes du regroupement (vide pour un SQL sans agrégat : une liste ne regroupe pas). */
export function missingDimensions(question: string, sql: string, layer: SemanticLayerResponse): string[] {
  const requested = requestedDimensions(question, layer);
  if (!requested.length || !/\b(sum|avg|count|min|max)\s*\(/i.test(sql)) return [];
  if (!/\bgroup\s+by\b/i.test(sql)) return requested.map((item) => item.phrase);
  // Le regroupement peut citer une position ou un alias : les colonnes du SELECT comptent aussi (hors agrégats, WHERE et JOIN).
  const select = sql.match(/\bselect\b([\s\S]*?)\bfrom\b/i)?.[1]?.replace(/\b(sum|avg|count|min|max)\s*\([^()]*\)/gi, ' ') || '';
  const groupBy = sql.match(/\bgroup\s+by\b([\s\S]*?)(?:\bhaving\b|\border\s+by\b|\blimit\b|;|$)/i)?.[1] || '';
  const used = identifiersOf(`${select} ${groupBy}`);
  return requested.filter((item) => !item.columns.some(({ column }) => used.has(column.technicalName.toLowerCase()))).map((item) => item.phrase);
}

/** Taux d'une période à l'autre. « évolution » seule demande une courbe ; « évolution en % », un taux. */
export const asksForChange = (question: string) => {
  const text = words(question).join(' ');
  return /\b(variation|variance|croissance|ecart|growth)\b/.test(text) || (/\bevolution\b/.test(text) && /%|\b(pourcentage|pourcent|taux)\b/.test(`${question} ${text}`));
};

/** Années citées dans la question quand le SQL n'en filtre ni n'en regroupe aucune : il compterait toutes les périodes. */
export function ignoredYears(question: string, sql: string): string[] {
  const years = Array.from(new Set(question.match(YEAR) ?? []));
  if (sql.search(YEAR) >= 0) return [];
  // Noms de colonnes sans leur table (« dim_date.month » n'est pas une année) ni les extractions plus fines que l'année.
  const grouped = /\bgroup\s+by\b/i.test(sql)
    ? sql.split(/\bfrom\s+(?![^(]*\))/i)[0].concat(sql.match(/\bgroup\s+by\b[\s\S]*/i)![0])
        .replace(/\bextract\s*\(\s*(?!year)\w+[^)]*\)/gi, ' ').replace(/(?:"[^"]+"|\w+)\s*\./g, ' ')
    : '';
  return /year|annee|date/.test(words(grouped).join(' ')) ? [] : years;
}

/** Mesure nommée dans la question (colonne, KPI ou synonyme) alors que le SQL n'agrège que d'autres mesures. */
export function unrelatedMeasure(question: string, sql: string, layer: SemanticLayerResponse): string | undefined {
  const text = ` ${comparable(question)} `;
  const mentions = (name: string) => {
    const key = comparable(name);
    return key.length > 1 && text.includes(` ${key} `);
  };
  const mentionedAs = (...names: string[]) =>
    names.some(mentions) ||
    layer.synonyms.some((synonym) => mentions(synonym.term) && names.some((name) => comparable(name) === comparable(synonym.mappedValue)));

  const measures = layer.tables.flatMap((table) => table.columns.filter((column) => column.semanticType === 'measure'));
  const expected = new Set<string>();
  const labels = new Set<string>();
  for (const column of measures) {
    if (!mentionedAs(column.technicalName, column.businessName)) continue;
    expected.add(column.technicalName.toLowerCase());
    labels.add(column.businessName);
  }
  for (const kpi of layer.kpis) {
    if (!mentionedAs(kpi.name)) continue;
    const formula = identifiersOf(kpi.sqlFormula);
    const columns = measures.filter((column) => formula.has(column.technicalName.toLowerCase()));
    if (!columns.length) return undefined; // KPI de comptage : rien à comparer
    columns.forEach((column) => expected.add(column.technicalName.toLowerCase()));
    labels.add(kpi.name);
  }
  if (!expected.size) return undefined;
  const aggregated = identifiersOf(Array.from(sql.matchAll(/\b(?:sum|avg|min|max)\s*\(([^()]*)\)/gi), (match) => match[1]).join(' '));
  const used = measures.filter((column) => aggregated.has(column.technicalName.toLowerCase()));
  return used.length && !used.some((column) => expected.has(column.technicalName.toLowerCase())) ? Array.from(labels).join(' ou ') : undefined;
}
