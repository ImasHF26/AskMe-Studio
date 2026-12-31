import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { newId } from '../utils/id.utils';

@Injectable()
export class DatabaseService implements OnModuleInit {
  private readonly logger = new Logger('DatabaseService');
  readonly pool?: Pool;
  dbReady = false;
  semanticVectorReady = false;

  constructor() {
    const connectionString = process.env.POSTGRES_URL;
    if (connectionString) {
      this.pool = new Pool({ connectionString });
    }
  }

  async onModuleInit() {
    if (!this.pool) {
      throw new Error('POSTGRES_URL is required. Start PostgreSQL and configure the connection before starting the API Gateway.');
    }

    try {
      await this.pool.query('SELECT 1;');
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          full_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
        -- Jetons émis avant cette date refusés (changement de rôle, désactivation, mot de passe réinitialisé).
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ;
      `);

      await this.seedBootstrapAdmin();

      // Compte de démonstration : uniquement sur demande explicite et jamais en production.
      if (process.env.SEED_DEMO_USER === 'true' && process.env.NODE_ENV !== 'production') {
        const demoPassword = String(process.env.DEMO_USER_PASSWORD || '');
        if (demoPassword.length < 8) {
          throw new Error('DEMO_USER_PASSWORD (8 caractères minimum) est requis quand SEED_DEMO_USER=true.');
        }
        await this.pool.query(
          `INSERT INTO app_users (id, email, full_name, password_hash, role)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (email) DO NOTHING`,
          [newId('usr'), process.env.DEMO_USER_EMAIL || 'demo@askme.studio', 'Demo User', await bcrypt.hash(demoPassword, 12), 'Analyst']
        );
      }

      // Promotion Admin explicite (aucun compte n'est Admin à l'inscription).
      const adminEmails = String(process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
      if (adminEmails.length) {
        await this.pool.query("UPDATE app_users SET role = 'Admin' WHERE email = ANY($1::text[])", [adminEmails]);
      }

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_refresh_tokens (
          jti TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON app_refresh_tokens(user_id);
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_datasources (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          encrypted_credentials TEXT,
          connection_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      await this.pool.query('ALTER TABLE app_datasources ADD COLUMN IF NOT EXISTS encrypted_credentials TEXT;');
      await this.pool.query(
        "ALTER TABLE app_datasources ADD COLUMN IF NOT EXISTS connection_config JSONB NOT NULL DEFAULT '{}'::jsonb;"
      );

      // Historique des imports de fichiers (optionCSV_XLSX.md §9.7).
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_file_imports (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          original_name TEXT NOT NULL,
          format TEXT NOT NULL CHECK (format IN ('csv', 'excel', 'sqlite', 'mongodb')),
          size_bytes BIGINT,
          sha256 TEXT,
          schema_name TEXT NOT NULL,
          report JSONB NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
          error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_file_imports_datasource ON app_file_imports(datasource_id, created_at DESC);
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_approved_queries (
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          sql_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, datasource_id, sql_hash)
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_query_history (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          question TEXT NOT NULL,
          sql TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS app_chat_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          datasource_id TEXT,
          title TEXT NOT NULL,
          messages JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON app_chat_sessions(user_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_query_history_user ON app_query_history(user_id, created_at DESC);
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_tables (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          technical_name TEXT NOT NULL,
          business_name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          table_type TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_columns (
          id TEXT PRIMARY KEY,
          table_id TEXT NOT NULL REFERENCES app_semantic_tables(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          technical_name TEXT NOT NULL,
          business_name TEXT NOT NULL,
          semantic_type TEXT NOT NULL,
          data_type TEXT NOT NULL,
          is_nullable BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_kpis (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          sql_formula TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          formatting TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_synonyms (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          term TEXT NOT NULL,
          mapped_value TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);

      // Questions suggérées par l'IA à partir de la couche : l'accueil du copilote les propose.
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_questions (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          question TEXT NOT NULL,
          position INT NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_relationships (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          from_table_id TEXT NOT NULL REFERENCES app_semantic_tables(id) ON DELETE CASCADE,
          from_column_id TEXT NOT NULL REFERENCES app_semantic_columns(id) ON DELETE CASCADE,
          to_table_id TEXT NOT NULL REFERENCES app_semantic_tables(id) ON DELETE CASCADE,
          to_column_id TEXT NOT NULL REFERENCES app_semantic_columns(id) ON DELETE CASCADE,
          join_type TEXT NOT NULL,
          cardinality TEXT NOT NULL,
          confidence NUMERIC NOT NULL DEFAULT 0.5,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (datasource_id, user_id, from_table_id, from_column_id, to_table_id, to_column_id)
        );
      `);

      // Create ai_monitoring_events table for AI Monitoring module
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS ai_monitoring_events (
          id TEXT PRIMARY KEY,
          trace_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          event_type TEXT NOT NULL,
          status TEXT NOT NULL,
          response_time_ms INTEGER NOT NULL DEFAULT 0,
          llm_latency_ms INTEGER NOT NULL DEFAULT 0,
          sql_execution_time_ms INTEGER NOT NULL DEFAULT 0,
          input_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          total_tokens INTEGER NOT NULL DEFAULT 0,
          estimated_cost NUMERIC(10, 6),
          sql_status TEXT,
          semantic_context_status TEXT,
          feedback_score INTEGER,
          error_category TEXT,
          session_id TEXT, -- For per-session cost tracking
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_ai_monitoring_created ON ai_monitoring_events(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_ai_monitoring_provider ON ai_monitoring_events(provider, model);
        CREATE INDEX IF NOT EXISTS idx_ai_monitoring_trace ON ai_monitoring_events(trace_id);
        CREATE INDEX IF NOT EXISTS idx_ai_monitoring_user ON ai_monitoring_events(user_id);
        CREATE INDEX IF NOT EXISTS idx_ai_monitoring_session ON ai_monitoring_events(session_id);
      `);
      await this.pool.query('ALTER TABLE ai_monitoring_events ADD COLUMN IF NOT EXISTS session_id TEXT;');

      await this.initializeSemanticVectorStore();
      this.dbReady = true;
    } catch (error) {
      this.dbReady = false;
      console.error(
        `PostgreSQL connection or schema initialization failed: ${error instanceof Error ? error.message : 'unknown error'}`
      );
      throw new Error('The API Gateway requires a working PostgreSQL connection. Startup aborted.', { cause: error });
    }
  }

  getHealth() {
    return {
      service: 'api-gateway',
      status: this.dbReady ? 'ok' : 'error',
      persistence: this.dbReady ? 'postgresql' : 'memory',
      semanticVectorSearch: this.semanticVectorReady ? 'pgvector' : 'disabled'
    };
  }

  private async initializeSemanticVectorStore() {
    if (!this.pool) return;

    try {
      await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector;');
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS app_semantic_search_entries (
          id TEXT PRIMARY KEY,
          datasource_id TEXT NOT NULL REFERENCES app_datasources(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          entity_name TEXT NOT NULL,
          mapped_value TEXT,
          content TEXT NOT NULL,
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          embedding vector(384) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (datasource_id, user_id, entity_type, entity_id)
        );
      `);
      // Vecteurs denses (modèle d'embedding du registre, ex. bge-m3 = 1024 dimensions) : dimension libre,
      // le modèle qui les a produits est mémorisé pour ne jamais comparer deux espaces vectoriels différents.
      await this.pool.query(`
        ALTER TABLE app_semantic_search_entries
          ADD COLUMN IF NOT EXISTS dense_embedding vector,
          ADD COLUMN IF NOT EXISTS dense_model TEXT;
      `);
      await this.pool.query(`
        CREATE INDEX IF NOT EXISTS idx_semantic_search_owner
        ON app_semantic_search_entries (user_id, datasource_id, entity_type);
      `);
      await this.pool.query(`
        DROP INDEX IF EXISTS idx_semantic_search_embedding;
        CREATE INDEX IF NOT EXISTS idx_semantic_search_embedding_hnsw
        ON app_semantic_search_entries USING hnsw (embedding vector_cosine_ops);
      `);
      this.semanticVectorReady = true;
    } catch (error) {
      this.semanticVectorReady = false;
      console.warn(
        `PgVector semantic search disabled: ${error instanceof Error ? error.message : 'unknown initialization error'}.`
      );
    }
  }

  /**
   * Compte Admin injecté au démarrage (ADMIN_EMAIL / ADMIN_PASSWORD) pour toujours pouvoir administrer la plateforme.
   * Sans ADMIN_PASSWORD, un mot de passe aléatoire est généré et affiché une seule fois dans les logs.
   * Un compte existant n'est jamais écrasé : il est seulement remis Admin et actif (compte de secours).
   */
  private async seedBootstrapAdmin() {
    const email = String(process.env.ADMIN_EMAIL || 'admin@askme.local').trim().toLowerCase();
    const existing = await this.pool!.query('SELECT id FROM app_users WHERE email = $1', [email]);
    if (existing.rowCount) {
      await this.pool!.query("UPDATE app_users SET role = 'Admin', is_active = true WHERE email = $1", [email]);
      return;
    }

    const configured = String(process.env.ADMIN_PASSWORD || '');
    if (configured && configured.length < 8) {
      throw new Error('ADMIN_PASSWORD doit contenir au moins 8 caractères.');
    }
    const password = configured || randomBytes(12).toString('base64url');
    await this.pool!.query(
      `INSERT INTO app_users (id, email, full_name, password_hash, role) VALUES ($1, $2, $3, $4, 'Admin')`,
      [newId('usr'), email, process.env.ADMIN_FULL_NAME || 'Administrateur', await bcrypt.hash(password, 12)]
    );
    this.logger.warn(
      configured
        ? `Compte Admin initial créé : ${email} (mot de passe = ADMIN_PASSWORD).`
        : `Compte Admin initial créé : ${email} / ${password} — notez-le et changez-le dans « Utilisateurs ».`
    );
  }
}
