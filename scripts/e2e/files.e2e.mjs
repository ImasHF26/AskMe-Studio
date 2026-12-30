// Import de fichiers CSV / XLSX de bout en bout (optionCSV_XLSX.md §12.3). Voir scripts/e2e/README.md.
// Pré-requis : gateway + metadata-service démarrés, ADMIN_EMAILS=admin@askme.test, TEXT_TO_SQL_PROVIDER=static.
// E2E_PSQL : commande psql connectée en superutilisateur à la base des fichiers (FILES_DB_NAME), par ex.
//   E2E_PSQL="docker exec -i askme-studio-main-v22-postgres-1 psql -U askme -d askme_files"
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const PSQL = process.env.E2E_PSQL;
if (!PSQL) throw new Error('E2E_PSQL est requis (vérifications des droits en base).');
const FIXTURES = new URL('../../backend/api-gateway/test/fixtures/files/', import.meta.url);
const ExcelJS = createRequire(new URL('../../backend/api-gateway/package.json', import.meta.url))('exceljs');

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
const upload = async (path, fileName, bytes, fields, token) => {
  const form = new FormData();
  form.append('file', new Blob([bytes]), fileName);
  for (const [k, v] of Object.entries(fields || {})) form.append(k, v);
  const res = await fetch(API + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  let data;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
};
/** Requête SQL en superutilisateur ; renvoie la sortie brute (ou le message d'erreur). */
const psql = (sql) => {
  try {
    return execSync(`${PSQL} -qtA -v ON_ERROR_STOP=1`, { input: sql, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
  } catch (error) {
    return `ERROR: ${error.stderr?.toString().trim()}`;
  }
};
const schemaOf = (id) => `f_${id.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
const fixture = (name) => readFileSync(new URL(name, FIXTURES));
const stamp = Date.now();

// --- Comptes ------------------------------------------------------------------
const register = async (email) =>
  (await call('POST', '/auth/register', { email, password: 'Password123!', fullName: 'E2E' })).data?.accessToken ||
  (await call('POST', '/auth/login', { email, password: 'Password123!' })).data?.accessToken;
const tokenA = await register(`fichiers-a-${stamp}@askme.test`);
const tokenB = await register(`fichiers-b-${stamp}@askme.test`);
const adminToken = await register('admin@askme.test');
check('comptes créés (2 Analyst + Admin)', Boolean(tokenA && tokenB && adminToken));

// --- 1. Import CSV et rapport ---------------------------------------------------
const csv = await upload('/datasources/files', 'ventes_virgule.csv', fixture('ventes_virgule.csv'), { name: 'Ventes CSV' }, adminToken);
const csvTable = csv.data?.report?.tables?.[0];
check('import CSV → 201 et rapport', csv.status === 201 && csvTable?.rowCount === 4,
  `HTTP ${csv.status} ${csvTable ? `${csvTable.name}: ${csvTable.rowCount} lignes` : JSON.stringify(csv.data).slice(0, 160)}`);
check('rapport : types détectés', JSON.stringify(csvTable?.columns?.map((c) => c.type)) === JSON.stringify(['text', 'text', 'numeric', 'bigint', 'date']),
  JSON.stringify(csvTable?.columns?.map((c) => `${c.name}:${c.type}`)));
const csvId = csv.data?.datasource?.id;
const csvSchema = schemaOf(csvId || 'x');
check('source listée avec le type csv', (await call('GET', '/datasources', null, adminToken)).data?.some?.((d) => d.id === csvId && d.type === 'csv'));

// --- 2. L'explorateur montre la vraie table ---------------------------------------
const tables = await call('GET', `/datasets/${csvId}/tables`, null, adminToken);
const tableNames = JSON.stringify(tables.data);
check('explorateur : vraie table, plus de table fictive', tables.status === 200 && tableNames.includes('ventes_virgule') && !tableNames.includes('csv_uploaded_dataset'),
  `HTTP ${tables.status} ${tableNames.slice(0, 160)}`);
const preview = await call('GET', `/datasets/${csvId}/tables/${encodeURIComponent(`${csvSchema}.ventes_virgule`)}/preview`, null, adminToken);
check('aperçu : lignes réelles du fichier', JSON.stringify(preview.data).includes('Classeur, A4'), `HTTP ${preview.status} ${JSON.stringify(preview.data).slice(0, 160)}`);

// --- 3. Le total par région est celui du fichier -----------------------------------
const layer = await call('POST', `/semantic/${csvId}/generate`, {}, adminToken);
check('couche sémantique générée', layer.status === 201 || layer.status === 200, `HTTP ${layer.status}`);
const totals = await call('POST', '/copilot/query/execute', {
  question: 'montant total par region',
  sql: `SELECT region, SUM(montant) AS total FROM ${csvSchema}.ventes_virgule GROUP BY region ORDER BY region LIMIT 10`,
  datasourceId: csvId
}, adminToken);
const byRegion = Object.fromEntries((totals.data?.rows || []).map((r) => [r.region, Number(r.total)]));
check('total par région = total calculé sur le fichier', JSON.stringify(byRegion) === JSON.stringify({ Est: 10.5, Nord: 22.5, Sud: 4.25 }),
  `${totals.data?.status} ${JSON.stringify(byRegion)} ${totals.data?.reasoning || ''}`.slice(0, 200));

// --- 4. Écriture refusée ---------------------------------------------------------
const insertApi = await call('POST', '/copilot/query/execute', {
  question: 'ajout', sql: `INSERT INTO ${csvSchema}.ventes_virgule (region) VALUES ('x')`, datasourceId: csvId
}, adminToken);
check('INSERT par l’API refusé', insertApi.data?.status !== 'ok', `${insertApi.status} ${insertApi.data?.status}`);
const insertDb = psql(`SET ROLE ${csvSchema}_reader; INSERT INTO ${csvSchema}.ventes_virgule (region) VALUES ('x');`);
check('INSERT refusé en base au compte lecteur', insertDb.includes('permission denied'), insertDb.slice(0, 120));
const readDb = psql(`SET ROLE ${csvSchema}_reader; SELECT count(*) FROM ${csvSchema}.ventes_virgule;`);
check('le compte lecteur lit son schéma', readDb === '4', readDb.slice(0, 120));

// --- 5. Isolation entre utilisateurs et entre sources ------------------------------
const otherUser = await call('GET', `/datasets/${csvId}/tables`, null, tokenB);
check('utilisateur B : source de A refusée', otherUser.status === 403, `HTTP ${otherUser.status}`);
const csvB = await upload('/datasources/files', 'codes.csv', fixture('codes.csv'), {}, tokenB);
const schemaB = schemaOf(csvB.data?.datasource?.id || 'y');
check('utilisateur B importe son propre fichier', csvB.status === 201, `HTTP ${csvB.status}`);
const crossRead = psql(`SET ROLE ${schemaB}_reader; SELECT count(*) FROM ${csvSchema}.ventes_virgule;`);
check('compte lecteur de B : schéma de A illisible', crossRead.includes('permission denied'), crossRead.slice(0, 120));
const platformRead = psql(`SET ROLE ${schemaB}_reader; CREATE TABLE public.piege (x int);`);
check('compte lecteur : aucune écriture dans public', platformRead.includes('permission denied'), platformRead.slice(0, 120));

// --- 6. La route générique refuse les types importés --------------------------------
const generic = await call('POST', '/datasources', {
  name: 'piege', type: 'csv', connectionConfig: { host: 'postgres', port: 5432, database: 'askme', schema: 'public' },
  credentials: { username: 'askme', password: 'askme' }
}, tokenA);
check('POST /datasources type csv + hôte → 400', generic.status === 400, `HTTP ${generic.status}`);
const retarget = await call('PUT', `/datasources/${csvId}`, { connectionConfig: { schema: schemaB } }, adminToken);
check('source importée : changer sa configuration → 400', retarget.status === 400, `HTTP ${retarget.status}`);
const rename = await call('PUT', `/datasources/${csvId}`, { name: 'Ventes renommées' }, adminToken);
check('source importée : renommer reste possible', rename.status === 200, `HTTP ${rename.status}`);

// --- Contrôles des fichiers --------------------------------------------------------
const fake = await upload('/datasources/files', 'faux.xlsx', fixture('faux.xlsx'), {}, tokenA);
check('faux .xlsx (CSV renommé) → 400', fake.status === 400, `HTTP ${fake.status} ${fake.data?.message || ''}`);
const xls = await upload('/datasources/files', 'ancien.xls', fixture('ancien.xls'), {}, tokenA);
check('.xls → 400 avec message clair', xls.status === 400 && String(xls.data?.message).includes('.xlsx'), String(xls.data?.message));
const viewerLike = await upload('/datasources/files', 'x.csv', Buffer.from('a,b\n1,2\n'), {}, undefined);
check('dépôt sans jeton → 401', viewerLike.status === 401, `HTTP ${viewerLike.status}`);

// --- XLSX : une table par feuille ---------------------------------------------------
const wb = new ExcelJS.Workbook();
const sheet = wb.addWorksheet('Ventes');
sheet.addRow(['Région', 'Montant', 'Date', 'Double']);
sheet.addRow(['Nord', 10.5, new Date(Date.UTC(2025, 2, 1)), { formula: 'B2*2', result: 21 }]);
sheet.addRow(['Sud', 3, new Date(Date.UTC(2025, 2, 2)), { formula: '1/0', result: { error: '#DIV/0!' } }]);
wb.addWorksheet('Vide');
wb.addWorksheet('Clients').addRow(['client', 'ville']);
wb.getWorksheet('Clients').addRow(['C1', 'Rabat']);
const xlsx = await upload('/datasources/files', 'classeur.xlsx', Buffer.from(await wb.xlsx.writeBuffer()), {}, tokenA);
check('import XLSX : 2 tables (feuille vide ignorée)', xlsx.status === 201 && xlsx.data?.report?.tables?.length === 2,
  `HTTP ${xlsx.status} ${JSON.stringify(xlsx.data?.report?.tables?.map((t) => `${t.name}:${t.rowCount}`) || xlsx.data)}`);
const xlsxSchema = schemaOf(xlsx.data?.datasource?.id || 'z');
const formula = psql(`SELECT coalesce(double::text, 'NULL') FROM ${xlsxSchema}.ventes ORDER BY region;`);
check('XLSX : résultat des formules, erreur → NULL', formula === '21\nNULL', JSON.stringify(formula));
const dates = psql(`SELECT pg_typeof(min(date_col))::text || ' ' || min(date_col)::text FROM ${xlsxSchema}.ventes;`);
check('XLSX : dates Excel en type date', dates === 'date 2025-03-01', dates);

// --- Nouvelle version du fichier et historique ---------------------------------------
const v2 = await upload(`/datasources/${csvId}/files`, 'ventes_fr.csv', fixture('ventes_fr.csv'), {}, adminToken);
check('nouvelle version : données remplacées', v2.status === 201 && psql(`SELECT count(*) FROM ${csvSchema}.ventes_fr;`) === '3',
  `HTTP ${v2.status}`);
check('nouvelle version : ancienne table retirée', psql(`SELECT to_regclass('${csvSchema}.ventes_virgule') IS NULL;`) === 't');
check('nouvelle version : avertissement de structure', JSON.stringify(v2.data?.report?.warnings || []).includes('structure'));
check('nouvelle version : le compte lecteur lit les nouvelles tables', psql(`SET ROLE ${csvSchema}_reader; SELECT count(*) FROM ${csvSchema}.ventes_fr;`) === '3');
const history = await call('GET', `/datasources/${csvId}/imports`, null, adminToken);
check('historique : 2 imports', history.data?.length === 2 && history.data[0].originalName === 'ventes_fr.csv', `HTTP ${history.status} ${history.data?.length}`);
const replaceOther = await upload(`/datasources/${csvId}/files`, 'codes.csv', fixture('codes.csv'), {}, tokenB);
check('nouvelle version par un autre utilisateur → 403', replaceOther.status === 403, `HTTP ${replaceOther.status}`);

// --- EDA : fichier brut nettoyé, rôles transmis à la couche sémantique ----------------
const raw = await upload('/datasources/files', 'ventes_brutes.csv', fixture('ventes_brutes.csv'), {}, tokenA);
const rawId = raw.data?.datasource?.id;
const rawSchema = rawId ? schemaOf(rawId) : 'x';
const rawTable = raw.data?.report?.tables?.[0];
const roleOf = (name) => rawTable?.columns?.find((c) => c.name === name)?.role;
check('EDA : import du fichier brut', raw.status === 201 && rawTable?.rowCount === 37, `HTTP ${raw.status} ${rawTable?.rowCount}`);
check('EDA : lignes de total absentes de la table',
  psql(`SELECT count(*) FROM ${rawSchema}.ventes_brutes;`) === '37' &&
  psql(`SELECT count(*) FROM ${rawSchema}.ventes_brutes WHERE region ILIKE '%total%';`) === '0');
check('EDA : N/A et « - » chargés comme NULL, colonnes restées numériques',
  psql(`SELECT count(*) FILTER (WHERE montant IS NULL) || ',' || count(*) FILTER (WHERE quantite IS NULL) || ',' || pg_typeof(min(montant)) FROM ${rawSchema}.ventes_brutes;`) === '1,1,numeric');
check('EDA : libellés harmonisés (4 régions)',
  psql(`SELECT string_agg(DISTINCT region, ',' ORDER BY region) FROM ${rawSchema}.ventes_brutes;`) === 'Casablanca,Fès,Marrakech,Rabat');
check('EDA : espaces normalisés', psql(`SELECT count(*) FROM ${rawSchema}.ventes_brutes WHERE produit = 'Cahier à spirale';`) === '1');
check('EDA : doublon et valeur aberrante comptés',
  rawTable?.eda?.duplicateRows === 1 && rawTable?.columns?.find((c) => c.name === 'montant')?.profile?.outliers === 1,
  JSON.stringify([rawTable?.eda, rawTable?.columns?.find((c) => c.name === 'montant')?.profile?.outliers]));
check('EDA : rôles du rapport', roleOf('agence') === 'dimension' && roleOf('montant') === 'measure' && roleOf('date_col') === 'date',
  JSON.stringify(rawTable?.columns?.map((c) => [c.name, c.role])));
const rawLayer = await call('POST', `/semantic/${rawId}/generate`, {}, tokenA);
const rawColumns = (rawLayer.data?.tables || []).flatMap((t) => t.columns || []);
const semType = (name) => rawColumns.find((c) => c.technicalName === name)?.semanticType;
check('EDA : la couche sémantique reprend les rôles (agence = dimension)',
  semType('agence') === 'dimension' && semType('montant') === 'measure' && rawLayer.data?.tables?.[0]?.tableType === 'fact',
  `HTTP ${rawLayer.status} ${JSON.stringify(rawColumns.map((c) => [c.technicalName, c.semanticType]))}`.slice(0, 300));

const flat = await upload('/datasources/files', 'mesures_seules.csv', fixture('mesures_seules.csv'), {}, tokenA);
const flatId = flat.data?.datasource?.id;
const flatSchema = flatId ? schemaOf(flatId) : 'x';
check('EDA : dimension « tranche » produite et remplie',
  flat.status === 201 &&
  psql(`SELECT count(DISTINCT tranche_montant) || ',' || count(*) FILTER (WHERE tranche_montant IS NULL) FROM ${flatSchema}.mesures_seules;`) === '4,0',
  `HTTP ${flat.status}`);
await call('DELETE', `/datasources/${rawId}`, null, tokenA);
await call('DELETE', `/datasources/${flatId}`, null, tokenA);

// --- 7. Suppression ---------------------------------------------------------------
const del = await call('DELETE', `/datasources/${csvId}`, null, adminToken);
check('suppression de la source', del.status === 200, `HTTP ${del.status}`);
check('suppression : schéma retiré', psql(`SELECT count(*) FROM pg_namespace WHERE nspname = '${csvSchema}';`) === '0');
check('suppression : compte lecteur retiré', psql(`SELECT count(*) FROM pg_roles WHERE rolname = '${csvSchema}_reader';`) === '0');

// Nettoyage des autres sources du scénario.
await call('DELETE', `/datasources/${csvB.data?.datasource?.id}`, null, tokenB);
await call('DELETE', `/datasources/${xlsx.data?.datasource?.id}`, null, tokenA);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications`);
process.exit(failed.length ? 1 : 0);
