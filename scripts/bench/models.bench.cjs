/**
 * Mesure les modèles IA configurés, tâche par tâche, sur quatre domaines synthétiques (domains.cjs).
 *   node models.bench.cjs <sql|narrative|semantic|embedding> <modèle,modèle…|all> [résultats.json]
 * Un modèle s'écrit « fournisseur::nom » ; il peut ne pas être enregistré, si son fournisseur l'est.
 * À lancer dans l'image de l'api-gateway (voir README.md) : les clés API restent dans le conteneur.
 * BENCH_PG_URL : base JETABLE (les tables y sont recréées). Lecture seule sur la base AskMe (POSTGRES_URL).
 */
const path = require('path');
const fs = require('fs');
const root = process.env.GATEWAY_ROOT || '/app';
const req = (name) => require(path.join(root, name));
req('node_modules/ts-node').register({ transpileOnly: true, cwd: root });
const { Pool } = req('node_modules/pg');
const { LlmRegistryService } = req('src/llm/llm-registry.service.ts');
const { DatasourceCryptoService } = req('src/common/crypto/datasource-crypto.service.ts');
const { TextToSqlGeneratorService } = req('src/copilot/text-to-sql-generator.service.ts');
const { SqlSecurityGuardService } = req('src/copilot/sql-security-guard.service.ts');
const { StatisticalForecastService } = req('src/copilot/statistical-forecast.service.ts');
const { SemanticModelingService } = req('src/semantic-layer/semantic-modeling.service.ts');
const { SemanticVectorService } = req('src/semantic-layer/semantic-vector.service.ts');
const { SemanticMcpEnricherService } = req('src/semantic-layer/semantic-mcp-enricher.service.ts');
const { recommendChart } = req('src/copilot/chart-advisor.ts');
const { paraphrases, ...domains } = require('./domains.cjs');

const [purpose, list, output] = process.argv.slice(2);
if (!process.env.BENCH_PG_URL || process.env.BENCH_PG_URL === process.env.POSTGRES_URL) throw new Error('BENCH_PG_URL doit désigner une base jetable.');
const bench = new Pool({ connectionString: process.env.BENCH_PG_URL, max: 8 });
const askme = new Pool({ connectionString: process.env.POSTGRES_URL, max: 2 });

const layerOf = (domain) => ({
  tables: Object.entries(domain.tables).map(([name, table]) => ({
    id: name, technicalName: `public.${name}`, businessName: table.label, description: '', tableType: table.type,
    columns: table.columns.map(([technicalName, businessName, semanticType, dataType]) => ({ id: technicalName, technicalName, businessName, semanticType, dataType, isNullable: false }))
  })),
  kpis: domain.kpis.map(([name, sqlFormula]) => ({ id: name, name, sqlFormula, description: '', formatting: 'number' })),
  synonyms: domain.synonyms.map(([term, mappedValue]) => ({ id: term, term, mappedValue })),
  relationships: domain.joins.map(([from, column, to]) => ({
    fromTableTechnicalName: `public.${from}`, fromColumnTechnicalName: column, toTableTechnicalName: `public.${to}`, toColumnTechnicalName: column,
    joinType: 'INNER', cardinality: 'many_to_one', confidence: 1
  }))
});

async function seed() {
  for (const domain of Object.values(domains)) {
    for (const [name, table] of Object.entries(domain.tables)) {
      await bench.query(`DROP TABLE IF EXISTS public.${name}`);
      await bench.query(`CREATE TABLE public.${name} (${table.columns.map(([c, , , type]) => `${c} ${type}`).join(', ')})`);
      await bench.query(`INSERT INTO public.${name} SELECT ${table.columns.map(([, , , type, fill]) => `(${fill})::${type}`).join(', ')} FROM generate_series(1, ${table.rows}) g`);
    }
  }
}

const cell = (value) => (value === null ? '' : value instanceof Date ? value.toISOString().slice(0, 10) : Number.isFinite(Number(value)) ? Number(value).toFixed(1) : String(value));
/** Même résultat, quels que soient l'ordre des lignes, les alias et d'éventuelles colonnes en plus. */
function sameResult(gold, got) {
  if (gold.rows.length !== got.rows.length) return false;
  const signature = (columns) => (rows) => rows.map((row) => columns.map((c) => cell(row[c])).join('|')).sort().join('\n');
  const goldNames = gold.fields.map((f) => f.name);
  const target = signature(goldNames.map((_, i) => i))(gold.rows);
  const search = (chosen) => {
    if (chosen.length === goldNames.length) return signature(chosen)(got.rows) === target;
    return got.fields.some((_, i) => !chosen.includes(i) && search([...chosen, i]));
  };
  return search([]);
}
const run = (text) => bench.query({ text, rowMode: 'array' });

const waited = new Map();
const since = (startedAt, candidate, before) => Date.now() - startedAt - ((waited.get(candidate) || 0) - before);

function serviceFor(registry, candidate) {
  // Quota par minute (offres gratuites) : on attend et on recommence, sans compter l'attente dans la latence.
  const chat = async (...args) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await registry.chat(...args);
      } catch (error) {
        if (error.status !== 429 || attempt >= 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 20_000));
        waited.set(candidate, (waited.get(candidate) || 0) + 20_000);
      }
    }
  };
  const single = { chat, candidates: async () => [candidate], isCoolingDown: () => false, priceFor: () => undefined };
  const semanticVector = Object.create(SemanticVectorService.prototype);
  const semanticModeling = Object.assign(Object.create(SemanticModelingService.prototype), { semanticVector });
  const execution = {
    supports: () => true,
    dryRun: async (_context, sql) => bench.query(`EXPLAIN ${sql}`).then(() => ({ ok: true }), (error) => ({ ok: false, sqlError: true, error: error.message }))
  };
  const service = new TextToSqlGeneratorService({}, {}, semanticModeling, semanticVector, new SqlSecurityGuardService(), execution, {}, {}, new StatisticalForecastService());
  Object.defineProperty(service, 'llm', { value: single });
  return { service, single };
}

const tasks = {
  async sql(registry, candidate) {
    const { service } = serviceFor(registry, candidate);
    const details = [];
    for (const [domain, spec] of Object.entries(domains)) {
      const layer = layerOf(spec);
      for (const [question, goldSql, expectedChart] of spec.questions) {
        const startedAt = Date.now();
        const before = waited.get(candidate) || 0;
        const result = await service.buildLlmSemanticQueryPlan(question, layer, [], 'auto', undefined, { type: 'postgresql' });
        const ms = since(startedAt, candidate, before);
        let ok = false;
        let chart;
        if (result.plan) {
          const [gold, got] = await Promise.all([run(goldSql), run(result.plan.sql).catch(() => undefined)]);
          ok = Boolean(got) && sameResult(gold, got);
          if (got) {
            const columns = got.fields.map((f) => f.name);
            chart = recommendChart(question, columns, got.rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, cell(row[i])])))).type;
          }
        }
        details.push({ domain, question, ok, ms, chart, chartOk: chart === expectedChart, sql: result.plan?.sql, tokens: result.totalTokens, notes: ok ? undefined : result.warnings });
        if (details.length >= 2 && details.every((d) => !d.sql && !d.tokens)) return { score: 0, details, stopped: 'aucune réponse' };
      }
    }
    return { score: details.filter((d) => d.ok).length / details.length, details };
  },

  async narrative(registry, candidate) {
    const { service } = serviceFor(registry, candidate);
    const details = [];
    for (const [domain, spec] of Object.entries(domains)) {
      const [question, goldSql] = spec.questions[0];
      const result = await bench.query(goldSql.replace(/$/, goldSql.includes('LIMIT') ? '' : ' ORDER BY 1,2 LIMIT 12'));
      const columns = result.fields.map((f) => f.name);
      const rows = result.rows.map((row) => Object.fromEntries(columns.map((c) => [c, Number.isFinite(Number(row[c])) ? Math.round(Number(row[c]) * 100) / 100 : row[c]])));
      const table = layerOf(spec).tables[0];
      const startedAt = Date.now();
      const { narrative, warnings } = await service.buildVerifiedNarrative(question, rows, columns, { table, metricAlias: columns[columns.length - 1], sql: goldSql });
      const known = rows.flatMap((row) => Object.values(row)).filter((v) => typeof v === 'number');
      const total = known.reduce((a, b) => a + b, 0);
      const numbers = (narrative.replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.')));
      const invented = numbers.filter((n) => n > 12 && ![...known, total].some((k) => Math.abs(k - n) <= Math.max(0.51, k * 0.002)));
      const best = rows.reduce((a, b) => (Number(b[columns[columns.length - 1]]) > Number(a[columns[columns.length - 1]]) ? b : a));
      const ok = !warnings.length && !invented.length && numbers.length > 0 && narrative.replace(/[\u00a0\u202f]/g, ' ').includes(String(best[columns[0]])) && /\b(le|la|les|des|avec|est)\b/i.test(narrative);
      details.push({ domain, ok, ms: Date.now() - startedAt, narrative, invented, notes: warnings });
    }
    return { score: details.filter((d) => d.ok).length / details.length, details };
  },

  async semantic(registry, candidate) {
    const { single } = serviceFor(registry, candidate);
    const enricher = new SemanticMcpEnricherService(single);
    const details = [];
    for (const [domain, sector] of [['hopital', 'healthcare'], ['universite', 'education']]) {
      const layer = layerOf(domains[domain]);
      const columns = layer.tables.flatMap((t) => t.columns.map((c) => ({ ...c, tableTechnicalName: t.technicalName, businessName: c.technicalName })));
      const { BUSINESS_SECTOR_PROFILES } = req('src/semantic-layer/business-sectors.config.ts');
      const businessSector = BUSINESS_SECTOR_PROFILES[sector] ? sector : Object.keys(BUSINESS_SECTOR_PROFILES).find((code) => code.startsWith(sector.slice(0, 5))) || 'sales_distribution';
      const startedAt = Date.now();
      const result = await enricher.enrich({ datasourceId: 'bench', businessSector, language: 'fr', columns, kpis: [], synonyms: [] });
      const ms = Date.now() - startedAt;
      const llm = result.model !== 'heuristic';
      const names = new Set(columns.map((c) => c.technicalName));
      const described = new Set(result.columns.filter((c) => names.has(c.technicalName) && c.suggestedBusinessName && c.suggestedBusinessName !== c.technicalName && c.description).map((c) => c.technicalName));
      const from = Object.keys(domains[domain].tables).join(' CROSS JOIN ');
      const valid = await Promise.all(result.kpis.map((k) => {
        const table = Object.entries(domains[domain].tables).find(([, t]) => t.columns.some(([c]) => new RegExp(`\\b${c}\\b`).test(k.sqlFormula)))?.[0] || from;
        return bench.query(`EXPLAIN SELECT ${k.sqlFormula} FROM ${table}`).then(() => true, () => false);
      }));
      const targets = new Set([...names, ...layer.tables.flatMap((t) => [t.technicalName, t.technicalName.split('.').pop()])]);
      const parts = {
        columns: described.size / names.size,
        kpis: valid.length ? valid.filter(Boolean).length / valid.length : 0,
        synonyms: result.synonyms.length ? result.synonyms.filter((s) => targets.has(s.mappedValue) || targets.has(s.mappedValue.split('.').pop())).length / result.synonyms.length : 0
      };
      const score = llm ? (parts.columns + parts.kpis + parts.synonyms) / 3 : 0;
      details.push({ domain, ok: score > 0.9, ms, score, parts, rejectedKpis: result.kpis.filter((_, i) => !valid[i]).map((k) => k.sqlFormula), counts: [result.columns.length, result.kpis.length, result.synonyms.length] });
    }
    return { score: details.reduce((sum, d) => sum + d.score, 0) / details.length, details };
  },

  async embedding(registry, { provider, model }) {
    const entries = Object.values(domains).flatMap((d) => layerOf(d).tables.flatMap((t) => t.columns.filter((c) => c.semanticType !== 'identifier').map((c) => ({ name: c.technicalName, text: `${c.businessName} (${c.technicalName}) — ${t.businessName}` }))));
    const embed = (texts) => (provider.kind === 'ollama' ? registry.embedOllama(provider, model.model, texts) : registry.embedOpenAi(provider, model.model, texts));
    const vectors = await embed(entries.map((e) => e.text));
    const cosine = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b));
    const details = [];
    for (const [query, expected] of paraphrases) {
      const startedAt = Date.now();
      const [vector] = await embed([query]);
      const ms = Date.now() - startedAt;
      const rank = vectors.map((v, i) => [cosine(vector, v), entries[i].name]).sort((a, b) => b[0] - a[0]).findIndex(([, name]) => name === expected) + 1;
      details.push({ question: query, ok: rank <= 3, rank, ms });
    }
    return { score: details.filter((d) => d.ok).length / details.length, mrr: details.reduce((s, d) => s + 1 / d.rank, 0) / details.length, dimensions: vectors[0].length, details };
  }
};

(async () => {
  await seed();
  const registry = new LlmRegistryService({ dbReady: true, pool: askme }, new DatasourceCryptoService());
  await registry.listProviders();
  const known = registry.models;
  // Latence réelle d'un modèle lent, au-delà du délai configuré du fournisseur.
  if (process.env.BENCH_TIMEOUT_MS) for (const provider of registry.providers) provider.timeoutMs = Number(process.env.BENCH_TIMEOUT_MS);
  const ids = list === 'all' ? known.filter((m) => m.purposes.includes(purpose)).map((m) => m.id) : list.split(',');
  const byProvider = new Map();
  for (const id of ids) {
    const [providerId, ...rest] = id.split('::');
    const provider = registry.providers.find((p) => p.id === providerId);
    if (!provider) throw new Error(`Fournisseur inconnu : ${providerId}`);
    const name = rest.join('::');
    byProvider.set(providerId, [...(byProvider.get(providerId) || []), { provider, model: known.find((m) => m.id === id) || { id, model: name, label: name } }]);
  }
  const results = [];
  // Un fournisseur à la fois en parallèle, ses modèles l'un après l'autre (quotas).
  await Promise.all(Array.from(byProvider.values(), async (candidates) => {
    for (const candidate of candidates) {
      const outcome = await tasks[purpose](registry, candidate).catch((error) => ({ score: 0, details: [], stopped: error.message }));
      const times = outcome.details.map((d) => d.ms).sort((a, b) => a - b);
      const row = { id: candidate.model.id, purpose, ...outcome, medianMs: times[Math.floor(times.length / 2)] };
      results.push(row);
      console.log(`${purpose} ${row.id} score=${(row.score * 100).toFixed(0)}% médiane=${row.medianMs ?? '—'}ms${row.mrr ? ` mrr=${row.mrr.toFixed(2)} dim=${row.dimensions}` : ''}${row.stopped ? ` arrêt: ${row.stopped}` : ''}`);
      for (const d of row.details.filter((item) => !item.ok || item.chartOk === false)) console.log(`   ✗ ${JSON.stringify({ ...d, sql: d.sql?.slice(0, 400) }).slice(0, 900)}`);
      if (output) fs.writeFileSync(output, JSON.stringify(results, null, 2));
    }
  }));
  await Promise.all([bench.end(), askme.end()]);
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
