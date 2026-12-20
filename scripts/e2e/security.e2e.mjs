// Scénario de sécurité de bout en bout (voir scripts/e2e/README.md).
// Pré-requis : gateway + metadata-service démarrés, base "ventes" créée avec seed-ventes.sql,
// ADMIN_EMAILS=admin@askme.test et TEXT_TO_SQL_PROVIDER=static côté gateway.
const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const SOURCE = { host: process.env.E2E_DB_HOST || 'localhost', port: Number(process.env.E2E_DB_PORT || 5432), database: 'ventes', schema: 'public' };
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
const stamp = Date.now();

// --- Authentification ---------------------------------------------------------
const reg = await call('POST', '/auth/register', { email: `analyst${stamp}@askme.test`, password: 'Password123!', fullName: 'Ana' });
check('inscription', reg.status === 201, `rôle ${reg.data?.user?.role}`);
const dup = await call('POST', '/auth/register', { email: `analyst${stamp}@askme.test`, password: 'Password123!', fullName: 'Ana' });
check('email en double → 409', dup.status === 409, `HTTP ${dup.status}`);
const token = reg.data.accessToken;

check('route protégée sans jeton → 401', (await call('GET', '/datasources')).status === 401);
check('/health reste public', (await fetch('http://127.0.0.1:8080/health')).status === 200);

const r1 = await call('POST', '/auth/refresh', { refreshToken: reg.data.refreshToken });
check('refresh fonctionne', r1.status === 201 || r1.status === 200, `HTTP ${r1.status}`);
const reuse = await call('POST', '/auth/refresh', { refreshToken: reg.data.refreshToken });
check('refresh réutilisé → 401 (rotation)', reuse.status === 401, `HTTP ${reuse.status}`);
await call('POST', '/auth/logout', { refreshToken: r1.data.refreshToken });
const afterLogout = await call('POST', '/auth/refresh', { refreshToken: r1.data.refreshToken });
check('refresh après logout → 401', afterLogout.status === 401, `HTTP ${afterLogout.status}`);

check('compte démo codé en dur refusé', (await call('POST', '/auth/login', { email: 'demo@askme.studio', password: 'password123' })).status === 401);
let lastLogin;
for (let i = 0; i < 6; i += 1) lastLogin = await call('POST', '/auth/login', { email: `brute${stamp}@askme.test`, password: 'x' });
check('6e tentative de connexion → 429', lastLogin.status === 429, `HTTP ${lastLogin.status}`);

check('monitoring refusé à un Analyst → 403', (await call('GET', '/monitoring/overview', null, token)).status === 403);
const admin = await call('POST', '/auth/register', { email: 'admin@askme.test', password: 'Password123!', fullName: 'Admin' });
const adminToken = admin.data?.accessToken || (await call('POST', '/auth/login', { email: 'admin@askme.test', password: 'Password123!' })).data.accessToken;
check('monitoring accessible à un Admin (ADMIN_EMAILS)', (await call('GET', '/monitoring/overview', null, adminToken)).status === 200);

// --- Politique d'hôtes (SSRF) -------------------------------------------------
const platform = await call('POST', '/datasources/test', {
  name: 'piege', type: 'postgresql',
  connectionConfig: { host: '127.0.0.1', port: 5432, database: 'askme', schema: 'public' },
  credentials: { username: 'askme', password: 'askme' }
}, token);
check('base de la plateforme refusée comme source', platform.status === 400, `HTTP ${platform.status} ${platform.data?.message || ''}`);
const internal = await call('POST', '/datasources/test', {
  name: 'piege2', type: 'postgresql', connectionConfig: { host: 'redis', port: 6379, database: 'x' }, credentials: { username: 'x' }
}, token);
check('service interne "redis" refusé', internal.status === 400, `HTTP ${internal.status}`);

// --- Source réelle + couche sémantique ----------------------------------------
const ds = await call('POST', '/datasources', {
  name: 'Ventes', type: 'postgresql',
  connectionConfig: SOURCE,
  credentials: { username: 'lecteur', password: 'lecteur' }
}, token);
check('création de la source (rôle lecture seule)', ds.status === 201, `HTTP ${ds.status} ${JSON.stringify(ds.data).slice(0, 120)}`);
const dsId = ds.data?.id;
const layer = await call('POST', `/semantic/${dsId}/generate`, {}, token);
check('génération de la couche sémantique', layer.status === 201 || layer.status === 200, `HTTP ${layer.status}, ${layer.data?.tables?.length ?? '?'} table(s)`);

// --- Génération + exécution ---------------------------------------------------
const gen = await call('POST', '/copilot/query/generate', { question: 'chiffre d affaires total par pays', datasourceId: dsId, textToSqlProvider: 'static', sessionId: 's1' }, token);
check('génération SQL', gen.data?.status === 'ok', `${gen.data?.answerSource} | ${gen.data?.sql || gen.data?.reasoning}`);
const exec = await call('POST', '/copilot/query/execute', { question: 'chiffre d affaires total par pays', sql: gen.data?.sql, datasourceId: dsId, sessionId: 's1' }, token);
const firstRow = exec.data?.rows?.[0] || {};
check('exécution du SQL généré', exec.data?.status === 'ok', `${exec.data?.rows?.length} ligne(s), ex. ${JSON.stringify(firstRow)}`);
check('les montants arrivent en nombres (pas en chaînes)', Object.values(firstRow).some((v) => typeof v === 'number'));

const forged = await call('POST', '/copilot/query/execute', { question: 'chiffre d affaires total par pays', sql: 'SELECT country, COUNT(customer_email) AS total FROM public.orders GROUP BY country LIMIT 5', datasourceId: dsId }, token);
check('SQL écrit par le client (non généré) refusé', forged.data?.status === 'validation_error', `${forged.data?.status} — ${(forged.data?.warnings || [])[0] || ''}`);

const adminDs = await call('POST', '/datasources', {
  name: 'Ventes admin', type: 'postgresql',
  connectionConfig: SOURCE,
  credentials: { username: 'lecteur', password: 'lecteur' }
}, adminToken);
await call('POST', `/semantic/${adminDs.data?.id}/generate`, {}, adminToken);
const adminSql = await call('POST', '/copilot/query/execute', { question: 'chiffre d affaires par pays', sql: 'SELECT country, SUM(amount) AS total FROM public.orders GROUP BY country LIMIT 5', datasourceId: adminDs.data?.id }, adminToken);
check('Admin : SQL écrit à la main accepté (garde + lecture seule)', adminSql.data?.status === 'ok', `${adminSql.data?.status} ${(adminSql.data?.warnings || [])[0] || ''}`);
const bypass = await call('POST', '/copilot/query/execute', { question: 'chiffre d affaires', sql: 'SELECT "pg_sleep"(5) AS pg_sleep FROM public.orders LIMIT 1', datasourceId: adminDs.data?.id }, adminToken);
check('Admin : "pg_sleep"(…) bloqué par la garde', bypass.data?.status === 'validation_error', `${bypass.data?.status} — ${(bypass.data?.warnings || [])[0] || ''}`);

const summary = `${results.filter((r) => r.ok).length}/${results.length}`;
console.log(`\nBilan : ${summary}`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
