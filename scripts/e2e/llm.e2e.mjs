// Registre des modèles IA, liste déroulante, bascule sur quota, embeddings denses + recherche hybride.
// Pré-requis (voir README) : fake-llm-server.mjs lancé, gateway démarrée sur une base neuve avec
//   OLLAMA_LOCAL_BASE_URL=http://127.0.0.1:11999  OLLAMA_LOCAL_SQL_MODEL=sqlcoder:7b  OLLAMA_LOCAL_EMBEDDING=bge-m3
//   TEXT_TO_SQL_PROVIDER=ollama  ADMIN_EMAIL / ADMIN_PASSWORD, metadata-service démarré, base « ventes » créée.
// Facultatif : E2E_PSQL="psql -d askme_llm" pour vérifier le chiffrement des clés et les vecteurs en base.
import { execSync } from 'node:child_process';

const API = process.env.ASKME_API_URL || 'http://127.0.0.1:8080/api/v1';
const FAKE = process.env.FAKE_LLM_URL || 'http://127.0.0.1:11999';
const SOURCE = { host: process.env.E2E_DB_HOST || 'localhost', port: Number(process.env.E2E_DB_PORT || 5432), database: 'ventes', schema: 'public' };
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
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
const psql = (sql) => (process.env.E2E_PSQL ? execSync(`${process.env.E2E_PSQL} -Atc "${sql}"`).toString().trim() : null);
const fakeStats = async () => (await fetch(`${FAKE}/__stats`)).json();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stamp = Date.now();
const enc = encodeURIComponent;

// --- Administration du registre ------------------------------------------------
const admin = (await call('POST', '/auth/login', { email: process.env.ADMIN_EMAIL || 'admin@askme.test', password: process.env.ADMIN_PASSWORD })).data;
check('connexion Admin', Boolean(admin?.accessToken));
const A = admin.accessToken;

const providers = (await call('GET', '/llm/admin/providers', null, A)).data;
const local = providers.find((p) => p.id === 'ollama_local');
check('registre amorcé depuis le .env (Ollama local actif)', local?.enabled === true && local.baseUrl === FAKE, local?.baseUrl);
check('fournisseurs sans clé valide désactivés (Groq « change-me »)', providers.find((p) => p.id === 'groq')?.enabled === false);
const models = (await call('GET', '/llm/admin/models', null, A)).data;
check(
  'modèles du .env : sqlcoder:7b (SQL) et bge-m3 (embedding par défaut)',
  models.some((m) => m.id === 'ollama_local::sqlcoder:7b' && m.defaultFor.includes('sql')) &&
    models.some((m) => m.id === 'ollama_local::bge-m3' && m.defaultFor.includes('embedding'))
);

const test = (await call('POST', '/llm/admin/providers/ollama_local/test', null, A)).data;
check('« Tester » Ollama local', test?.ok === true, test?.message);
const remote = (await call('GET', '/llm/admin/providers/ollama_local/remote-models', null, A)).data;
check('« Synchroniser » lit /api/tags', Array.isArray(remote) && remote.includes('bge-m3:latest'), JSON.stringify(remote));

const created = await call('POST', '/llm/admin/providers', { name: 'Fake OpenAI', kind: 'openai', baseUrl: `${FAKE}/v1`, apiKey: 'sk-test-secret-9876', priority: 5 }, A);
check('ajout d’un fournisseur compatible OpenAI', created.status === 201 && created.data.id === 'fake_openai', `HTTP ${created.status}`);
check('la clé n’est jamais renvoyée (indice seulement)', !JSON.stringify(created.data).includes('sk-test-secret') && created.data.apiKeyHint === '…9876');
const stored = psql("SELECT encrypted_api_key FROM app_llm_providers WHERE id = 'fake_openai'");
if (stored !== null) check('la clé est chiffrée en base', Boolean(stored) && !stored.includes('sk-test-secret'));
const syncOpenAi = (await call('GET', '/llm/admin/providers/fake_openai/remote-models', null, A)).data;
check('« Synchroniser » lit /models (clé envoyée)', JSON.stringify(syncOpenAi) === JSON.stringify(['fake-narrator', 'fake-sql-pro']));
await call('POST', '/llm/admin/models', { providerId: 'fake_openai', model: 'fake-sql-pro', purposes: ['sql'] }, A);

// Fournisseur saturé, déclaré par défaut : la bascule doit se faire toute seule
await call('POST', '/llm/admin/providers', { id: 'quota', name: 'Fournisseur saturé', kind: 'openai', baseUrl: `${FAKE}/quota/v1`, apiKey: 'k', priority: 1 }, A);
await call('POST', '/llm/admin/models', { providerId: 'quota', model: 'q-model', purposes: ['sql'] }, A);
const setDefault = await call('POST', `/llm/admin/models/${enc('quota::q-model')}/default`, { purpose: 'sql' }, A);
check('changer le modèle SQL par défaut', setDefault.status === 201 && setDefault.data.defaultFor.includes('sql'), `HTTP ${setDefault.status}`);

// --- Analyste : liste déroulante ------------------------------------------------
const analyst = (await call('POST', '/auth/register', { email: `llm${stamp}@askme.test`, password: 'Password123!', fullName: 'Ana' })).data;
const T = analyst.accessToken;
check('les routes d’administration sont réservées aux Admin', (await call('GET', '/llm/admin/providers', null, T)).status === 403);
const config = (await call('GET', '/copilot/providers', null, T)).data;
const ids = config.sqlModels.map((m) => m.id);
check(
  'liste déroulante dynamique (défaut en tête)',
  ids[0] === 'quota::q-model' && ids.includes('fake_openai::fake-sql-pro') && ids.includes('ollama_local::sqlcoder:7b'),
  ids.join(', ')
);
check('la liste publique ne contient ni URL ni clé', !/127\.0\.0\.1|baseUrl|apiKey/.test(JSON.stringify(config)));
check(
  'modèle refusé s’il ne respecte pas le format',
  (await call('POST', '/copilot/query/generate', { question: 'x', datasourceId: 'x', textToSqlProvider: "x'; DROP TABLE" }, T)).status === 400
);

// --- Source + couche sémantique → embeddings denses -----------------------------
const ds = await call('POST', '/datasources', { name: `Ventes ${stamp}`, type: 'postgresql', connectionConfig: SOURCE, credentials: { username: 'lecteur', password: 'lecteur' } }, T);
const dsId = ds.data?.id;
const layer = await call('POST', `/semantic/${dsId}/generate`, {}, T);
check('couche sémantique générée', layer.status === 201, `HTTP ${layer.status}`);
let stats = await fakeStats();
for (let i = 0; i < 40 && stats.embeddedTexts === 0; i += 1) {
  await sleep(250);
  stats = await fakeStats();
}
check('indexation : les entrées sont envoyées par lots à /api/embed', stats.embeddedTexts > 0, `${stats.embeddedTexts} textes en ${stats.embedCalls} appel(s)`);
await sleep(500);
const dense = psql(`SELECT count(*) FILTER (WHERE dense_model = 'ollama_local::bge-m3') || '/' || count(*) || ' ; dims=' || coalesce(max(vector_dims(dense_embedding)), 0) FROM app_semantic_search_entries WHERE datasource_id = '${dsId}'`);
if (dense !== null) check('pgvector : chaque entrée a son vecteur dense (1024 dimensions)', /^(\d+)\/\1 ; dims=1024$/.test(dense), dense);

// --- Recherche hybride : synonymes absents du texte --------------------------------
const question = 'total des recettes par nation';
const retrievalOf = (res) => (res.data?.provenance?.retrieval || []).map((h) => `${h.entityName}:${Number(h.score).toFixed(2)}`);
await call('PATCH', `/llm/admin/models/${enc('ollama_local::bge-m3')}`, { enabled: false }, A);
const lexical = await call('POST', '/copilot/query/generate', { question, datasourceId: dsId, textToSqlProvider: 'ollama_local::sqlcoder:7b', sessionId: `lex${stamp}` }, T);
await call('PATCH', `/llm/admin/models/${enc('ollama_local::bge-m3')}`, { enabled: true }, A);
const hybrid = await call('POST', '/copilot/query/generate', { question, datasourceId: dsId, textToSqlProvider: 'ollama_local::sqlcoder:7b', sessionId: `hyb${stamp}` }, T);
const top = (res) => (res.data?.provenance?.retrieval || []).slice(0, 5).map((h) => h.entityName.toLowerCase()).join(' ');
console.log(`     lexical seul : ${retrievalOf(lexical).join(', ') || '(aucun résultat)'}`);
console.log(`     hybride      : ${retrievalOf(hybrid).join(', ')}`);
const hybridTop = top(hybrid);
check(
  '« total des recettes par nation » : la recherche hybride remonte la mesure (montant / CA) et l’axe pays',
  /amount|montant|chiffre/.test(hybridTop) && /country|pays|territoire/.test(hybridTop),
  hybridTop
);
check(
  'les scores viennent bien des embeddings (ils diffèrent du lexical seul)',
  retrievalOf(hybrid).join() !== retrievalOf(lexical).join()
);

// --- Génération : modèle choisi, bascule sur quota ---------------------------------
const before = await fakeStats();
const chosen = await call('POST', '/copilot/query/generate', { question: 'chiffre d affaires par pays', datasourceId: dsId, textToSqlProvider: 'ollama_local::sqlcoder:7b', sessionId: `s1${stamp}` }, T);
const after = await fakeStats();
check(
  'le modèle choisi dans la liste est celui appelé',
  chosen.data?.status === 'ok' && /ollama_local\/sqlcoder:7b/.test(chosen.data.reasoning) &&
    (after.chatCalls['ollama:sqlcoder:7b'] || 0) > (before.chatCalls['ollama:sqlcoder:7b'] || 0),
  chosen.data?.reasoning?.slice(0, 90)
);

const started = Date.now();
const auto = await call('POST', '/copilot/query/generate', { question: 'chiffre d affaires par pays', datasourceId: dsId, textToSqlProvider: 'auto', sessionId: `s2${stamp}` }, T);
const elapsed = Date.now() - started;
const quota1 = (await fakeStats()).quotaCalls;
check(
  'quota (429, Retry-After 60 s) : bascule immédiate sur le suivant',
  auto.data?.status === 'ok' && /fake_openai\/fake-sql-pro/.test(auto.data.reasoning) && quota1 === 1 && elapsed < 8000,
  `${elapsed} ms, ${quota1} appel(s) au fournisseur saturé`
);
const auto2 = await call('POST', '/copilot/query/generate', { question: 'montant total par produit', datasourceId: dsId, textToSqlProvider: 'auto', sessionId: `s3${stamp}` }, T);
check('fournisseur en pause : plus sollicité tant que la pause dure', /fake_openai/.test(auto2.data?.reasoning || '') && (await fakeStats()).quotaCalls === 1);
const paused = (await call('GET', '/llm/admin/providers', null, A)).data.find((p) => p.id === 'quota');
check('la pause est visible dans l’administration', Boolean(paused?.coolingDownUntil), paused?.lastError?.slice(0, 60));
const dropdown = (await call('GET', '/copilot/providers', null, T)).data.sqlModels.find((m) => m.id === 'quota::q-model');
check('et dans la liste déroulante (statut « en pause »)', dropdown?.status === 'cooldown');

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} vérifications réussies`);
process.exit(passed === results.length ? 0 : 1);
