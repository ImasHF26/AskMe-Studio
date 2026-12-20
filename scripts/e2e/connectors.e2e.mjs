// Même jeu de données sur PostgreSQL et sur chaque autre moteur : mêmes chiffres (optionCSV_XLSX.md §12.2).
// E2E_ENGINES=mysql,oracle… limite les moteurs comparés (PostgreSQL, la référence, est toujours joué).
// Pré-requis :
//  - bases « connecteurs » chargées avec seed-connectors.mjs (voir scripts/e2e/README.md) ;
//  - gateway compilée (dist) et démarrée avec TZ=UTC, TEXT_TO_SQL_PROVIDER=static, ADMIN_EMAILS=admin@askme.test.
import { createRequire } from 'node:module';

const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const HOST = process.env.E2E_DB_HOST || '127.0.0.1';
const ENGINES = {
  postgresql: { port: Number(process.env.E2E_PG_PORT || 5432), schema: 'public' },
  // MySQL 8.4 (caching_sha2_password) exige TLS ; le conteneur de test a un certificat auto-signé.
  mysql: { port: Number(process.env.E2E_MYSQL_PORT || 3306), ssl: true, sslRejectUnauthorized: false },
  mariadb: { port: Number(process.env.E2E_MARIADB_PORT || 3307) },
  // Chiffrement par défaut ; le conteneur de test a un certificat auto-signé.
  sqlserver: { port: Number(process.env.E2E_SQLSERVER_PORT || 1433), schema: 'dbo', sslRejectUnauthorized: false },
  // Tables du propriétaire CX dans le service FREEPDB1 (Oracle 23ai Free).
  oracle: { port: Number(process.env.E2E_ORACLE_PORT || 1521), database: 'FREEPDB1', schema: 'CX' },
  clickhouse: { port: Number(process.env.E2E_CLICKHOUSE_PORT || 8123) },
  // Préréglage « CockroachDB » : enregistré comme une source PostgreSQL (serveur de test non sécurisé).
  cockroachdb: { type: 'postgresql', port: Number(process.env.E2E_COCKROACH_PORT || 26257), schema: 'public' }
};
const selected = process.env.E2E_ENGINES ? process.env.E2E_ENGINES.split(',').map((e) => e.trim()) : Object.keys(ENGINES);
for (const engine of Object.keys(ENGINES)) if (engine !== 'postgresql' && !selected.includes(engine)) delete ENGINES[engine];
const typeOf = (engine) => ENGINES[engine].type || engine;
const has = (engine) => Boolean(ENGINES[engine]);
const credentials = { username: 'lecteur_cx', password: 'lecteur_cx' };
const require = createRequire(new URL('../../backend/api-gateway/package.json', import.meta.url));
const { getConnector } = require('./dist/connectors/index.js');
const { QueryExecutionService } = require('./dist/copilot/query-execution.service.js');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const call = async (method, path, body, token) => {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
};
const configFor = (engine) => {
  const { port, type: _type, ...rest } = ENGINES[engine];
  return { host: HOST, port, database: 'connecteurs', ...rest };
};
const show = (value, n) => String(JSON.stringify(value)).slice(0, n);
// Nombres comparés à 1e-6 près (précision des DECIMAL différente selon le moteur), le reste à l'identique.
const same = (a, b) => JSON.stringify(a, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)) ===
  JSON.stringify(b, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));

const sorted = (rows) => [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

// AskMe-SQL : un cas par ligne du tableau de traduction (§6.1).
const QUERIES = {
  total: 'SELECT SUM("montant") AS "total", COUNT(*) AS "n" FROM "ventes" LIMIT 1',
  par_region_avec_null:
    'SELECT "clients"."region" AS "region", SUM("ventes"."montant") AS "total" FROM "ventes" JOIN "clients" ON "ventes"."client_id" = "clients"."id" GROUP BY "clients"."region" ORDER BY "total" DESC LIMIT 10',
  ...Object.fromEntries(
    ['day', 'week', 'month', 'quarter', 'year'].map((unit) => [
      `serie_${unit}`,
      `SELECT date_trunc('${unit}', "date_vente") AS period, SUM("montant") AS "total" FROM "ventes" GROUP BY period ORDER BY period DESC LIMIT 30`
    ])
  ),
  top5_produits:
    'SELECT "produits"."nom" AS "produit", SUM("ventes"."montant") AS "total" FROM "ventes" JOIN "produits" ON "ventes"."produit_id" = "produits"."id" GROUP BY "produits"."nom" ORDER BY "total" DESC LIMIT 5',
  filtre_ilike:
    'SELECT "produits"."categorie" AS "categorie", SUM("ventes"."quantite") AS "quantite" FROM "ventes" JOIN "produits" ON "ventes"."produit_id" = "produits"."id" WHERE "produits"."categorie" ILIKE \'%INFO%\' GROUP BY "produits"."categorie" LIMIT 10',
  having_round_distinct_nulls:
    'SELECT "canal" AS "canal", ROUND(AVG("montant"), 2) AS "panier", COUNT(DISTINCT "client_id") AS "clients" FROM "ventes" GROUP BY "canal" HAVING COUNT(*) > 10 ORDER BY "canal" ASC LIMIT 10',
  extract_case:
    'SELECT EXTRACT(YEAR FROM "date_vente") AS "annee", EXTRACT(QUARTER FROM "date_vente") AS "trimestre", SUM(CASE WHEN "quantite" >= 3 THEN "montant" ELSE 0 END) AS "gros" FROM "ventes" GROUP BY 1, 2 ORDER BY 1, 2 LIMIT 20',
  cast_ratio:
    'SELECT "canal" AS "canal", ROUND(CAST(SUM("quantite") AS numeric) / NULLIF(COUNT(*), 0), 4) AS "moyenne" FROM "ventes" GROUP BY "canal" ORDER BY "canal" DESC LIMIT 10',
  cast_colon:
    'SELECT ROUND(SUM("montant")::numeric / NULLIF(SUM("quantite"), 0), 4) AS "prix_moyen" FROM "ventes" LIMIT 1',
  // BETWEEN, IN et « AND ( » sont refusés en amont par la validation sémantique ; couverts par dialect-render.spec.
  plage_isnull:
    'SELECT COUNT(*) AS "n" FROM "ventes" WHERE "date_vente" >= \'2024-03-01\' AND "date_vente" <= \'2024-06-30\' AND "canal" IS NULL LIMIT 1',
  apostrophe:
    'SELECT COUNT(*) AS "n" FROM "clients" WHERE "ville" = \'Fès\' OR "nom" = \'l\'\'inconnu\' LIMIT 1'
};
const QUESTIONS = ['chiffre d affaires total', 'montant par region', 'montant par mois', 'quantite par categorie', 'montant par canal'];

// --- Compte Admin (SQL écrit à la main autorisé) -----------------------------------
const admin =
  (await call('POST', '/auth/register', { email: 'admin@askme.test', password: 'Password123!', fullName: 'Admin' })).data?.accessToken ||
  (await call('POST', '/auth/login', { email: 'admin@askme.test', password: 'Password123!' })).data?.accessToken;
check('compte Admin', Boolean(admin));

const engines = await call('GET', '/datasources/engines', null, admin);
const expectedCatalog = ['postgresql', 'supabase', 'neon', 'aurora-postgresql', 'azure-postgresql', 'cloudsql-postgresql', 'timescaledb', 'cockroachdb',
  'redshift', 'yugabytedb', 'mysql', 'mariadb', 'sqlserver', 'oracle', 'snowflake', 'bigquery', 'clickhouse', 'mongodb', 'file'];
check('catalogue : moteurs et préréglages', JSON.stringify(engines.data?.map((e) => e.id)) === JSON.stringify(expectedCatalog),
  JSON.stringify(engines.data?.map((e) => `${e.id}:${e.defaultPort ?? '-'}`)));

if (has('mariadb')) {
  const wrongType = await call('POST', '/datasources/test', { name: 'x', type: 'mysql', connectionConfig: configFor('mariadb'), credentials }, admin);
  check('MariaDB déclaré comme MySQL → refusé avec un message clair', wrongType.data?.ok === false && /MariaDB/.test(wrongType.data?.message), wrongType.data?.message);
}
// SQL Server n'a pas de transaction en lecture seule : un compte qui peut écrire est refusé dès le test (§7.2).
for (const username of has('sqlserver') ? ['ecrivain_cx', 'objet_cx'] : []) {
  const writer = await call('POST', '/datasources/test', { name: 'x', type: 'sqlserver', connectionConfig: configFor('sqlserver'), credentials: { username, password: username } }, admin);
  check(`SQL Server : compte ${username} qui peut écrire → refusé`, writer.data?.ok === false && /peut écrire/.test(writer.data?.message), writer.data?.message);
}

// --- Une source par moteur : profilage, requêtes, questions ----------------------------
const outputs = {};
for (const engine of Object.keys(ENGINES)) {
  const ds = await call('POST', '/datasources', { name: `Connecteur ${engine}`, type: typeOf(engine), connectionConfig: configFor(engine), credentials }, admin);
  check(`${engine} : source créée`, ds.status === 201, `HTTP ${ds.status} ${ds.status === 201 ? '' : JSON.stringify(ds.data).slice(0, 160)}`);
  const id = ds.data?.id;
  outputs[engine] = { queries: {}, questions: {} };
  if (!id) continue;

  const tables = await call('GET', `/datasets/${id}/tables`, null, admin);
  const names = (tables.data?.tables || []).map((t) => t.tableName || t.name).sort();
  check(`${engine} : profilage, tables`, JSON.stringify(names) === JSON.stringify(['audit_probe', 'clients', 'produits', 'ventes']), JSON.stringify(names));
  const qualified = (tables.data?.tables || []).find((t) => (t.tableName || t.name) === 'ventes')?.name;
  const columns = await call('GET', `/datasets/${id}/tables/${encodeURIComponent(qualified)}/columns`, null, admin);
  const fk = columns.data?.columns?.find((c) => c.name === 'client_id');
  // shortcut: metadata-service (PostgreSQL) lit les FK dans information_schema.constraint_column_usage, visible du seul
  // propriétaire des tables : avec un compte lecteur, aucune FK. Passer à pg_constraint pour la vérifier aussi ici.
  const fkExpected = !['postgresql', 'cockroachdb', 'clickhouse'].includes(engine); // ClickHouse n'a pas de clés étrangères
  check(`${engine} : profilage, colonnes${fkExpected ? ' et clé étrangère' : ''}`, columns.data?.columns?.length === 7 && (!fkExpected || (fk?.isForeignKey && /clients$/.test(fk?.references?.table || ''))),
    `${JSON.stringify(columns.data?.columns?.map((c) => `${c.name}:${c.dataType}`))} fk=${show(fk, 200)}`);
  const stats = await call('GET', `/datasets/${id}/tables/${encodeURIComponent(qualified)}/profile`, null, admin);
  check(`${engine} : profilage, statistiques`, stats.data?.rowCount === 400 && stats.data?.columnCount === 7, JSON.stringify(stats.data));
  const preview = await call('GET', `/datasets/${id}/tables/${encodeURIComponent(qualified)}/preview`, null, admin);
  check(`${engine} : profilage, aperçu`, preview.data?.rows?.length === 20, `${preview.data?.rows?.length} lignes`);

  const layer = await call('POST', `/semantic/${id}/generate`, {}, admin);
  check(`${engine} : couche sémantique`, layer.status === 201 || layer.status === 200, `HTTP ${layer.status}`);

  for (const [name, sql] of Object.entries(QUERIES)) {
    const exec = await call('POST', '/copilot/query/execute', { question: 'montant des ventes', sql, datasourceId: id }, admin); // la garde de périmètre lit la question
    outputs[engine].queries[name] = exec.data?.status === 'ok' ? exec.data.rows : `${exec.data?.status}: ${exec.data?.reasoning || exec.data?.message || ''}`;
  }
  for (const question of QUESTIONS) {
    const gen = await call('POST', '/copilot/query/generate', { question, datasourceId: id, textToSqlProvider: 'static', sessionId: `cx-${engine}` }, admin);
    const exec = gen.data?.sql
      ? await call('POST', '/copilot/query/execute', { question, sql: gen.data.sql, datasourceId: id, sessionId: `cx-${engine}` }, admin)
      : { data: { status: gen.data?.status } };
    outputs[engine].questions[question] = exec.data?.status === 'ok' ? exec.data.rows : `${exec.data?.status}`;
  }
  await call('DELETE', `/datasources/${id}`, null, admin);
}

// --- Comparaison avec PostgreSQL ------------------------------------------------------
for (const engine of Object.keys(ENGINES).filter((e) => e !== 'postgresql')) {
  for (const name of Object.keys(QUERIES)) {
    const ref = outputs.postgresql?.queries[name];
    const got = outputs[engine]?.queries[name];
    check(`${engine} = PostgreSQL : ${name}`, Array.isArray(ref) && same(ref, got),
      Array.isArray(ref) && Array.isArray(got) ? `${got.length} ligne(s)` : `pg=${show(ref, 120)} | ${engine}=${show(got, 160)}`);
  }
  for (const question of QUESTIONS) {
    const ref = outputs.postgresql?.questions[question];
    const got = outputs[engine]?.questions[question];
    // Le SQL généré trie sur une mesure qui a des ex aequo : l'ordre entre eux n'est pas défini, on compare les ensembles.
    check(`${engine} = PostgreSQL : « ${question} »`, Array.isArray(ref) && Array.isArray(got) && same(sorted(ref), sorted(got)),
      Array.isArray(ref) && Array.isArray(got) ? `${got.length} ligne(s)` : `pg=${show(ref, 100)} | ${engine}=${show(got, 120)}`);
  }
}

// --- Connecteurs : lecture seule, délai, validation à blanc ----------------------------
const executor = new QueryExecutionService();
for (const engine of Object.keys(ENGINES)) {
  const ctx = { type: typeOf(engine), connectionConfig: configFor(engine), credentials };
  const connector = getConnector(typeOf(engine));
  const insertSql = engine === 'oracle' ? `INSERT INTO "audit_probe" ("v") VALUES ('x')` : "INSERT INTO audit_probe (v) VALUES ('x')";
  const insert = await connector.executeReadOnly(ctx, insertSql, { timeoutMs: 5000 }).then(() => 'écrit', (e) => e.message);
  if (engine === 'sqlserver') {
    check('sqlserver : écriture refusée (compte db_datareader seulement)', /permission was denied/i.test(insert), insert.slice(0, 100));
  } else {
    check(`${engine} : écriture refusée par la transaction (le compte a le droit INSERT)`, /read.?only/i.test(insert), insert.slice(0, 100));
  }
  const sleep = {
    postgresql: 'SELECT pg_sleep(3)',
    cockroachdb: 'SELECT pg_sleep(3)',
    sqlserver: "WAITFOR DELAY '00:00:03'; SELECT 1 AS s",
    oracle: 'SELECT COUNT(*) AS n FROM all_objects a, all_objects b, all_objects c',
    clickhouse: 'SELECT count() AS n FROM ventes a, ventes b, ventes c, ventes d'
  }[engine] ?? 'SELECT SLEEP(3) AS s FROM ventes LIMIT 1';
  const started = Date.now();
  const slow = await connector.executeReadOnly(ctx, sleep, { timeoutMs: 1000 }).then((r) => JSON.stringify(r.rows), (e) => e.message);
  // MySQL interrompt SLEEP sans erreur (il renvoie 1) : on vérifie surtout la durée.
  check(`${engine} : délai maximal appliqué`, Date.now() - started < 2500, `${Date.now() - started} ms, ${slow.slice(0, 80)}`);
  const dry = await executor.dryRun(ctx, 'SELECT SUM("inconnue") AS "x" FROM "ventes" LIMIT 1');
  check(`${engine} : validation à blanc, colonne inconnue`, dry.ok === false && dry.sqlError === true, dry.ok ? 'accepté' : dry.error.slice(0, 80));
  const dryOk = await executor.dryRun(ctx, QUERIES.serie_quarter);
  check(`${engine} : validation à blanc, requête correcte`, dryOk.ok === true, dryOk.ok ? '' : dryOk.error);
}
await executor.onModuleDestroy();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications`);
process.exit(failed.length ? 1 : 0);
