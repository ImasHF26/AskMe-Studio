import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { DatabaseService } from '../common/database/database.service';
import { DatasourceCryptoService } from '../common/crypto/datasource-crypto.service';

/**
 * Registre des fournisseurs et modèles IA (Text-to-SQL, narration, couche sémantique, embeddings).
 *
 * - Configuration en base, administrée depuis l'interface (clés API chiffrées) ; le .env ne sert qu'à l'amorcer.
 * - Deux protocoles couvrent tous les fournisseurs : OpenAI-compatible (Groq, OpenRouter, ExperientialLabs…)
 *   et Ollama natif (/api/chat, /api/embed, /api/tags), en local comme sur Ollama Cloud.
 * - Bascule automatique : un fournisseur en 429 / panne est mis en pause, la requête passe au suivant.
 */

export type LlmProviderKind = 'openai' | 'ollama';
export type LlmPurpose = 'sql' | 'narrative' | 'semantic' | 'embedding';
export const LLM_PURPOSES: LlmPurpose[] = ['sql', 'narrative', 'semantic', 'embedding'];

export interface LlmProvider {
  id: string;
  name: string;
  kind: LlmProviderKind;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  priority: number;
  timeoutMs: number;
}

export interface LlmModel {
  id: string;
  providerId: string;
  model: string;
  label: string;
  purposes: LlmPurpose[];
  defaultFor: LlmPurpose[];
  enabled: boolean;
  inputPricePerMillion: number | null;
  outputPricePerMillion: number | null;
  dimensions: number | null;
}

export interface LlmCandidate {
  provider: LlmProvider;
  model: LlmModel;
}

export interface LlmChatOptions {
  system: string;
  user: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  stop?: string[];
  frequencyPenalty?: number;
  presencePenalty?: number;
  jsonMode?: boolean;
  /** Délai minimal pour cet appel (réponses longues) ; celui du fournisseur s'applique s'il est supérieur. */
  timeoutMs?: number;
}

/** JSON d'un modèle, avec ou sans bloc Markdown ; lève une erreur si la réponse est tronquée. */
export function parseModelJson(content: string): Record<string, unknown> {
  return JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')) as Record<string, unknown>;
}

export interface LlmChatResult {
  content: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  usageReported: boolean;
  latencyMs: number;
}

export interface LlmEmbeddingResult {
  modelId: string;
  model: string;
  dimensions: number;
  vectors: number[][];
}

/** Vue publique d'un fournisseur : la clé n'est jamais renvoyée, seulement sa présence et ses 4 derniers caractères. */
export type LlmProviderView = Omit<LlmProvider, 'apiKey'> & {
  hasApiKey: boolean;
  apiKeyHint: string;
  coolingDownUntil: string | null;
  lastError: string | null;
};

export interface LlmProviderInput {
  id?: string;
  name?: string;
  kind?: LlmProviderKind;
  baseUrl?: string;
  apiKey?: string | null;
  enabled?: boolean;
  priority?: number;
  timeoutMs?: number;
}

export interface LlmModelInput {
  providerId?: string;
  model?: string;
  label?: string;
  purposes?: LlmPurpose[];
  enabled?: boolean;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}

interface OpenAiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

class LlmHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(message);
  }
}

const DEFAULT_COOLDOWN_MS = 30_000;
/** Clé refusée ou crédit épuisé : inutile de réessayer à chaque question. */
const ACCOUNT_COOLDOWN_MS = 10 * 60_000;
/** Réglages qu'un modèle peut refuser (400) : retirés, puis l'appel est refait. */
const OPTIONAL_PARAMETERS = ['frequency_penalty', 'presence_penalty', 'top_p', 'temperature', 'stop', 'response_format', 'max_tokens'];
const MAX_COOLDOWN_MS = 10 * 60_000;

@Injectable()
export class LlmRegistryService implements OnApplicationBootstrap {
  private readonly logger = new Logger('LlmRegistry');
  private providers: LlmProvider[] = [];
  private models: LlmModel[] = [];
  private readonly cooldownUntil = new Map<string, number>();
  private readonly lastError = new Map<string, string>();
  private readonly refusedParameters = new Map<string, Set<string>>();
  private loaded = false;

  constructor(
    @Optional() private readonly database?: DatabaseService,
    @Optional() private readonly crypto?: DatasourceCryptoService
  ) {}

  // ─── Initialisation ─────────────────────────────────────────────────────────

  async onApplicationBootstrap() {
    await this.ensureLoaded();
  }

  private get persistent(): boolean {
    return Boolean(this.database?.dbReady && this.database.pool);
  }

  private async ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.persistent) {
      // Sans base (tests, outils) : configuration lue directement dans les variables d'environnement.
      const seed = LlmRegistryService.seedFromEnv();
      this.providers = seed.providers;
      this.models = seed.models;
      return;
    }
    const pool = this.database!.pool!;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_llm_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('openai', 'ollama')),
        base_url TEXT NOT NULL,
        encrypted_api_key TEXT,
        enabled BOOLEAN NOT NULL DEFAULT true,
        priority INTEGER NOT NULL DEFAULT 50,
        timeout_ms INTEGER NOT NULL DEFAULT 15000,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS app_llm_models (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL REFERENCES app_llm_providers(id) ON DELETE CASCADE,
        model TEXT NOT NULL,
        label TEXT NOT NULL,
        purposes TEXT[] NOT NULL DEFAULT '{}',
        default_for TEXT[] NOT NULL DEFAULT '{}',
        enabled BOOLEAN NOT NULL DEFAULT true,
        input_price_per_million NUMERIC,
        output_price_per_million NUMERIC,
        dimensions INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (provider_id, model)
      );
    `);
    const count = await pool.query('SELECT COUNT(*)::int AS n FROM app_llm_providers');
    if (!count.rows[0].n) {
      const seed = LlmRegistryService.seedFromEnv();
      for (const provider of seed.providers) await this.insertProvider(provider);
      for (const model of seed.models) await this.insertModel(model);
      this.logger.log(`Registre IA amorcé depuis le .env : ${seed.providers.length} fournisseur(s), ${seed.models.length} modèle(s).`);
    }
    await this.reload();
  }

  private async reload() {
    if (!this.persistent) return;
    const pool = this.database!.pool!;
    const providers = await pool.query('SELECT * FROM app_llm_providers ORDER BY priority ASC, name ASC');
    const models = await pool.query('SELECT * FROM app_llm_models ORDER BY label ASC');
    this.providers = providers.rows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      baseUrl: row.base_url,
      apiKey: this.decryptKey(row.encrypted_api_key),
      enabled: row.enabled,
      priority: row.priority,
      timeoutMs: row.timeout_ms
    }));
    this.models = models.rows.map((row) => ({
      id: row.id,
      providerId: row.provider_id,
      model: row.model,
      label: row.label,
      purposes: row.purposes || [],
      defaultFor: row.default_for || [],
      enabled: row.enabled,
      inputPricePerMillion: row.input_price_per_million === null ? null : Number(row.input_price_per_million),
      outputPricePerMillion: row.output_price_per_million === null ? null : Number(row.output_price_per_million),
      dimensions: row.dimensions
    }));
  }

  /**
   * Configuration initiale déduite du .env existant (noms de variables historiques conservés).
   * Utilisée une seule fois pour remplir la base, ou à chaque démarrage sans base.
   */
  static seedFromEnv(env: NodeJS.ProcessEnv = process.env): { providers: LlmProvider[]; models: LlmModel[] } {
    const flag = (value: string | undefined, fallback: boolean) =>
      value === undefined || value === '' ? fallback : !['0', 'false', 'no', 'off', 'disabled'].includes(value.toLowerCase());
    const timeoutMs = Number(env.TEXT_TO_SQL_TIMEOUT_MS || 15000);
    // « change-me » (valeur d'exemple) vaut absence de clé
    const key = (...names: string[]) => names.map((name) => env[name] || '').find((value) => value && value !== 'change-me') || '';
    const providers: LlmProvider[] = [];
    const models: LlmModel[] = [];
    const defaultSqlProvider = String(env.TEXT_TO_SQL_PROVIDER || '').toLowerCase();

    const addModel = (providerId: string, model: string | undefined, purposes: LlmPurpose[], defaultFor: LlmPurpose[] = []) => {
      if (!model) return;
      const id = LlmRegistryService.modelId(providerId, model);
      const existing = models.find((item) => item.id === id);
      if (existing) {
        existing.purposes = Array.from(new Set([...existing.purposes, ...purposes]));
        existing.defaultFor = Array.from(new Set([...existing.defaultFor, ...defaultFor]));
        return;
      }
      models.push({
        id,
        providerId,
        model,
        label: model,
        purposes,
        defaultFor,
        enabled: true,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        dimensions: null
      });
    };

    // Ollama local (service Docker « ollama ») : embeddings + modèle SQL local.
    providers.push({
      id: 'ollama_local',
      name: 'Ollama local',
      kind: 'ollama',
      baseUrl: env.OLLAMA_LOCAL_BASE_URL || env.OLLAMA_BASE_URL || 'http://localhost:11434',
      apiKey: '',
      enabled: flag(env.TEXT_TO_SQL_OLLAMA_LOCAL_ENABLED ?? env.TEXT_TO_SQL_OLLAMA_ENABLED, true),
      priority: 40,
      timeoutMs: Math.max(timeoutMs, 60_000) // un modèle 7B sur CPU est lent
    });
    addModel(
      'ollama_local',
      env.OLLAMA_LOCAL_SQL_MODEL || env.OLLAMA_SQL_MODEL,
      ['sql'],
      defaultSqlProvider === 'ollama' ? ['sql'] : []
    );
    addModel('ollama_local', env.OLLAMA_LOCAL_EMBEDDING || env.OLLAMA_EMBEDDING_MODEL || 'bge-m3', ['embedding'], ['embedding']);

    providers.push({
      id: 'groq',
      name: 'Groq',
      kind: 'openai',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: key('GROQ_API_KEY'),
      enabled: flag(env.TEXT_TO_SQL_GROQ_ENABLED, true) && Boolean(key('GROQ_API_KEY')),
      priority: 20,
      timeoutMs
    });
    addModel(
      'groq',
      env.GROQ_SQL_MODEL || env.TEXT_TO_SQL_GROQ_MODEL || env.TEXT_TO_SQL_MODEL || env.GROQ_MODEL || 'llama-3.1-8b-instant',
      ['sql'],
      defaultSqlProvider === 'groq' ? ['sql'] : []
    );
    addModel('groq', env.GROQ_NARRATIVE_MODEL || env.GROQ_MODEL || 'openai/gpt-oss-20b', ['narrative'], ['narrative']);
    addModel('groq', env.GROQ_MODEL || 'llama-3.1-8b-instant', ['semantic'], ['semantic']);

    providers.push({
      id: 'openrouter',
      name: 'OpenRouter',
      kind: 'openai',
      baseUrl: env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
      apiKey: key('OPENROUTER_API_KEY'),
      enabled: flag(env.TEXT_TO_SQL_OPENROUTER_ENABLED, true) && Boolean(key('OPENROUTER_API_KEY')),
      priority: 30,
      timeoutMs
    });
    addModel(
      'openrouter',
      env.OPENROUTER_SQL_MODEL || env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
      ['sql'],
      defaultSqlProvider === 'openrouter' ? ['sql'] : []
    );

    const ollamaCloudKey = key('OLLAMA_CLOUD_API_KEY', 'OLLAMA_BASE_CLOUD_API', 'OLLAMA_API_KEY');
    providers.push({
      id: 'ollama_cloud',
      name: 'Ollama Cloud',
      kind: 'ollama',
      baseUrl: env.OLLAMA_CLOUD_BASE_URL || 'https://ollama.com',
      apiKey: ollamaCloudKey,
      enabled: flag(env.TEXT_TO_SQL_OLLAMA_CLOUD_ENABLED, true) && Boolean(ollamaCloudKey),
      priority: 35,
      timeoutMs
    });
    addModel(
      'ollama_cloud',
      env.OLLAMA_SQL_CLOUD_MODEL || env.OLLAMA_BASE_CLOUD_MODEL,
      ['sql'],
      defaultSqlProvider === 'ollama_cloud' ? ['sql'] : []
    );

    if (env.EXPERIENTIALLABS_BASE_URL) {
      providers.push({
        id: 'experientiallabs',
        name: 'ExperientialLabs',
        kind: 'openai',
        baseUrl: env.EXPERIENTIALLABS_BASE_URL,
        apiKey: key('EXPERIENTIALLABS_API_KEY'),
        enabled: flag(env.EXPERIENTIALLABS_MODELS_ENABLED, true) && Boolean(key('EXPERIENTIALLABS_API_KEY')),
        priority: 45,
        timeoutMs
      });
      addModel(
        'experientiallabs',
        env.EXPERIENTIALLABS_SQL_MODEL || env.EXPERIENTIALLABS_MODEL,
        ['sql'],
        defaultSqlProvider === 'experientiallabs' ? ['sql'] : []
      );
    }

    // Toujours un modèle SQL par défaut : le premier fournisseur activé par priorité.
    if (!models.some((model) => model.defaultFor.includes('sql'))) {
      const fallback = models
        .filter((model) => model.purposes.includes('sql'))
        .sort((a, b) => providerPriority(a) - providerPriority(b))
        .find((model) => providers.find((provider) => provider.id === model.providerId)?.enabled);
      if (fallback) fallback.defaultFor.push('sql');
    }
    return { providers, models };

    function providerPriority(model: LlmModel) {
      return providers.find((provider) => provider.id === model.providerId)?.priority ?? 99;
    }
  }

  static modelId(providerId: string, model: string) {
    return `${providerId}::${model}`;
  }

  // ─── Sélection des modèles ──────────────────────────────────────────────────

  /**
   * Modèles à essayer, dans l'ordre, pour un usage.
   * `requested` : identifiant de modèle (« groq::llama-3.1-8b-instant »), nom de fournisseur historique
   * (« groq », « openrouter », « ollama »), « auto » ou « static » (aucun LLM).
   * Le modèle choisi passe en premier ; les autres servent de secours s'il est en pause ou en échec.
   */
  async candidates(purpose: LlmPurpose, requested?: string): Promise<LlmCandidate[]> {
    await this.ensureLoaded();
    const choice = String(requested || '').trim();
    if (choice === 'static') return [];

    const usable = this.models
      .filter((model) => model.enabled && model.purposes.includes(purpose))
      .map((model) => ({ model, provider: this.providers.find((provider) => provider.id === model.providerId) }))
      .filter((item): item is LlmCandidate => Boolean(item.provider?.enabled));

    const rank = (item: LlmCandidate) =>
      (this.isCoolingDown(item.provider.id) ? 1000 : 0) +
      (purpose === 'sql' && item.provider.id === 'ollama_local' ? 500 : 0) +
      (item.model.defaultFor.includes(purpose) ? 0 : 100) +
      item.provider.priority;
    const ordered = usable.sort((a, b) => rank(a) - rank(b));

    if (!choice || choice === 'auto') return ordered;
    const legacyProvider = choice === 'ollama' ? 'ollama_local' : choice;
    const preferred = ordered.filter((item) => item.model.id === choice || item.provider.id === legacyProvider);
    if (!preferred.length) return ordered;
    return [...preferred, ...ordered.filter((item) => !preferred.includes(item))];
  }

  async defaultModel(purpose: LlmPurpose): Promise<LlmCandidate | undefined> {
    return (await this.candidates(purpose))[0];
  }

  /** Modèles proposés dans les listes déroulantes (aucune information secrète). */
  async publicModels(purpose: LlmPurpose) {
    const candidates = await this.candidates(purpose);
    return candidates.map(({ provider, model }) => ({
      id: model.id,
      label: model.label,
      model: model.model,
      providerId: provider.id,
      providerName: provider.name,
      isDefault: model.defaultFor.includes(purpose),
      status: this.isCoolingDown(provider.id) ? ('cooldown' as const) : ('ready' as const),
      statusMessage: this.isCoolingDown(provider.id) ? this.lastError.get(provider.id) || 'En pause' : undefined
    }));
  }

  // ─── Appels ─────────────────────────────────────────────────────────────────

  async chat(candidate: LlmCandidate, options: LlmChatOptions): Promise<LlmChatResult> {
    const { model } = candidate;
    const provider = { ...candidate.provider, timeoutMs: Math.max(candidate.provider.timeoutMs, options.timeoutMs || 0) };
    const startedAt = Date.now();
    try {
      const result =
        provider.kind === 'ollama' ? await this.chatOllama(provider, model.model, options) : await this.chatOpenAi(provider, model.model, options);
      this.markHealthy(provider.id);
      return { ...result, latencyMs: Date.now() - startedAt };
    } catch (error) {
      this.markFailure(provider.id, error);
      throw error;
    }
  }

  /** Modèle d'embedding de référence, même s'il est en pause : il fixe l'espace vectoriel de l'index. */
  async embeddingModelId(): Promise<string | undefined> {
    const candidates = await this.candidates('embedding');
    return (candidates.find((item) => item.model.defaultFor.includes('embedding')) || candidates[0])?.model.id;
  }

  /** Vecteurs d'embedding avec le modèle demandé, sinon le premier disponible ; `null` si aucun ne répond. */
  async embed(texts: string[], modelId?: string): Promise<LlmEmbeddingResult | null> {
    if (!texts.length) return null;
    for (const candidate of await this.candidates('embedding')) {
      if (modelId && candidate.model.id !== modelId) continue;
      if (this.isCoolingDown(candidate.provider.id)) continue;
      try {
        const vectors =
          candidate.provider.kind === 'ollama'
            ? await this.embedOllama(
                { ...candidate.provider, timeoutMs: Math.min(candidate.provider.timeoutMs, 15_000) },
                candidate.model.model,
                texts
              )
            : await this.embedOpenAi(candidate.provider, candidate.model.model, texts);
        const dimensions = vectors[0]?.length || 0;
        // bge-m3 peut renvoyer des NaN avec certaines configurations GPU : un vecteur invalide n'est jamais indexé.
        if (!dimensions || vectors.length !== texts.length || vectors.some((v) => v.length !== dimensions || v.some((x) => !Number.isFinite(x)))) {
          throw new Error('vecteurs d’embedding invalides (taille ou valeurs NaN)');
        }
        this.markHealthy(candidate.provider.id);
        if (candidate.model.dimensions !== dimensions) await this.rememberDimensions(candidate.model, dimensions);
        return { modelId: candidate.model.id, model: candidate.model.model, dimensions, vectors };
      } catch (error) {
        this.markFailure(candidate.provider.id, error);
      }
    }
    return null;
  }

  private async chatOpenAi(provider: LlmProvider, model: string, options: LlmChatOptions) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = process.env.OPENROUTER_HTTP_REFERER || 'http://localhost:5173';
      headers['X-Title'] = process.env.APP_TITLE || 'AskMe Studio';
    }
    const modelKey = LlmRegistryService.modelId(provider.id, model);
    const send = () => {
      const payload: Record<string, unknown> = {
        model,
        temperature: options.temperature,
        top_p: options.topP,
        max_tokens: options.maxTokens,
        stop: options.stop?.length ? options.stop : undefined,
        // 0 = valeur par défaut : omise, car certains fournisseurs (Gemini) refusent le champ lui-même.
        frequency_penalty: options.frequencyPenalty || undefined,
        presence_penalty: options.presencePenalty || undefined,
        response_format: options.jsonMode ? { type: 'json_object' } : undefined,
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: options.user }
        ]
      };
      for (const name of this.refusedParameters.get(modelKey) || []) {
        // Les modèles de raisonnement OpenAI remplacent max_tokens par max_completion_tokens.
        if (name === 'max_tokens') payload.max_completion_tokens = payload.max_tokens;
        delete payload[name];
      }
      return this.requestJson<{
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        usage?: OpenAiUsage;
        x_groq?: { usage?: OpenAiUsage };
      }>(provider, `${trimSlash(provider.baseUrl)}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(payload) });
    };
    let body: Awaited<ReturnType<typeof send>>;
    for (;;) {
      try {
        body = await send();
        break;
      } catch (error) {
        const known = this.refusedParameters.get(modelKey) || new Set<string>();
        const refused =
          error instanceof LlmHttpError && error.status === 400
            ? OPTIONAL_PARAMETERS.find((name) => !known.has(name) && new RegExp(`\\b${name}\\b`).test(error.message))
            : undefined;
        if (!refused) throw error;
        this.refusedParameters.set(modelKey, known.add(refused));
      }
    }
    // Groq renvoie parfois l'usage seulement dans x_groq.usage
    const usage = [body.usage, body.x_groq?.usage].find((item) => item && Object.keys(item).length);
    return {
      content: body.choices?.[0]?.message?.content || '',
      model: body.model || model,
      inputTokens: usage?.prompt_tokens,
      outputTokens: usage?.completion_tokens,
      totalTokens: usage?.total_tokens,
      usageReported: Boolean(usage)
    };
  }

  private async chatOllama(provider: LlmProvider, model: string, options: LlmChatOptions) {
    const body = await this.requestJson<{
      model?: string;
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    }>(provider, `${trimSlash(provider.baseUrl)}/api/chat`, {
      method: 'POST',
      headers: this.ollamaHeaders(provider),
      body: JSON.stringify({
        model,
        stream: false,
        format: options.jsonMode ? 'json' : undefined,
        options: {
          temperature: options.temperature,
          top_p: options.topP,
          num_predict: options.maxTokens,
          stop: options.stop?.length ? options.stop : undefined
        },
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: options.user }
        ]
      })
    });
    const input = body.prompt_eval_count;
    const output = body.eval_count;
    return {
      content: body.message?.content || '',
      model: body.model || model,
      inputTokens: input,
      outputTokens: output,
      totalTokens: input !== undefined || output !== undefined ? (input || 0) + (output || 0) : undefined,
      usageReported: input !== undefined || output !== undefined
    };
  }

  private async embedOllama(provider: LlmProvider, model: string, texts: string[]): Promise<number[][]> {
    const body = await this.requestJson<{ embeddings?: number[][] }>(provider, `${trimSlash(provider.baseUrl)}/api/embed`, {
      method: 'POST',
      headers: this.ollamaHeaders(provider),
      body: JSON.stringify({ model, input: texts, truncate: true })
    });
    return body.embeddings || [];
  }

  private async embedOpenAi(provider: LlmProvider, model: string, texts: string[]): Promise<number[][]> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
    const body = await this.requestJson<{ data?: Array<{ embedding: number[]; index?: number }> }>(
      provider,
      `${trimSlash(provider.baseUrl)}/embeddings`,
      { method: 'POST', headers, body: JSON.stringify({ model, input: texts }) }
    );
    return (body.data || []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((item) => item.embedding);
  }

  /** Noms des modèles réellement proposés par le fournisseur (/models ou /api/tags). */
  async remoteModels(providerId: string): Promise<string[]> {
    const provider = await this.getProvider(providerId);
    if (provider.kind === 'ollama') {
      const body = await this.requestJson<{ models?: Array<{ name?: string; model?: string }> }>(
        provider,
        `${trimSlash(provider.baseUrl)}/api/tags`,
        { method: 'GET', headers: this.ollamaHeaders(provider) }
      );
      return (body.models || []).map((item) => String(item.name || item.model || '')).filter(Boolean).sort();
    }
    const headers: Record<string, string> = {};
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
    const body = await this.requestJson<{ data?: Array<{ id?: string }> }>(provider, `${trimSlash(provider.baseUrl)}/models`, {
      method: 'GET',
      headers
    });
    return (body.data || []).map((item) => String(item.id || '')).filter(Boolean).sort();
  }

  /** Test de connexion : la liste des modèles prouve l'URL et la clé. */
  async testProvider(providerId: string): Promise<{ ok: boolean; message: string; modelCount?: number; latencyMs: number }> {
    const startedAt = Date.now();
    try {
      const names = await this.remoteModels(providerId);
      this.markHealthy(providerId);
      return { ok: true, message: `${names.length} modèle(s) disponible(s).`, modelCount: names.length, latencyMs: Date.now() - startedAt };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error), latencyMs: Date.now() - startedAt };
    }
  }

  private ollamaHeaders(provider: LlmProvider): Record<string, string> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`; // Ollama Cloud
    return headers;
  }

  /**
   * Appel HTTP avec délai maximal du fournisseur.
   * Sur 429, une seule nouvelle tentative si Retry-After est court (LLM_RATE_LIMIT_MAX_WAIT_MS, 8 s).
   */
  private async requestJson<T>(provider: LlmProvider, url: string, init: RequestInit): Promise<T> {
    const send = () => fetch(url, { ...init, signal: AbortSignal.timeout(provider.timeoutMs) });
    // Coupure réseau brève (« fetch failed ») : un second essai évite de mettre le fournisseur en pause. Un délai dépassé n'est pas rejoué.
    let response = await send().catch((error) => {
      if (error instanceof TypeError) return send();
      throw error;
    });
    if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
      if ((retryAfterMs ?? 2000) <= Number(process.env.LLM_RATE_LIMIT_MAX_WAIT_MS || 8000)) {
        await new Promise((resolve) => setTimeout(resolve, retryAfterMs ?? 2000));
        response = await send();
      }
    }
    if (!response.ok) {
      const details = errorDetails(await response.text().catch(() => ''));
      throw new LlmHttpError(
        `${provider.name} a répondu HTTP ${response.status}${details ? ` : ${details}` : ''}`,
        response.status,
        parseRetryAfterMs(response.headers.get('retry-after'))
      );
    }
    return (await response.json()) as T;
  }

  // ─── Santé des fournisseurs (bascule) ───────────────────────────────────────

  isCoolingDown(providerId: string): boolean {
    return (this.cooldownUntil.get(providerId) || 0) > Date.now();
  }

  private markHealthy(providerId: string) {
    this.cooldownUntil.delete(providerId);
    this.lastError.delete(providerId);
  }

  /** Quota (429), compte (401-403), erreur serveur ou réseau : pause du fournisseur. Une requête invalide ne le pénalise pas. */
  private markFailure(providerId: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    this.lastError.set(providerId, message);
    const status = error instanceof LlmHttpError ? error.status : 0;
    const account = [401, 402, 403].includes(status);
    if (status && status < 500 && status !== 429 && status !== 408 && !account) return;
    const pause = account
      ? ACCOUNT_COOLDOWN_MS
      : error instanceof LlmHttpError && error.retryAfterMs
        ? error.retryAfterMs
        : DEFAULT_COOLDOWN_MS;
    this.cooldownUntil.set(providerId, Date.now() + Math.min(pause, MAX_COOLDOWN_MS));
  }

  // ─── Prix (monitoring) ──────────────────────────────────────────────────────

  priceFor(providerId: string, model: string): { inputPer1k: number; outputPer1k: number } | undefined {
    const found =
      this.models.find((item) => item.providerId === providerId && item.model === model) ||
      this.models.find((item) => item.model === model);
    if (!found || found.inputPricePerMillion === null || found.outputPricePerMillion === null) return undefined;
    return { inputPer1k: found.inputPricePerMillion / 1000, outputPer1k: found.outputPricePerMillion / 1000 };
  }

  // ─── Administration ─────────────────────────────────────────────────────────

  async listProviders(): Promise<LlmProviderView[]> {
    await this.ensureLoaded();
    return this.providers.map((provider) => this.toProviderView(provider));
  }

  async listModels(): Promise<LlmModel[]> {
    await this.ensureLoaded();
    return this.models.slice();
  }

  async createProvider(input: LlmProviderInput): Promise<LlmProviderView> {
    this.requirePersistence();
    await this.ensureLoaded();
    const id = slug(input.id || input.name || '');
    if (!id) throw new BadRequestException('Identifiant ou nom du fournisseur requis.');
    if (this.providers.some((provider) => provider.id === id)) throw new BadRequestException('Ce fournisseur existe déjà.');
    const provider: LlmProvider = {
      id,
      name: String(input.name || id).trim(),
      kind: input.kind === 'ollama' ? 'ollama' : 'openai',
      baseUrl: validateBaseUrl(input.baseUrl),
      apiKey: String(input.apiKey || ''),
      enabled: input.enabled ?? true,
      priority: clampInt(input.priority, 1, 999, 50),
      timeoutMs: clampInt(input.timeoutMs, 1000, 300_000, 15_000)
    };
    await this.insertProvider(provider);
    await this.reload();
    return this.toProviderView(provider);
  }

  async updateProvider(providerId: string, input: LlmProviderInput): Promise<LlmProviderView> {
    this.requirePersistence();
    const current = await this.getProvider(providerId);
    const next: LlmProvider = {
      ...current,
      name: input.name !== undefined ? String(input.name).trim() || current.name : current.name,
      kind: input.kind ? (input.kind === 'ollama' ? 'ollama' : 'openai') : current.kind,
      baseUrl: input.baseUrl !== undefined ? validateBaseUrl(input.baseUrl) : current.baseUrl,
      // undefined = clé inchangée, chaîne vide / null = clé supprimée
      apiKey: input.apiKey === undefined ? current.apiKey : String(input.apiKey || ''),
      enabled: input.enabled ?? current.enabled,
      priority: input.priority !== undefined ? clampInt(input.priority, 1, 999, current.priority) : current.priority,
      timeoutMs: input.timeoutMs !== undefined ? clampInt(input.timeoutMs, 1000, 300_000, current.timeoutMs) : current.timeoutMs
    };
    await this.database!.pool!.query(
      `UPDATE app_llm_providers
       SET name = $2, kind = $3, base_url = $4, encrypted_api_key = $5, enabled = $6, priority = $7, timeout_ms = $8, updated_at = now()
       WHERE id = $1`,
      [next.id, next.name, next.kind, next.baseUrl, this.encryptKey(next.apiKey), next.enabled, next.priority, next.timeoutMs]
    );
    this.markHealthy(providerId);
    await this.reload();
    return this.toProviderView(next);
  }

  async deleteProvider(providerId: string): Promise<{ success: true }> {
    this.requirePersistence();
    await this.getProvider(providerId);
    await this.database!.pool!.query('DELETE FROM app_llm_providers WHERE id = $1', [providerId]);
    await this.reload();
    return { success: true };
  }

  async createModel(input: LlmModelInput): Promise<LlmModel> {
    this.requirePersistence();
    const provider = await this.getProvider(String(input.providerId || ''));
    const name = String(input.model || '').trim();
    if (!name) throw new BadRequestException('Nom du modèle requis.');
    const model: LlmModel = {
      id: LlmRegistryService.modelId(provider.id, name),
      providerId: provider.id,
      model: name,
      label: String(input.label || name).trim(),
      purposes: validPurposes(input.purposes, ['sql']),
      defaultFor: [],
      enabled: input.enabled ?? true,
      inputPricePerMillion: priceOrNull(input.inputPricePerMillion),
      outputPricePerMillion: priceOrNull(input.outputPricePerMillion),
      dimensions: null
    };
    if (this.models.some((item) => item.id === model.id)) throw new BadRequestException('Ce modèle est déjà enregistré.');
    await this.insertModel(model);
    await this.reload();
    return model;
  }

  async updateModel(modelId: string, input: LlmModelInput): Promise<LlmModel> {
    this.requirePersistence();
    const current = await this.getModel(modelId);
    const purposes = input.purposes !== undefined ? validPurposes(input.purposes, current.purposes) : current.purposes;
    const next: LlmModel = {
      ...current,
      label: input.label !== undefined ? String(input.label).trim() || current.label : current.label,
      purposes,
      defaultFor: current.defaultFor.filter((purpose) => purposes.includes(purpose)),
      enabled: input.enabled ?? current.enabled,
      inputPricePerMillion: input.inputPricePerMillion !== undefined ? priceOrNull(input.inputPricePerMillion) : current.inputPricePerMillion,
      outputPricePerMillion: input.outputPricePerMillion !== undefined ? priceOrNull(input.outputPricePerMillion) : current.outputPricePerMillion
    };
    await this.database!.pool!.query(
      `UPDATE app_llm_models
       SET label = $2, purposes = $3, default_for = $4, enabled = $5, input_price_per_million = $6, output_price_per_million = $7
       WHERE id = $1`,
      [next.id, next.label, next.purposes, next.defaultFor, next.enabled, next.inputPricePerMillion, next.outputPricePerMillion]
    );
    await this.reload();
    return next;
  }

  /** Un seul modèle par défaut par usage. */
  async setDefault(modelId: string, purpose: LlmPurpose): Promise<LlmModel> {
    this.requirePersistence();
    const model = await this.getModel(modelId);
    if (!model.purposes.includes(purpose)) throw new BadRequestException(`Ce modèle n’est pas déclaré pour l’usage « ${purpose} ».`);
    const pool = this.database!.pool!;
    await pool.query('UPDATE app_llm_models SET default_for = array_remove(default_for, $1)', [purpose]);
    await pool.query('UPDATE app_llm_models SET default_for = array_append(default_for, $1), enabled = true WHERE id = $2', [
      purpose,
      modelId
    ]);
    await this.reload();
    return this.getModel(modelId);
  }

  async deleteModel(modelId: string): Promise<{ success: true }> {
    this.requirePersistence();
    await this.getModel(modelId);
    await this.database!.pool!.query('DELETE FROM app_llm_models WHERE id = $1', [modelId]);
    await this.reload();
    return { success: true };
  }

  private async getProvider(providerId: string): Promise<LlmProvider> {
    await this.ensureLoaded();
    const provider = this.providers.find((item) => item.id === providerId);
    if (!provider) throw new NotFoundException('Fournisseur introuvable.');
    return provider;
  }

  private async getModel(modelId: string): Promise<LlmModel> {
    await this.ensureLoaded();
    const model = this.models.find((item) => item.id === modelId);
    if (!model) throw new NotFoundException('Modèle introuvable.');
    return model;
  }

  private async rememberDimensions(model: LlmModel, dimensions: number) {
    model.dimensions = dimensions;
    if (this.persistent) {
      await this.database!.pool!.query('UPDATE app_llm_models SET dimensions = $2 WHERE id = $1', [model.id, dimensions]);
    }
  }

  private async insertProvider(provider: LlmProvider) {
    await this.database!.pool!.query(
      `INSERT INTO app_llm_providers (id, name, kind, base_url, encrypted_api_key, enabled, priority, timeout_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [provider.id, provider.name, provider.kind, provider.baseUrl, this.encryptKey(provider.apiKey), provider.enabled, provider.priority, provider.timeoutMs]
    );
  }

  private async insertModel(model: LlmModel) {
    await this.database!.pool!.query(
      `INSERT INTO app_llm_models (id, provider_id, model, label, purposes, default_for, enabled, input_price_per_million, output_price_per_million)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [model.id, model.providerId, model.model, model.label, model.purposes, model.defaultFor, model.enabled, model.inputPricePerMillion, model.outputPricePerMillion]
    );
  }

  private encryptKey(apiKey: string): string | null {
    if (!apiKey) return null;
    if (!this.crypto) throw new Error('Service de chiffrement indisponible.');
    return this.crypto.encryptJson({ apiKey });
  }

  private decryptKey(encrypted: string | null): string {
    if (!encrypted || !this.crypto) return '';
    try {
      return String(this.crypto.decryptJson(encrypted).apiKey || '');
    } catch {
      this.logger.warn('Clé API illisible (DATASOURCE_SECRET modifié ?) : ressaisissez-la dans Admin → Modèles IA.');
      return '';
    }
  }

  private requirePersistence() {
    if (!this.persistent) throw new BadRequestException('La gestion des modèles nécessite la base de données.');
  }

  private toProviderView(provider: LlmProvider): LlmProviderView {
    const { apiKey, ...rest } = provider;
    const until = this.cooldownUntil.get(provider.id);
    return {
      ...rest,
      hasApiKey: Boolean(apiKey),
      apiKeyHint: apiKey ? `…${apiKey.slice(-4)}` : '',
      coolingDownUntil: until && until > Date.now() ? new Date(until).toISOString() : null,
      lastError: this.lastError.get(provider.id) || null
    };
  }
}

/** Message utile d'une erreur JSON ({ error: { message } }, { error }, ou tableau comme Gemini), sinon le texte brut. */
function errorDetails(text: string): string {
  let message: unknown;
  try {
    const body = JSON.parse(text);
    const error = (Array.isArray(body) ? body[0] : body)?.error;
    message = typeof error === 'string' ? error : error?.message;
  } catch {
    // réponse non JSON : texte brut
  }
  return String(message || text)
    .replace(/ in organization `[^`]*`/, '') // identifiant de compte : inutile à l'écran
    .replace(/\s+/g, ' ').trim().slice(0, 200);
}

function trimSlash(url: string) {
  return url.replace(/\/+$/, '');
}

function parseRetryAfterMs(value: string | null): number | undefined {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

function slug(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function priceOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new BadRequestException('Prix invalide.');
  return parsed;
}

function validPurposes(value: unknown, fallback: LlmPurpose[]): LlmPurpose[] {
  if (!Array.isArray(value)) return fallback;
  const purposes = value.filter((item): item is LlmPurpose => LLM_PURPOSES.includes(item as LlmPurpose));
  if (!purposes.length) throw new BadRequestException('Au moins un usage est requis (sql, narrative, semantic, embedding).');
  return Array.from(new Set(purposes));
}

/** URL http(s) uniquement ; un fournisseur interne (Ollama local) reste autorisé : seuls les Admin configurent. */
function validateBaseUrl(value: unknown): string {
  const raw = String(value || '').trim();
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    return trimSlash(url.toString());
  } catch {
    throw new BadRequestException('URL du fournisseur invalide (http:// ou https://).');
  }
}
