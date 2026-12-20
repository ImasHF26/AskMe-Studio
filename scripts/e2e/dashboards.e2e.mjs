const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const SOURCE = { host: process.env.E2E_DB_HOST || 'localhost', port: Number(process.env.E2E_DB_PORT || 5432), database: 'ventes', schema: 'public' };
const call = async (method, path, body, token) => {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data; try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
};
const ok = (name, cond, detail = '') => console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
const stamp = Date.now();
const { data: auth } = await call('POST', '/auth/register', { email: `dash${stamp}@askme.test`, password: 'Password123!', fullName: 'D' });
const t = auth.accessToken;
const ds = (await call('POST', '/datasources', { name: 'V', type: 'postgresql', connectionConfig: SOURCE, credentials: { username: 'lecteur', password: 'lecteur' } }, t)).data;
await call('POST', `/semantic/${ds.id}/generate`, {}, t);
const gen = (await call('POST', '/copilot/query/generate', { question: 'chiffre d affaires par pays', datasourceId: ds.id, textToSqlProvider: 'static' }, t)).data;
const dash = await call('POST', '/dashboards', { name: 'Tableau', datasourceId: ds.id }, t);
ok('création du dashboard', dash.status === 201, `HTTP ${dash.status}`);
const w1 = await call('POST', `/dashboards/${dash.data.id}/widgets`, { title: 'CA', type: 'chart', query: gen.sql, chartType: 'bar' }, t);
ok('widget avec SQL généré accepté', w1.status === 201, `HTTP ${w1.status}`);
const w2 = await call('POST', `/dashboards/${dash.data.id}/widgets`, { title: 'Pirate', type: 'chart', query: 'SELECT country, COUNT(customer_email) AS total FROM public.orders GROUP BY country LIMIT 5', chartType: 'bar' }, t);
ok('widget avec SQL écrit à la main refusé (403)', w2.status === 403, `HTTP ${w2.status} ${w2.data?.message || ''}`);
const refresh = await call('POST', '/copilot/query/execute', { question: 'CA', sql: gen.sql, datasourceId: ds.id }, t);
ok('rafraîchissement du widget (SQL approuvé)', refresh.data?.status === 'ok', `${refresh.data?.rows?.length} ligne(s)`);
const notFound = await call('GET', '/dashboards/inexistant', null, t);
ok('erreur 4xx du dashboard-service transmise telle quelle', notFound.status === 404 || notFound.status === 400, `HTTP ${notFound.status}`);
