export interface RenderResult {
  sql: string;
  params: unknown[];
}

const POSTGRES_COMPATIBLE = new Set(['postgresql', 'supabase', 'neon']);

/**
 * Traducteur AskMe-SQL → SQL natif du moteur cible (voir optionCSV_XLSX.md, section 6).
 * Pour PostgreSQL et ses variantes, c'est l'identité.
 *
 * Les autres moteurs sont refusés tant que leur rendu n'existe pas : `node-sql-parser.sqlify`
 * ne traduit pas le sens (MySQL lirait "region" comme une chaîne, T-SQL refuse LIMIT),
 * ce qui donnerait des résultats faux sans erreur.
 */
export function renderSql(askmeSql: string, engine: string, params: unknown[] = []): RenderResult {
  if (POSTGRES_COMPATIBLE.has(engine.toLowerCase())) return { sql: askmeSql, params };
  throw new Error(`Le moteur « ${engine} » n'a pas encore de traducteur de dialecte.`);
}
