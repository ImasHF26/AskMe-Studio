#!/usr/bin/env node
// Scénario « pipeline en étapes » (plan V3, lot V3-3) : diffusion SSE des nœuds, résultat identique à la route
// classique, trace par nœud dans la supervision.
// Prérequis : base « connecteurs » PostgreSQL et compte lecteur_cx (scripts/e2e/seed-connectors.mjs postgresql),
// gateway démarrée avec TEXT_TO_SQL_PROVIDER=static et ADMIN_EMAILS=admin@askme.test.
//   ASKME_API_URL=http://127.0.0.1:18080/api/v1 E2E_PG_PORT=15432 node scripts/e2e/pipeline.e2e.mjs
const API = process.env.ASKME_API_URL;
if (!API) {
  // Le script crée un compte et une source : jamais sur l'instance réelle par défaut.
  console.error('ASKME_API_URL est obligatoire (gateway de test).');
  process.exit(2);
}
const PG_PORT = Number(process.env.E2E_PG_PORT || 5432);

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

/** Lit un flux SSE complet ; renvoie les événements dans l'ordre et l'instant d'arrivée de chacun. */
async function stream(path, body, token) {
  const started = Date.now();
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  });
  const events = [];
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event) events.push({ event, data: data ? JSON.parse(data) : null, at: Date.now() - started });
    }
  }
  return { status: res.status, contentType: res.headers.get('content-type') || '', events };
}

const admin =
  (await call('POST', '/auth/register', { email: 'admin@askme.test', password: 'Password123!', fullName: 'Admin' })).data?.accessToken ||
  (await call('POST', '/auth/login', { email: 'admin@askme.test', password: 'Password123!' })).data?.accessToken;
check('compte Admin', Boolean(admin));

const ds = await call(
  'POST',
  '/datasources',
  {
    name: 'Pipeline e2e',
    type: 'postgresql',
    connectionConfig: { host: '127.0.0.1', port: PG_PORT, database: 'connecteurs', schema: 'public' },
    credentials: { username: 'lecteur_cx', password: 'lecteur_cx' }
  },
  admin
);
check('source créée', ds.status === 201, `HTTP ${ds.status}`);
const id = ds.data?.id;
await call('POST', `/semantic/${id}/generate`, {}, admin);

const question = 'montant des ventes par canal';
const unauthorized = await fetch(`${API}/copilot/query/generate/stream`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ question, datasourceId: id })
});
check('flux refusé sans jeton (avant ouverture du flux)', unauthorized.status === 401, `HTTP ${unauthorized.status}`);

const gen = await stream('/copilot/query/generate/stream', { question, datasourceId: id, textToSqlProvider: 'static', sessionId: 'pipe-e2e' }, admin);
const genSteps = gen.events.filter((e) => e.event === 'step').map((e) => `${e.data.graph}:${e.data.node}`);
const genResult = gen.events.find((e) => e.event === 'result')?.data;
check('génération : flux text/event-stream', gen.status === 200 && gen.contentType.startsWith('text/event-stream'), gen.contentType);
check(
  'génération : une étape par nœud, dans l’ordre du graphe (sous-graphe LLM inclus)',
  // Fournisseur static : la boucle LLM s'arrête à init ; ses étapes précèdent la fin du nœud plan qui l'appelle.
  JSON.stringify(genSteps) ===
    JSON.stringify(['generate:context', 'generate:classify', 'generate:retrieve', 'llm_plan:init', 'generate:plan', 'generate:validate', 'generate:finalize']),
  genSteps.join(' → ')
);
check('génération : le résultat arrive en dernier', gen.events.at(-1)?.event === 'result' && genResult?.status === 'ok', genResult?.status);

const classic = await call('POST', '/copilot/query/generate', { question, datasourceId: id, textToSqlProvider: 'static', sessionId: 'pipe-e2e-2' }, admin);
check('génération : même SQL que la route classique', classic.data?.sql === genResult?.sql, String(genResult?.sql).slice(0, 80));

const exec = await stream('/copilot/query/execute/stream', { question, sql: genResult?.sql, datasourceId: id, sessionId: 'pipe-e2e' }, admin);
const execSteps = exec.events.filter((e) => e.event === 'step').map((e) => e.data.node);
const execResult = exec.events.find((e) => e.event === 'result')?.data;
check(
  'exécution : étapes guard → … → persist',
  JSON.stringify(execSteps) === JSON.stringify(['guard', 'classify', 'retrieve', 'authorize', 'run', 'forecast', 'narrate', 'persist']),
  execSteps.join(' → ')
);
check('exécution : lignes renvoyées', execResult?.status === 'ok' && execResult.rows?.length === 3, `${execResult?.status} ${execResult?.rows?.length} lignes`);

// L'Admin peut exécuter son propre SQL, mais toujours sous la garde sémantique : une table hors couche est refusée.
const refused = await stream('/copilot/query/execute/stream', { question, sql: 'SELECT usename FROM pg_user LIMIT 1', datasourceId: id }, admin);
const refusedResult = refused.events.find((e) => e.event === 'result')?.data;
const refusedSteps = refused.events.filter((e) => e.event === 'step').map((e) => e.data.node);
check(
  'exécution : SQL hors couche arrêté à authorize puis persist',
  JSON.stringify(refusedSteps.slice(-2)) === JSON.stringify(['authorize', 'persist']) && refusedResult?.status === 'validation_error',
  `${refusedSteps.join(' → ')} ${refusedResult?.status}`
);

const history = await call('GET', '/monitoring/history?period=1d&limit=50', null, admin);
const events = Array.isArray(history.data) ? history.data : history.data?.events || history.data?.items || [];
const traced = events.find((e) => e.traceId === genResult?.traceId);
const tracedSteps = traced?.metadata?.steps || [];
check(
  'supervision : trace complète de la génération (nœuds et durées)',
  tracedSteps.length === genSteps.length && tracedSteps.every((s) => typeof s.durationMs === 'number'),
  `${tracedSteps.length} étapes`
);

await call('DELETE', `/datasources/${id}`, null, admin);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications`);
process.exit(failed.length ? 1 : 0);
