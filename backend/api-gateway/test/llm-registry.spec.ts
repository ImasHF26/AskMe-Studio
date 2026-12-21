import * as http from 'http';
import type { AddressInfo } from 'net';
import { LlmRegistryService, type LlmProvider, type LlmModel } from '../src/llm/llm-registry.service';

/**
 * Faux fournisseurs sur un vrai serveur HTTP local :
 * /openai/*  → API compatible OpenAI (chat, embeddings, models)
 * /ollama/*  → API native Ollama (/api/chat, /api/embed, /api/tags)
 * /quota/*   → répond toujours 429
 */
let server: http.Server;
let baseUrl = '';
const requests: Array<{ url: string; body: any; auth?: string }> = [];
let ollamaEmbedNaN = false;
let quotaCalls = 0;
let flakyCalls = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ url: req.url || '', body, auth: req.headers.authorization });
      const json = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(payload));
      };
      if (req.url === '/openai/chat/completions') {
        return json(200, {
          model: body.model,
          choices: [{ message: { content: 'SELECT 1' } }],
          usage: {},
          x_groq: { usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } }
        });
      }
      // Comme Gemini : tout paramètre inconnu donne un 400.
      if (req.url === '/strict/chat/completions') {
        const unknown = ['frequency_penalty', 'presence_penalty', 'top_p'].find((name) => name in body);
        return unknown
          ? json(400, [{ error: { code: 400, message: `Invalid JSON payload received. Unknown name "${unknown}": Cannot find field.` } }])
          : json(200, { model: body.model, choices: [{ message: { content: 'strict ok' } }] });
      }
      if (req.url === '/unpaid/chat/completions') return json(402, { error: 'Add usage credits' });
      if (req.url === '/openai/models') return json(200, { data: [{ id: 'b-model' }, { id: 'a-model' }] });
      if (req.url === '/ollama/api/chat') {
        return json(200, { model: body.model, message: { content: '{"ok":true}' }, prompt_eval_count: 20, eval_count: 5 });
      }
      if (req.url === '/ollama/api/embed') {
        const inputs: string[] = Array.isArray(body.input) ? body.input : [body.input];
        return json(200, {
          embeddings: inputs.map((text, index) => (ollamaEmbedNaN ? [NaN, 0, 0] : [text.length, index, 1]))
        });
      }
      if (req.url === '/ollama/api/tags') return json(200, { models: [{ name: 'bge-m3:latest' }, { name: 'sqlcoder:7b' }] });
      if (req.url?.startsWith('/quota/')) {
        quotaCalls += 1;
        return json(429, { error: 'rate limited' }, { 'retry-after': '120' });
      }
      if (req.url === '/flaky/chat/completions') {
        flakyCalls += 1;
        return flakyCalls === 1
          ? json(429, { error: 'slow down' }, { 'retry-after': '0.05' })
          : json(200, { model: body.model, choices: [{ message: { content: 'retried' } }] });
      }
      json(404, { error: 'not found' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  requests.length = 0;
  ollamaEmbedNaN = false;
  quotaCalls = 0;
  flakyCalls = 0;
});

function provider(id: string, kind: 'openai' | 'ollama', path: string, priority: number, apiKey = ''): LlmProvider {
  return { id, name: id, kind, baseUrl: `${baseUrl}${path}`, apiKey, enabled: true, priority, timeoutMs: 5000 };
}

function model(providerId: string, name: string, purposes: LlmModel['purposes'], defaultFor: LlmModel['defaultFor'] = []): LlmModel {
  return {
    id: LlmRegistryService.modelId(providerId, name),
    providerId,
    model: name,
    label: name,
    purposes,
    defaultFor,
    enabled: true,
    inputPricePerMillion: null,
    outputPricePerMillion: null,
    dimensions: null
  };
}

function registry(providers: LlmProvider[], models: LlmModel[]): LlmRegistryService {
  const reg = new LlmRegistryService();
  Object.assign(reg as any, { loaded: true, providers, models });
  return reg;
}

describe('LlmRegistryService — amorçage depuis le .env', () => {
  it('reprend les variables existantes du projet sans exposer les clés', async () => {
    const seed = LlmRegistryService.seedFromEnv({
      TEXT_TO_SQL_PROVIDER: 'openrouter',
      GROQ_API_KEY: 'gsk_secret_1234',
      GROQ_SQL_MODEL: 'qwen/qwen3-32b',
      GROQ_NARRATIVE_MODEL: 'openai/gpt-oss-120b',
      GROQ_MODEL: 'qwen/qwen3-32b',
      OPENROUTER_API_KEY: 'sk-or-secret',
      OPENROUTER_SQL_MODEL: 'nvidia/some-model:free',
      OLLAMA_BASE_CLOUD_API: 'ollama-cloud-key',
      OLLAMA_SQL_CLOUD_MODEL: 'deepseek-v4.1-flash',
      OLLAMA_LOCAL_BASE_URL: 'http://ollama:11434',
      OLLAMA_LOCAL_SQL_MODEL: 'sqlcoder:7b',
      OLLAMA_LOCAL_EMBEDDING: 'bge-m3',
      EXPERIENTIALLABS_BASE_URL: 'https://api.example.test/v1',
      EXPERIENTIALLABS_SQL_MODEL: 'deepseek-v4.1-flash'
    });
    const ids = seed.models.map((item) => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'groq::qwen/qwen3-32b',
        'groq::openai/gpt-oss-120b',
        'openrouter::nvidia/some-model:free',
        'ollama_cloud::deepseek-v4.1-flash',
        'ollama_local::sqlcoder:7b',
        'ollama_local::bge-m3',
        'experientiallabs::deepseek-v4.1-flash'
      ])
    );
    expect(seed.models.find((item) => item.id === 'openrouter::nvidia/some-model:free')?.defaultFor).toContain('sql');
    expect(seed.models.find((item) => item.id === 'ollama_local::bge-m3')?.defaultFor).toEqual(['embedding']);
    // ExperientialLabs sans clé : présent mais désactivé
    expect(seed.providers.find((item) => item.id === 'experientiallabs')?.enabled).toBe(false);
    expect(seed.providers.find((item) => item.id === 'ollama_cloud')?.baseUrl).toBe('https://ollama.com');

    const views = await registry(seed.providers, seed.models).listProviders();
    expect(JSON.stringify(views)).not.toContain('gsk_secret_1234');
    expect(views.find((item) => item.id === 'groq')).toEqual(expect.objectContaining({ hasApiKey: true, apiKeyHint: '…1234' }));
  });
});

describe('LlmRegistryService — choix du modèle', () => {
  const providers = () => [provider('fast', 'openai', '/openai', 10), provider('local', 'ollama', '/ollama', 40)];
  const models = () => [
    model('fast', 'fast-sql', ['sql']),
    model('local', 'sqlcoder:7b', ['sql'], ['sql']),
    model('local', 'bge-m3', ['embedding'], ['embedding'])
  ];

  it('met le modèle par défaut en tête, puis les autres par priorité', async () => {
    const ids = (await registry(providers(), models()).candidates('sql')).map((item) => item.model.id);
    expect(ids).toEqual(['local::sqlcoder:7b', 'fast::fast-sql']);
  });

  it('respecte le modèle choisi dans la liste déroulante et garde les autres en secours', async () => {
    const ids = (await registry(providers(), models()).candidates('sql', 'fast::fast-sql')).map((item) => item.model.id);
    expect(ids).toEqual(['fast::fast-sql', 'local::sqlcoder:7b']);
  });

  it('accepte les anciens noms de fournisseur et « static »', async () => {
    const reg = registry(providers(), models());
    expect((await reg.candidates('sql', 'local'))[0].model.id).toBe('local::sqlcoder:7b');
    expect(await reg.candidates('sql', 'static')).toEqual([]);
  });

  it('ignore les fournisseurs désactivés', async () => {
    const list = providers();
    list[1].enabled = false;
    expect((await registry(list, models()).candidates('sql')).map((item) => item.provider.id)).toEqual(['fast']);
  });

  it('la liste publique ne contient ni URL ni clé', async () => {
    const list = providers();
    list[0].apiKey = 'top-secret';
    const items = await registry(list, models()).publicModels('sql');
    expect(items[0]).toEqual(expect.objectContaining({ id: 'local::sqlcoder:7b', isDefault: true, status: 'ready' }));
    expect(JSON.stringify(items)).not.toMatch(/top-secret|127\.0\.0\.1/);
  });
});

describe('LlmRegistryService — appels réels (serveur HTTP local)', () => {
  it('appelle une API compatible OpenAI avec la clé et lit l’usage Groq (x_groq)', async () => {
    const reg = registry([provider('fast', 'openai', '/openai', 10, 'k-1')], [model('fast', 'fast-sql', ['sql'])]);
    const [candidate] = await reg.candidates('sql');
    const result = await reg.chat(candidate, { system: 's', user: 'u', maxTokens: 64 });
    expect(result).toEqual(expect.objectContaining({ content: 'SELECT 1', inputTokens: 12, outputTokens: 3, totalTokens: 15, usageReported: true }));
    expect(requests[0].auth).toBe('Bearer k-1');
    expect(requests[0].body).toEqual(expect.objectContaining({ model: 'fast-sql', max_tokens: 64 }));
  });

  it('appelle Ollama en natif (/api/chat, stream false) et compte les tokens', async () => {
    const reg = registry([provider('local', 'ollama', '/ollama', 10)], [model('local', 'sqlcoder:7b', ['sql'])]);
    const [candidate] = await reg.candidates('sql');
    const result = await reg.chat(candidate, { system: 's', user: 'u', maxTokens: 50, jsonMode: true });
    expect(result).toEqual(expect.objectContaining({ content: '{"ok":true}', inputTokens: 20, outputTokens: 5, totalTokens: 25 }));
    expect(requests[0].body).toEqual(expect.objectContaining({ stream: false, format: 'json', options: expect.objectContaining({ num_predict: 50 }) }));
    expect(requests[0].auth).toBeUndefined();
  });

  it('calcule des embeddings par lot via /api/embed', async () => {
    const reg = registry([provider('local', 'ollama', '/ollama', 10)], [model('local', 'bge-m3', ['embedding'], ['embedding'])]);
    const result = await reg.embed(['ventes', 'chiffre affaires']);
    expect(result).toEqual(expect.objectContaining({ modelId: 'local::bge-m3', dimensions: 3, vectors: [[6, 0, 1], [16, 1, 1]] }));
    expect(requests[0].body.input).toEqual(['ventes', 'chiffre affaires']);
  });

  it('rejette des vecteurs NaN (bug connu bge-m3) au lieu de les indexer', async () => {
    ollamaEmbedNaN = true;
    const reg = registry([provider('local', 'ollama', '/ollama', 10)], [model('local', 'bge-m3', ['embedding'], ['embedding'])]);
    expect(await reg.embed(['ventes'])).toBeNull();
  });

  it('synchronise les modèles disponibles (/models et /api/tags)', async () => {
    const reg = registry([provider('fast', 'openai', '/openai', 10), provider('local', 'ollama', '/ollama', 20)], []);
    expect(await reg.remoteModels('fast')).toEqual(['a-model', 'b-model']);
    expect(await reg.remoteModels('local')).toEqual(['bge-m3:latest', 'sqlcoder:7b']);
    expect(await reg.testProvider('local')).toEqual(expect.objectContaining({ ok: true, modelCount: 2 }));
  });

  it('n’envoie pas les pénalités nulles et retire les paramètres refusés par le fournisseur', async () => {
    const reg = registry([provider('g', 'openai', '/strict', 1)], [model('g', 'm', ['sql'])]);
    const [candidate] = await reg.candidates('sql');
    const options = { system: 's', user: 'u', temperature: 0, topP: 0.85, maxTokens: 100, frequencyPenalty: 0, presencePenalty: 0 };
    expect((await reg.chat(candidate, options)).content).toBe('strict ok');
    expect(requests).toHaveLength(2);
    expect(requests[0].body).not.toHaveProperty('frequency_penalty');
    expect(requests[1].body).not.toHaveProperty('top_p');
    // Le refus est mémorisé : pas de second aller-retour à l'appel suivant.
    await reg.chat(candidate, options);
    expect(requests).toHaveLength(3);
  });

  it('met en pause un fournisseur sans crédit (402) et donne un message lisible', async () => {
    const reg = registry([provider('u', 'openai', '/unpaid', 1)], [model('u', 'm', ['sql'])]);
    const [candidate] = await reg.candidates('sql');
    await expect(reg.chat(candidate, { system: 's', user: 'u' })).rejects.toThrow('u a répondu HTTP 402 : Add usage credits');
    expect(reg.isCoolingDown('u')).toBe(true);
  });

  it('réessaie une fois si Retry-After est court', async () => {
    const reg = registry([provider('flaky', 'openai', '/flaky', 10)], [model('flaky', 'm', ['sql'])]);
    const [candidate] = await reg.candidates('sql');
    expect((await reg.chat(candidate, { system: 's', user: 'u' })).content).toBe('retried');
    expect(flakyCalls).toBe(2);
  });

  it('sur quota (429 long), met le fournisseur en pause et bascule sur le suivant', async () => {
    const reg = registry(
      [provider('quota', 'openai', '/quota', 10), provider('fast', 'openai', '/openai', 20)],
      [model('quota', 'q', ['sql'], ['sql']), model('fast', 'fast-sql', ['sql'])]
    );
    const [first] = await reg.candidates('sql');
    await expect(reg.chat(first, { system: 's', user: 'u' })).rejects.toThrow(/429/);
    expect(quotaCalls).toBe(1); // pas d'attente de 120 s
    expect(reg.isCoolingDown('quota')).toBe(true);
    // le fournisseur en pause passe en dernier
    expect((await reg.candidates('sql')).map((item) => item.provider.id)).toEqual(['fast', 'quota']);
    expect((await reg.publicModels('sql')).find((item) => item.providerId === 'quota')?.status).toBe('cooldown');
  });
});
