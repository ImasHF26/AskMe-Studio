import { TextToSqlGeneratorService } from '../src/copilot/text-to-sql-generator.service';
import { DatabaseService } from '../src/common/database/database.service';
import { DatasourceManagerService } from '../src/datasources/datasource-manager.service';
import { FileImportService } from '../src/datasources/file-import/file-import.service';
import { SemanticModelingService } from '../src/semantic-layer/semantic-modeling.service';
import { SemanticVectorService } from '../src/semantic-layer/semantic-vector.service';
import { SqlSecurityGuardService } from '../src/copilot/sql-security-guard.service';
import { QueryExecutionService } from '../src/copilot/query-execution.service';
import { ConversationMemoryService } from '../src/conversation/conversation-memory.service';
import { ConversationContextResolver } from '../src/conversation/conversation-context-resolver.service';
import type { AIMonitoringService } from '../src/monitoring/ai-monitoring.service';
import type { MongoHistoryService } from '../src/history/mongo-history.service';
import { DatasourceCryptoService } from '../src/common/crypto/datasource-crypto.service';
import { DatasourceConnectionService } from '../src/datasources/datasource-connection.service';
import type { AuthUser } from '../src/auth/auth.service';
import type { SemanticLayerResponse } from '../src/semantic-layer/semantic.types';

import { LlmRegistryService } from '../src/llm/llm-registry.service';

/** Registre en mémoire limité aux modèles SQL (pas de narration réseau dans les tests). */
function sqlOnlyRegistry(env: NodeJS.ProcessEnv) {
  const seed = LlmRegistryService.seedFromEnv(env);
  const registry = new LlmRegistryService();
  return Object.assign(registry as any, {
    loaded: true,
    providers: seed.providers,
    models: seed.models.filter((model) => model.purposes.includes('sql'))
  });
}

describe('TextToSqlGeneratorService (Unit Tests)', () => {
  let generator: TextToSqlGeneratorService;
  let mockDatabase: DatabaseService;
  let datasourceManager: DatasourceManagerService;
  let semanticModeling: SemanticModelingService;
  let semanticVector: SemanticVectorService;
  let sqlGuard: SqlSecurityGuardService;
  let queryExecution: QueryExecutionService;
  let conversationMemory: ConversationMemoryService;
  let contextResolver: ConversationContextResolver;
  let recordMonitoringEvent: jest.Mock;

  const mockUser: AuthUser = {
    id: 'usr_copilot_test',
    email: 'copilot@askme.ai',
    fullName: 'Copilot Tester',
    role: 'Analyst'
  };

  const sampleSemanticLayer: SemanticLayerResponse = {
    tables: [
      {
        id: 'stb_orders',
        technicalName: 'f_ventes',
        businessName: 'Ventes',
        description: 'Commandes et transactions',
        tableType: 'fact',
        columns: [
          {
            id: 'scl_id',
            technicalName: 'id_vente',
            businessName: 'Identifiant Vente',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false
          },
          {
            id: 'scl_amount',
            technicalName: 'montant_total',
            businessName: "Chiffre d'affaires",
            semanticType: 'measure',
            dataType: 'numeric',
            isNullable: false
          },
          {
            id: 'scl_client_fk',
            technicalName: 'id_client',
            businessName: 'ID Client',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false,
            isForeignKey: true,
            references: { table: 'dim_client', column: 'id' }
          },
          {
            id: 'scl_payment_method_fk',
            technicalName: 'payment_method_id',
            businessName: 'ID Méthode Paiement',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false,
            isForeignKey: true,
            references: { table: 'dim_payment_method', column: 'payment_method_id' }
          },
          {
            id: 'scl_date_fk',
            technicalName: 'date_id',
            businessName: 'ID Date',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false,
            isForeignKey: true,
            references: { table: 'dim_date', column: 'date_id' }
          }
        ]
      },
      {
        id: 'stb_clients',
        technicalName: 'dim_client',
        businessName: 'Clients',
        description: 'Clients de la plateforme',
        tableType: 'dimension',
        columns: [
          {
            id: 'scl_client_id',
            technicalName: 'id',
            businessName: 'ID',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false
          },
          {
            id: 'scl_client_name',
            technicalName: 'nom_client',
            businessName: 'Nom du Client',
            semanticType: 'dimension',
            dataType: 'varchar',
            isNullable: false
          }
        ]
      },
      {
        id: 'stb_payment_method',
        technicalName: 'dim_payment_method',
        businessName: 'Modes de Paiement',
        description: 'Moyens et méthodes de paiement',
        tableType: 'dimension',
        columns: [
          {
            id: 'scl_pm_id',
            technicalName: 'payment_method_id',
            businessName: 'ID',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false
          },
          {
            id: 'scl_pm_name',
            technicalName: 'payment_method',
            businessName: 'Méthode de Paiement',
            semanticType: 'dimension',
            dataType: 'varchar',
            isNullable: false
          }
        ]
      },
      {
        id: 'stb_date',
        technicalName: 'dim_date',
        businessName: 'Dates',
        description: 'Dimension temporelle',
        tableType: 'dimension',
        columns: [
          {
            id: 'scl_date_id',
            technicalName: 'date_id',
            businessName: 'ID Date',
            semanticType: 'identifier',
            dataType: 'integer',
            isNullable: false
          },
          {
            id: 'scl_year',
            technicalName: 'year',
            businessName: 'Année',
            semanticType: 'dimension',
            dataType: 'integer',
            isNullable: false
          },
          {
            id: 'scl_month',
            technicalName: 'month',
            businessName: 'Mois',
            semanticType: 'dimension',
            dataType: 'integer',
            isNullable: false
          }
        ]
      }
    ],
    kpis: [
      {
        id: 'kpi_ca',
        name: "Chiffre d'affaires",
        sqlFormula: 'SUM(montant_total)',
        description: 'CA total généré',
        formatting: 'currency'
      }
    ],
    synonyms: [
      {
        id: 'syn_ca',
        term: 'ca',
        mappedValue: "Chiffre d'affaires"
      }
    ],
    relationships: [
      {
        fromTableTechnicalName: 'f_ventes',
        fromColumnTechnicalName: 'id_client',
        toTableTechnicalName: 'dim_client',
        toColumnTechnicalName: 'id',
        joinType: 'inner',
        cardinality: 'n:1',
        confidence: 0.98
      },
      {
        fromTableTechnicalName: 'f_ventes',
        fromColumnTechnicalName: 'payment_method_id',
        toTableTechnicalName: 'dim_payment_method',
        toColumnTechnicalName: 'payment_method_id',
        joinType: 'inner',
        cardinality: 'n:1',
        confidence: 0.98
      },
      {
        fromTableTechnicalName: 'f_ventes',
        fromColumnTechnicalName: 'date_id',
        toTableTechnicalName: 'dim_date',
        toColumnTechnicalName: 'date_id',
        joinType: 'inner',
        cardinality: 'n:1',
        confidence: 0.98
      }
    ]
  };

  beforeEach(() => {
    mockDatabase = {
      dbReady: false,
      pool: null,
      semanticVectorReady: false,
      query: jest.fn()
    } as unknown as DatabaseService;

    const cryptoService = new DatasourceCryptoService();
    const connectionService = new DatasourceConnectionService();
    datasourceManager = new DatasourceManagerService(mockDatabase, cryptoService, connectionService, new FileImportService(mockDatabase, cryptoService));
    semanticVector = new SemanticVectorService(mockDatabase);
    semanticModeling = new SemanticModelingService(mockDatabase, datasourceManager, semanticVector);
    sqlGuard = new SqlSecurityGuardService();
    queryExecution = new QueryExecutionService();
    conversationMemory = new ConversationMemoryService();
    contextResolver = new ConversationContextResolver();
    recordMonitoringEvent = jest.fn().mockResolvedValue(undefined);

    generator = new TextToSqlGeneratorService(
      mockDatabase,
      datasourceManager,
      semanticModeling,
      semanticVector,
      sqlGuard,
      queryExecution,
      conversationMemory,
      contextResolver,
      undefined,
      { recordEvent: recordMonitoringEvent } as unknown as AIMonitoringService
    );
  });

  it('records generated Text-to-SQL requests for monitoring', async () => {
    const result = await generator.generateQuery(mockUser, 'Combien de ventes ?');

    expect(result.status).toBe('cannot_answer');
    expect(result.traceId).toBeTruthy();
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        traceId: result.traceId,
        userId: mockUser.id,
        eventType: 'text_to_sql',
        status: 'cannot_answer'
      })
    );
  });

  it('enregistre chaque question dans l’historique détaillé MongoDB', async () => {
    const saveHistory = jest.fn().mockResolvedValue(undefined);
    const withHistory = new TextToSqlGeneratorService(
      mockDatabase, datasourceManager, semanticModeling, semanticVector, sqlGuard, queryExecution,
      conversationMemory, contextResolver, undefined,
      { recordEvent: recordMonitoringEvent, calculateEstimatedCost: () => undefined } as unknown as AIMonitoringService,
      undefined, undefined,
      { saveHistory } as unknown as MongoHistoryService
    );
    const result = await withHistory.generateQuery(mockUser, 'Combien de ventes ?', undefined, undefined, 'sess_1');

    expect(saveHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: mockUser.id,
        sessionId: 'sess_1',
        prompt: 'Combien de ventes ?',
        status: 'cannot_answer',
        modelUsed: 'not-applicable',
        metadata: expect.objectContaining({ traceId: result.traceId })
      })
    );
  });

  it('diffuse les étapes de génération et les garde dans la trace de supervision', async () => {
    const steps: string[] = [];
    await generator.generateQuery(mockUser, 'Combien de ventes ?', undefined, undefined, undefined, undefined, (event) =>
      steps.push(`${event.graph}:${event.node}`)
    );

    expect(steps).toEqual(['generate:context']);
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'text_to_sql',
        metadata: expect.objectContaining({ steps: [expect.objectContaining({ graph: 'generate', node: 'context', durationMs: expect.any(Number) })] })
      })
    );
  });

  it('diffuse les étapes d’exécution et les garde dans la trace de supervision', async () => {
    const steps: string[] = [];
    await generator.executeQuery(mockUser, 'Combien de ventes ?', 'SELECT 1', undefined, undefined, undefined, (event) => steps.push(event.node));

    expect(steps).toEqual(['guard', 'persist']);
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'sql_execution', metadata: expect.objectContaining({ steps: expect.any(Array) }) })
    );
  });

  it('records SQL execution requests for monitoring', async () => {
    const result = await generator.executeQuery(mockUser, 'Combien de ventes ?', 'SELECT 1');

    expect(result.status).toBe('cannot_answer');
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: mockUser.id,
        eventType: 'sql_execution',
        status: 'cannot_answer',
        provider: 'internal',
        model: 'sql-execution'
      })
    );
  });

  it('validates multi-dimension breakdowns and year-quarter-month drill queries', () => {
    const layer = {
      ...sampleSemanticLayer,
      tables: sampleSemanticLayer.tables.map((table) =>
        table.technicalName === 'dim_date'
          ? {
              ...table,
              columns: [
                ...table.columns,
                {
                  id: 'scl_full_date',
                  technicalName: 'full_date',
                  businessName: 'Date complète',
                  semanticType: 'date' as const,
                  dataType: 'date',
                  isNullable: false
                }
              ]
            }
          : table
      )
    };

    const multiDimension = sqlGuard.validateSemanticSql(
      'SELECT "f_ventes"."payment_method_id" AS "methode", "dim_date"."year" AS "year", COUNT(*) AS "nombre_ventes" FROM "f_ventes" JOIN "dim_date" ON "f_ventes"."date_id" = "dim_date"."date_id" GROUP BY "f_ventes"."payment_method_id", "dim_date"."year" LIMIT 20;',
      layer
    );
    const timeHierarchy = sqlGuard.validateSemanticSql(
      'SELECT EXTRACT(YEAR FROM "full_date") AS year, EXTRACT(QUARTER FROM "full_date") AS quarter, EXTRACT(MONTH FROM "full_date") AS month, COUNT(*) AS "nombre_ventes" FROM "dim_date" GROUP BY 1, 2, 3 ORDER BY year, quarter, month LIMIT 20;',
      layer
    );

    expect(multiDimension.ok).toBe(true);
    expect(timeHierarchy.ok).toBe(true);
  });

  it('records actual LLM provider and token usage without exposing monitoring metadata in the response', async () => {
    jest.spyOn(generator as any, 'generateQueryInternal').mockResolvedValue({
      status: 'ok',
      sql: 'SELECT 1',
      language: 'sql',
      canExecute: true,
      confidence: 1,
      reasoning: '',
      usedEntities: [],
      provenance: { columns: [], sqlValidated: true },
      warnings: [],
      monitoringUsage: {
        provider: 'groq',
        model: 'llama-3.1-8b-instant',
        inputTokens: 123,
        outputTokens: 17,
        totalTokens: 140,
        usageReported: true,
        llmLatencyMs: 42
      }
    });

    const result = await generator.generateQuery(mockUser, 'Combien de ventes ?', 'ds_test', 'auto');

    expect(result).not.toHaveProperty('monitoringUsage');
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'text_to_sql',
        provider: 'groq',
        model: 'llama-3.1-8b-instant',
        inputTokens: 123,
        outputTokens: 17,
        totalTokens: 140,
        metadata: expect.objectContaining({ usageReported: true }),
        llmLatencyMs: 42
      })
    );
  });

  it('should detect business intent correctly for revenue queries', () => {
    const intent = (generator as any).detectBusinessIntent('Quel est le chiffre d affaires par client ?');
    expect(intent).toBeDefined();
    expect(intent.metric).toBeDefined();
    expect(intent.entity).toBe('client');
  });

  it('does not treat product sales distributions as record-list requests', () => {
    expect((generator as any).isListRecordsQuestion('donne moi distribution des ventes par produits et par annee')).toBe(false);
    expect((generator as any).isListRecordsQuestion('donne moi la liste des produits')).toBe(true);

    const dimensionsOnlyLayer = {
      ...sampleSemanticLayer,
      tables: sampleSemanticLayer.tables.filter((table) => table.tableType !== 'fact')
    };
    expect(
      generator.buildSemanticQueryPlan(
        'donne moi distribution des ventes par produits et par annee',
        dimensionsOnlyLayer
      )
    ).toBeNull();
  });

  it('keeps the sales fact and both requested dimensions in the SQL prompt context', () => {
    const salesFact = sampleSemanticLayer.tables.find((table) => table.tableType === 'fact')!;
    const layer: SemanticLayerResponse = {
      ...sampleSemanticLayer,
      tables: [
        {
          ...salesFact,
          columns: [
            ...salesFact.columns,
            {
              id: 'scl_product_fk',
              technicalName: 'product_id',
              businessName: 'ID Produit',
              semanticType: 'identifier',
              dataType: 'integer',
              isNullable: false,
              isForeignKey: true
            },
            {
              id: 'scl_store_fk',
              technicalName: 'store_id',
              businessName: 'ID Magasin',
              semanticType: 'identifier',
              dataType: 'integer',
              isNullable: false,
              isForeignKey: true
            }
          ]
        },
        {
          id: 'stb_products',
          technicalName: 'dim_product',
          businessName: 'Dim Produit',
          description: 'Catalogue des produits',
          tableType: 'dimension',
          columns: [
            {
              id: 'scl_product_id',
              technicalName: 'product_id',
              businessName: 'ID Produit',
              semanticType: 'identifier',
              dataType: 'integer',
              isNullable: false
            },
            {
              id: 'scl_product_name',
              technicalName: 'product_name',
              businessName: 'Nom Produit',
              semanticType: 'dimension',
              dataType: 'varchar',
              isNullable: false
            }
          ]
        },
        {
          id: 'stb_stores',
          technicalName: 'dim_store',
          businessName: 'Dim Store',
          description: 'Magasins',
          tableType: 'dimension',
          columns: [
            {
              id: 'scl_store_id',
              technicalName: 'store_id',
              businessName: 'ID Magasin',
              semanticType: 'identifier',
              dataType: 'integer',
              isNullable: false
            },
            {
              id: 'scl_store_name',
              technicalName: 'store_name',
              businessName: 'Nom Magasin',
              semanticType: 'dimension',
              dataType: 'varchar',
              isNullable: false
            }
          ]
        },
        sampleSemanticLayer.tables.find((table) => table.technicalName === 'dim_date')!
      ],
      relationships: [
        ...(sampleSemanticLayer.relationships || []),
        {
          fromTableTechnicalName: 'f_ventes',
          fromColumnTechnicalName: 'product_id',
          toTableTechnicalName: 'dim_product',
          toColumnTechnicalName: 'product_id',
          joinType: 'inner',
          cardinality: 'n:1',
          confidence: 0.98
        },
        {
          fromTableTechnicalName: 'f_ventes',
          fromColumnTechnicalName: 'store_id',
          toTableTechnicalName: 'dim_store',
          toColumnTechnicalName: 'store_id',
          joinType: 'inner',
          cardinality: 'n:1',
          confidence: 0.98
        }
      ]
    };
    const context = (generator as any).buildTextToSqlPromptContext(
      'donne moi distribution des ventes par produits et par magasin',
      layer,
      []
    );

    expect(context.tables.map((table: { technicalName: string }) => table.technicalName)).toEqual(
      expect.arrayContaining(['f_ventes', 'dim_product', 'dim_store'])
    );
    expect(context.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ toTableTechnicalName: 'dim_product' }),
        expect.objectContaining({ toTableTechnicalName: 'dim_store' })
      ])
    );
    const multiDimensionPlan = generator.buildSemanticQueryPlan(
      'donne moi distribution des ventes par produits et par magasin',
      layer
    );
    expect(multiDimensionPlan?.sql).toContain('"dim_product"."product_name"');
    expect(multiDimensionPlan?.sql).toContain('"dim_store"."store_name"');
    expect(multiDimensionPlan?.sql).toContain('GROUP BY');

    const dateTable = layer.tables.find((table) => table.technicalName === 'dim_date')!;
    const distractorTables = Array.from({ length: 5 }, (_, index) => ({
      id: `stb_extra_${index}`,
      technicalName: `dim_extra_${index}`,
      businessName: `Extra Dimension ${index}`,
      description: 'Unrelated attributes',
      tableType: 'dimension' as const,
      columns: [
        {
          id: `scl_extra_id_${index}`,
          technicalName: `extra_${index}_id`,
          businessName: 'ID',
          semanticType: 'identifier' as const,
          dataType: 'integer',
          isNullable: false
        },
        {
          id: `scl_extra_label_${index}`,
          technicalName: `extra_${index}_label`,
          businessName: 'Label',
          semanticType: 'dimension' as const,
          dataType: 'varchar',
          isNullable: false
        }
      ]
    }));
    const crowdedLayer: SemanticLayerResponse = {
      ...layer,
      tables: [
        ...layer.tables.filter((table) => table.technicalName !== 'dim_date'),
        ...distractorTables,
        {
          ...dateTable,
          businessName: 'Calendar',
          description: 'Calendar dimension',
          columns: dateTable.columns.map((column) =>
            column.technicalName === 'year'
              ? { ...column, businessName: 'Year' }
              : column.technicalName === 'month'
                ? { ...column, businessName: 'Month' }
                : column
          )
        }
      ]
    };
    const timeContext = (generator as any).buildTextToSqlPromptContext(
      'donne moi distribution des ventes par produits et par annee',
      crowdedLayer,
      []
    );
    expect(timeContext.tables.map((table: { technicalName: string }) => table.technicalName)).toEqual(
      expect.arrayContaining(['f_ventes', 'dim_product', 'dim_date'])
    );
    expect(
      timeContext.tables
        .find((table: { technicalName: string }) => table.technicalName === 'dim_date')
        ?.columns.map((column: { technicalName: string }) => column.technicalName)
    ).toContain('year');
    expect(timeContext.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromTableTechnicalName: 'f_ventes',
          toTableTechnicalName: 'dim_date'
        })
      ])
    );

    const incompleteLlmPlan = (generator as any).buildSemanticQueryPlanFromSql(
      'donne moi distribution des ventes par produits et par magasin',
      'SELECT "dim_product"."product_name" AS "product", SUM("f_ventes"."montant_total") AS "sales" FROM "f_ventes" JOIN "dim_product" ON "f_ventes"."product_id" = "dim_product"."product_id" GROUP BY "dim_product"."product_name" LIMIT 100;',
      layer
    );
    expect(incompleteLlmPlan).toBeUndefined();
  });

  it('should build a deterministic semantic query plan from business intent', () => {
    const plan = generator.buildSemanticQueryPlan(
      'Quel est le chiffre d affaires par client ?',
      sampleSemanticLayer
    );

    expect(plan).toBeDefined();
    expect(plan?.table.technicalName).toBe('f_ventes');
    expect(plan?.sql).toContain('SELECT');
    expect(plan?.sql).toContain('f_ventes');
    expect(plan?.sql).toContain('montant_total');
    expect(plan?.sql).toContain('GROUP BY');
    expect(plan?.sql).toContain('LIMIT');
  });

  it('does not label a quantity sum as revenue when the semantic layer has no revenue measure', () => {
    const factTable = sampleSemanticLayer.tables.find((table) => table.tableType === 'fact')!;
    const layerWithoutRevenue: SemanticLayerResponse = {
      ...sampleSemanticLayer,
      kpis: [],
      tables: sampleSemanticLayer.tables.map((table) =>
        table.technicalName === factTable.technicalName
          ? {
              ...table,
              columns: [
                ...table.columns.filter((column) => column.technicalName !== 'montant_total'),
                {
                  id: 'scl_quantity',
                  technicalName: 'quantity',
                  businessName: 'Quantity',
                  semanticType: 'measure' as const,
                  dataType: 'numeric',
                  isNullable: false
                }
              ]
            }
          : table
      )
    };
    const question = 'Quel est le chiffre d affaires par client ?';
    const incorrectSql =
      'SELECT "dim_client"."nom_client" AS "client", SUM("f_ventes"."quantity") AS "chiffre_affaires" FROM "f_ventes" JOIN "dim_client" ON "f_ventes"."id_client" = "dim_client"."id" GROUP BY "dim_client"."nom_client" LIMIT 20;';

    expect(generator.buildSemanticQueryPlan(question, layerWithoutRevenue)).toBeNull();
    expect((generator as any).buildSemanticQueryPlanFromSql(question, incorrectSql, layerWithoutRevenue)).toBeUndefined();
  });

  it('should generate query successfully in static mode without external LLM', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_dw_eval',
      name: 'Data Warehouse',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });

    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_dw_eval`] = sampleSemanticLayer;

    const result = await generator.generateQuery(
      mockUser,
      'Total des ventes',
      'ds_dw_eval',
      'static'
    );

    expect(result.status).toBe('ok');
    expect(result.canExecute).toBe(true);
    expect(result.sql).toContain('SELECT');
    expect(result.sql).toContain('LIMIT');
    expect(result.provenance.sqlValidated).toBe(true);
  });

  it('uses the selected LLM provider instead of bypassing it for a deterministic business plan', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_groq',
      name: 'Data Warehouse',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });

    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_groq`] = sampleSemanticLayer;
    const llmPlanSpy = jest.spyOn(generator as any, 'buildLlmSemanticQueryPlan').mockResolvedValue({
      warnings: [],
      provider: 'groq',
      model: 'llama-3.1-8b-instant',
      inputTokens: 123,
      outputTokens: 17,
      llmLatencyMs: 42
    });

    const result = await generator.generateQuery(mockUser, 'Total des ventes', 'ds_groq', 'groq');

    expect(result.status).toBe('ok');
    expect(llmPlanSpy).toHaveBeenCalled();
    expect(recordMonitoringEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'groq',
        model: 'llama-3.1-8b-instant',
        inputTokens: 123,
        outputTokens: 17
      })
    );
  });

  it('does not present unverified model explanations as facts when falling back to semantic SQL', async () => {
    const previousEnabled = process.env.TEXT_TO_SQL_GROQ_ENABLED;
    process.env.TEXT_TO_SQL_GROQ_ENABLED = 'true';
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_groq_fallback',
      name: 'Data Warehouse',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });
    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_groq_fallback`] = sampleSemanticLayer;
    (generator as any).fallbackLlmRegistry = sqlOnlyRegistry({ GROQ_API_KEY: 'test-key', TEXT_TO_SQL_PROVIDER: 'groq' });
    const candidateSpy = jest.spyOn(generator as any, 'requestLlmSqlCandidate').mockResolvedValue({
      provider: 'groq',
      model: 'qwen/qwen3.8-27b',
      requestCompleted: true,
      sql: '',
      warnings: [
        'La table dim_date est manquante dans le contexte.',
        'Le modèle indique qu’il ne peut pas répondre avec les informations sémantiques disponibles.'
      ]
    });

    try {
      const result = await generator.generateQuery(mockUser, 'Total des ventes', 'ds_groq_fallback', 'groq');

      expect(result.status).toBe('ok');
      expect(result.warnings).toContain(
        'Le modèle Text-to-SQL n’a pas fourni de SQL exploitable ; AskMe a généré une requête de secours à partir de la couche sémantique.'
      );
      expect(result.warnings.join(' ')).not.toContain('dim_date est manquante');
      expect(result.warnings.join(' ')).not.toContain('ne peut pas répondre avec les informations sémantiques');
      expect(candidateSpy).toHaveBeenCalled();
    } finally {
      candidateSpy.mockRestore();
      if (previousEnabled === undefined) delete process.env.TEXT_TO_SQL_GROQ_ENABLED;
      else process.env.TEXT_TO_SQL_GROQ_ENABLED = previousEnabled;
    }
  });

  it('does not report a provider as used when no SQL model is available', async () => {
    const previousApiKey = process.env.GROQ_API_KEY;
    process.env.GROQ_API_KEY = 'change-me';

    try {
      const result = await (generator as any).buildLlmSemanticQueryPlan(
        'Total des ventes',
        sampleSemanticLayer,
        [],
        'groq'
      );

      expect(result).not.toHaveProperty('provider');
      expect(result.warnings.join(' ')).toContain('aucun modèle SQL activé');
    } finally {
      if (previousApiKey === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = previousApiKey;
    }
  });

  it('should reject out of scope / creative requests gracefully', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_dw_eval',
      name: 'Data Warehouse',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });
    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_dw_eval`] = sampleSemanticLayer;
    const result = await generator.generateQuery(
      mockUser,
      'Raconte-moi une blague sur les bases de données',
      'ds_dw_eval',
      'static'
    );

    expect(result.status).toBe('cannot_answer');
    expect(result.sql).toBe('');
    expect(result.canExecute).toBe(false);
  });

  it('should detect business intent and generate query for payment methods frequency', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_dw_eval_pm',
      name: 'Data Warehouse PM',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });
    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_dw_eval_pm`] = sampleSemanticLayer;

    const result = await generator.generateQuery(
      mockUser,
      'Quels sont les methodes de paiments les plus fréquents',
      'ds_dw_eval_pm',
      'static'
    );

    expect(result.status).toBe('ok');
    expect(result.canExecute).toBe(true);
    expect(result.sql).toContain('dim_payment_method');
    expect(result.sql).toContain('payment_method');
    expect(result.sql).toContain('COUNT(');
    expect(result.sql).toContain('GROUP BY');
    expect(result.sql).toContain('ORDER BY');
    expect(result.sql).toContain('DESC');
  });

  it('should resolve payment method dimension when specified with sales count', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_dw_eval_pm2',
      name: 'Data Warehouse PM 2',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });
    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_dw_eval_pm2`] = sampleSemanticLayer;

    const result = await generator.generateQuery(
      mockUser,
      'quels sont les methodes de paiment les plus fréquents par nombre de vente',
      'ds_dw_eval_pm2',
      'static'
    );

    expect(result.status).toBe('ok');
    expect(result.canExecute).toBe(true);
    expect(result.sql).toContain('dim_payment_method');
    expect(result.sql).toContain('payment_method');
    expect(result.sql).not.toContain('dim_produit');
  });

  it('should generate chronological time series query for monthly sales', async () => {
    datasourceManager.inMemoryDatasources.push({
      id: 'ds_dw_eval_monthly',
      name: 'Data Warehouse Monthly',
      type: 'postgresql',
      userId: mockUser.id,
      encryptedCredentials: '',
      connectionConfig: {},
      createdAt: new Date().toISOString()
    });
    semanticModeling.inMemorySemantic[`${mockUser.id}::ds_dw_eval_monthly`] = sampleSemanticLayer;

    const result = await generator.generateQuery(
      mockUser,
      'Montre les ventes mensuelles',
      'ds_dw_eval_monthly',
      'static'
    );

    expect(result.status).toBe('ok');
    expect(result.canExecute).toBe(true);
    expect(result.sql).toContain('dim_date');
    expect(result.sql).toContain('month');
    expect(result.sql).toContain('year');
    expect(result.sql).toContain('ASC');
    expect(result.sql).not.toContain('DESC');
    expect(result.reasoning).toContain('Évolution chronologique');
  });

  it('corrige le SQL du LLM en lui renvoyant l’erreur de validation (boucle de réparation)', async () => {
    const previous = { enabled: process.env.TEXT_TO_SQL_GROQ_ENABLED, repairs: process.env.TEXT_TO_SQL_MAX_REPAIRS };
    process.env.TEXT_TO_SQL_GROQ_ENABLED = 'true';
    process.env.TEXT_TO_SQL_MAX_REPAIRS = '1';
    const base = { provider: 'groq', model: 'test-model', requestCompleted: true, confidence: 0.8, reasoning: 'ok', warnings: [] };
    (generator as any).fallbackLlmRegistry = sqlOnlyRegistry({ GROQ_API_KEY: 'test-key', TEXT_TO_SQL_PROVIDER: 'groq' });
    const candidateSpy = jest
      .spyOn(generator as any, 'requestLlmSqlCandidate')
      .mockResolvedValueOnce({ ...base, sql: 'SELECT SUM(colonne_inventee) AS total FROM table_inventee LIMIT 1' }) // hors couche : rejeté
      .mockResolvedValueOnce({ ...base, sql: 'SELECT SUM(montant_total) AS total FROM f_ventes LIMIT 1' });

    try {
      const result = await (generator as any).buildLlmSemanticQueryPlan('Total des ventes', sampleSemanticLayer, [], 'groq');

      expect(candidateSpy).toHaveBeenCalledTimes(2);
      expect(candidateSpy.mock.calls[1][5]).toEqual(
        expect.objectContaining({ sql: 'SELECT SUM(colonne_inventee) AS total FROM table_inventee LIMIT 1', error: expect.any(String) })
      );
      expect(result.plan?.sql).toContain('LIMIT 1');
      expect(result.warnings.join(' ')).toContain('après 1 correction');
    } finally {
      process.env.TEXT_TO_SQL_GROQ_ENABLED = previous.enabled;
      process.env.TEXT_TO_SQL_MAX_REPAIRS = previous.repairs;
    }
  });

  it('passe au fournisseur suivant quand le premier ne renvoie pas de SQL', async () => {
    const fake = (id: string) => ({ provider: { id, name: id }, model: { id: `${id}-m`, model: `${id}-m` } });
    (generator as any).fallbackLlmRegistry = { candidates: async () => [fake('p1'), fake('p2')] };
    const base = { requestCompleted: true, confidence: 0.8, reasoning: 'ok', warnings: [] };
    const candidateSpy = jest
      .spyOn(generator as any, 'requestLlmSqlCandidate')
      .mockResolvedValueOnce({ ...base, provider: 'p1', model: 'p1-m', sql: '' })
      .mockResolvedValueOnce({ ...base, provider: 'p2', model: 'p2-m', sql: 'SELECT SUM(montant_total) AS total FROM f_ventes LIMIT 1' });

    const result = await (generator as any).buildLlmSemanticQueryPlan('Total des ventes', sampleSemanticLayer, [], 'auto');

    expect(candidateSpy).toHaveBeenCalledTimes(2);
    expect(candidateSpy.mock.calls[1][0]).toEqual(fake('p2'));
    expect(candidateSpy.mock.calls[1][5]).toBeUndefined();
    expect(result).toMatchObject({ provider: 'p2', model: 'p2-m' });
    expect(result.plan?.sql).toContain('LIMIT 1');
  });

  it('renvoie l’erreur de la base au LLM quand la validation à blanc échoue', async () => {
    const fake = { provider: { id: 'p1', name: 'p1' }, model: { id: 'p1-m', model: 'p1-m' } };
    (generator as any).fallbackLlmRegistry = { candidates: async () => [fake] };
    const previousRepairs = process.env.TEXT_TO_SQL_MAX_REPAIRS;
    process.env.TEXT_TO_SQL_MAX_REPAIRS = '1';
    const base = { provider: 'p1', model: 'p1-m', requestCompleted: true, confidence: 0.8, reasoning: 'ok', warnings: [] };
    const candidateSpy = jest
      .spyOn(generator as any, 'requestLlmSqlCandidate')
      .mockResolvedValue({ ...base, sql: 'SELECT SUM(montant_total) AS total FROM f_ventes LIMIT 1' });
    const journal = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(queryExecution, 'supports').mockReturnValue(true);
    jest
      .spyOn(queryExecution, 'dryRun')
      .mockResolvedValueOnce({ ok: false, sqlError: true, error: 'colonne absente' })
      .mockResolvedValueOnce({ ok: true });

    try {
      const result = await (generator as any).buildLlmSemanticQueryPlan('Total des ventes', sampleSemanticLayer, [], 'auto', undefined, {
        type: 'postgresql'
      });
      expect(candidateSpy).toHaveBeenCalledTimes(2);
      expect(candidateSpy.mock.calls[1][5]).toEqual(expect.objectContaining({ error: 'colonne absente' }));
      // L'échec surmonté va au journal ; l'utilisateur ne voit que le résultat.
      expect(journal.mock.calls.flat().join(' ')).toContain('refusé par la base');
      expect(result.warnings.join(' ')).not.toContain('refusé par la base');
      expect(result.plan).toBeDefined();
    } finally {
      journal.mockRestore();
      if (previousRepairs === undefined) delete process.env.TEXT_TO_SQL_MAX_REPAIRS;
      else process.env.TEXT_TO_SQL_MAX_REPAIRS = previousRepairs;
    }
  });
});
