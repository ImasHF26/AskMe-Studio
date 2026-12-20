/**
 * Catalogue des sources proposées (optionCSV_XLSX.md §3 et §10), servi par GET /api/v1/datasources/engines.
 * Le formulaire du frontend est construit à partir de cette liste.
 */

export interface EngineField {
  key: 'host' | 'port' | 'database' | 'schema' | 'username' | 'password';
  label: string;
  required: boolean;
  secret?: boolean;
}

export interface EngineDescriptor {
  id: string;
  label: string;
  family: 'relational' | 'nosql' | 'file';
  /** direct : AskMe interroge la base ; import : les données sont copiées (fichiers) ; profiling : exploration seule. */
  mode: 'direct' | 'import' | 'profiling';
  queryable: boolean;
  defaultPort?: number;
  fields: EngineField[];
}

const connectionFields = (withSchema: boolean): EngineField[] => [
  { key: 'host', label: 'Hôte', required: true },
  { key: 'port', label: 'Port', required: false },
  { key: 'database', label: 'Base de données', required: true },
  ...(withSchema ? [{ key: 'schema' as const, label: 'Schéma', required: true }] : []),
  { key: 'username', label: 'Utilisateur (lecture seule)', required: true },
  { key: 'password', label: 'Mot de passe', required: false, secret: true }
];

export const ENGINE_CATALOG: EngineDescriptor[] = [
  { id: 'postgresql', label: 'PostgreSQL', family: 'relational', mode: 'direct', queryable: true, defaultPort: 5432, fields: connectionFields(true) },
  { id: 'mysql', label: 'MySQL', family: 'relational', mode: 'direct', queryable: true, defaultPort: 3306, fields: connectionFields(false) },
  { id: 'mariadb', label: 'MariaDB', family: 'relational', mode: 'direct', queryable: true, defaultPort: 3306, fields: connectionFields(false) },
  { id: 'sqlserver', label: 'SQL Server', family: 'relational', mode: 'direct', queryable: true, defaultPort: 1433, fields: connectionFields(true) },
  {
    id: 'mongodb',
    label: 'MongoDB',
    family: 'nosql',
    mode: 'profiling',
    queryable: false,
    defaultPort: 27017,
    fields: connectionFields(false).map((field) => (field.key === 'host' ? { ...field, label: 'Hôte ou URI' } : field))
  },
  { id: 'file', label: 'Fichier CSV / XLSX', family: 'file', mode: 'import', queryable: true, fields: [] }
];

/** Port par défaut d'un type de source (politique d'hôtes, connexion). */
export function defaultPortFor(type: string): number {
  return ENGINE_CATALOG.find((engine) => engine.id === type)?.defaultPort ?? 5432;
}
