/**
 * Catalogue des sources proposées (optionCSV_XLSX.md §3 et §10), servi par GET /api/v1/datasources/engines.
 * Le formulaire du frontend est construit à partir de cette liste. Un préréglage (Supabase, Neon…) a un `engine` :
 * la source est enregistrée avec ce type, SSL imposé si `sslRequired`.
 */
import type { EngineId } from './connector';

export interface EngineField {
  key: string;
  label: string;
  required: boolean;
  /** Stocké chiffré avec les identifiants (mot de passe, clé privée, clé JSON). */
  secret?: boolean;
  multiline?: boolean;
  placeholder?: string;
}

export interface EngineDescriptor {
  id: string;
  label: string;
  family: 'relational' | 'warehouse' | 'nosql' | 'file';
  /** direct : AskMe interroge la base ; import : les données sont copiées (fichiers) ; profiling : exploration seule. */
  mode: 'direct' | 'import' | 'profiling';
  queryable: boolean;
  defaultPort?: number;
  fields: EngineField[];
  /** Préréglage : type réellement enregistré (ex. supabase → postgresql). */
  engine?: EngineId;
  sslRequired?: boolean;
  /** Aide affichée sous le formulaire. */
  note?: string;
  /** false : compatibilité supposée, pas encore vérifiée sur un serveur réel. */
  verified?: boolean;
}

const HOST = { key: 'host', label: 'Hôte', required: true };
const PORT = { key: 'port', label: 'Port', required: false };
const DATABASE = { key: 'database', label: 'Base de données', required: true };
const USERNAME = { key: 'username', label: 'Utilisateur (lecture seule)', required: true };
const PASSWORD = { key: 'password', label: 'Mot de passe', required: false, secret: true };

const connectionFields = (withSchema: boolean): EngineField[] => [
  HOST,
  PORT,
  DATABASE,
  ...(withSchema ? [{ key: 'schema', label: 'Schéma', required: true }] : []),
  USERNAME,
  PASSWORD
];

const postgresPreset = (id: string, label: string, note: string, extra: Partial<EngineDescriptor> = {}): EngineDescriptor => ({
  id,
  label,
  family: 'relational',
  mode: 'direct',
  queryable: true,
  defaultPort: 5432,
  fields: connectionFields(true),
  engine: 'postgresql',
  sslRequired: true,
  note,
  ...extra
});

export const ENGINE_CATALOG: EngineDescriptor[] = [
  { id: 'postgresql', label: 'PostgreSQL', family: 'relational', mode: 'direct', queryable: true, defaultPort: 5432, fields: connectionFields(true) },
  postgresPreset('supabase', 'Supabase', 'Hôte db.<projet>.supabase.co (ou pooler en mode session, port 5432). SSL imposé.'),
  postgresPreset('neon', 'Neon', 'Hôte ep-….neon.tech, base et rôle du projet. SSL imposé.'),
  postgresPreset('aurora-postgresql', 'Amazon Aurora / RDS PostgreSQL', 'Point de terminaison du cluster (lecteur de préférence). SSL imposé.'),
  postgresPreset('azure-postgresql', 'Azure Database for PostgreSQL', 'Hôte <serveur>.postgres.database.azure.com. SSL imposé.'),
  postgresPreset('cloudsql-postgresql', 'Google Cloud SQL PostgreSQL', 'Adresse IP publique autorisée (ou Cloud SQL Auth Proxy). SSL imposé.'),
  postgresPreset('timescaledb', 'TimescaleDB', 'Hypertables lues comme des tables PostgreSQL.', { sslRequired: false }),
  postgresPreset('cockroachdb', 'CockroachDB', 'Port 26257, schéma public. Vérifié sur CockroachDB 25.2.', { defaultPort: 26257 }),
  postgresPreset('redshift', 'Amazon Redshift', 'Port 5439. Dialecte proche de PostgreSQL : compatibilité non vérifiée.', { defaultPort: 5439, verified: false }),
  postgresPreset('yugabytedb', 'YugabyteDB', 'Port 5433 (YSQL). Compatibilité non vérifiée.', { defaultPort: 5433, verified: false, sslRequired: false }),
  { id: 'mysql', label: 'MySQL', family: 'relational', mode: 'direct', queryable: true, defaultPort: 3306, fields: connectionFields(false) },
  { id: 'mariadb', label: 'MariaDB', family: 'relational', mode: 'direct', queryable: true, defaultPort: 3306, fields: connectionFields(false) },
  { id: 'sqlserver', label: 'SQL Server', family: 'relational', mode: 'direct', queryable: true, defaultPort: 1433, fields: connectionFields(true) },
  {
    id: 'oracle',
    label: 'Oracle',
    family: 'relational',
    mode: 'direct',
    queryable: true,
    defaultPort: 1521,
    fields: [
      HOST,
      PORT,
      { key: 'database', label: 'Nom de service', required: true, placeholder: 'FREEPDB1' },
      { key: 'schema', label: 'Propriétaire des tables', required: false, placeholder: 'par défaut : l’utilisateur' },
      USERNAME,
      PASSWORD
    ],
    note: 'Oracle 12c ou plus récent. SSL : connexion TCPS.'
  },
  {
    id: 'snowflake',
    label: 'Snowflake',
    family: 'warehouse',
    mode: 'direct',
    queryable: true,
    fields: [
      { key: 'account', label: 'Identifiant de compte', required: true, placeholder: 'monorga-moncompte' },
      { key: 'warehouse', label: 'Entrepôt (warehouse)', required: true },
      DATABASE,
      { key: 'schema', label: 'Schéma', required: true },
      { key: 'role', label: 'Rôle (lecture seule)', required: true },
      { key: 'username', label: 'Utilisateur de type SERVICE', required: true },
      { key: 'privateKey', label: 'Clé privée (PEM)', required: true, secret: true, multiline: true },
      { key: 'privateKeyPass', label: 'Phrase de passe de la clé', required: false, secret: true }
    ],
    note: 'Authentification par paire de clés. Le rôle ne doit avoir que SELECT et USAGE : il est vérifié au test.'
  },
  {
    id: 'bigquery',
    label: 'Google BigQuery',
    family: 'warehouse',
    mode: 'direct',
    queryable: true,
    fields: [
      { key: 'projectId', label: 'Projet', required: true },
      { key: 'dataset', label: 'Dataset', required: true },
      { key: 'location', label: 'Localisation', required: false, placeholder: 'EU' },
      { key: 'maxBytesBilled', label: 'Plafond d’octets facturés par requête', required: false, placeholder: '1000000000' },
      { key: 'serviceAccountKey', label: 'Clé JSON du compte de service', required: true, secret: true, multiline: true }
    ],
    note: 'Compte de service avec les rôles BigQuery Data Viewer et Job User seulement.'
  },
  {
    id: 'clickhouse',
    label: 'ClickHouse',
    family: 'warehouse',
    mode: 'direct',
    queryable: true,
    defaultPort: 8443,
    fields: connectionFields(false),
    note: 'Interface HTTP : 8443 avec SSL, 8123 sans. Compte en readonly = 2 (ou sans restriction : AskMe impose readonly = 2).'
  },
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

/** Types de source interrogeables par un connecteur de la gateway. */
export const QUERYABLE_ENGINES: string[] = ['postgresql', 'mysql', 'mariadb', 'sqlserver', 'oracle', 'snowflake', 'bigquery', 'clickhouse'];

/** Port par défaut d'un type de source (politique d'hôtes, connexion). */
export function defaultPortFor(type: string): number {
  return ENGINE_CATALOG.find((engine) => engine.id === type)?.defaultPort ?? 5432;
}

/** Schéma où vivent les tables, enregistré avec la source (sert au profilage et à l'affichage). */
export function sourceSchemaFor(type: string, config: Record<string, unknown>, credentials: Record<string, unknown>): string {
  const text = (value: unknown) => String(value || '').trim();
  switch (type) {
    case 'mysql':
    case 'mariadb':
      return text(config.database); // le « schéma » MySQL est la base
    case 'sqlserver':
      return text(config.schema) || 'dbo';
    case 'oracle':
      return text(config.schema) || text(credentials.username).toUpperCase();
    case 'snowflake':
      return text(config.schema).toUpperCase();
    case 'bigquery':
      return text(config.dataset);
    case 'clickhouse':
      return text(config.database) || 'default';
    default:
      return text(config.schema);
  }
}
