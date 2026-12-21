import { TextToSqlGeneratorService } from '../src/copilot/text-to-sql-generator.service';
import { SqlSecurityGuardService } from '../src/copilot/sql-security-guard.service';
import { StatisticalForecastService } from '../src/copilot/statistical-forecast.service';
import { SemanticModelingService } from '../src/semantic-layer/semantic-modeling.service';
import { SemanticVectorService } from '../src/semantic-layer/semantic-vector.service';

const col = (technicalName: string, businessName: string, semanticType: string, dataType = 'text') => ({
  id: technicalName, technicalName, businessName, semanticType, dataType, isNullable: true
});
const rel = (table: string, column: string) => ({
  fromTableTechnicalName: 'public.matchs', fromColumnTechnicalName: column, toTableTechnicalName: table, toColumnTechnicalName: column,
  joinType: 'INNER', cardinality: 'many_to_one', confidence: 1
});
/** Football : ses mots (« sport », « football ») étaient refusés comme hors sujet avant l'examen de la couche. */
const football: any = {
  tables: [
    {
      id: 'm', technicalName: 'public.matchs', businessName: 'Matchs de football', description: '', tableType: 'fact',
      columns: [
        col('match_id', 'Match Id', 'identifier', 'integer'), col('equipe_id', 'Equipe Id', 'identifier', 'integer'),
        col('date_id', 'Date Id', 'identifier', 'integer'), col('buts', 'Buts marqués', 'measure', 'integer'),
        col('spectateurs', 'Spectateurs', 'measure', 'integer')
      ]
    },
    {
      id: 'e', technicalName: 'public.dim_equipe', businessName: 'Equipes', description: '', tableType: 'dimension',
      columns: [col('equipe_id', 'Equipe Id', 'identifier', 'integer'), col('nom_equipe', 'Nom équipe', 'dimension'), col('ligue', 'Ligue', 'dimension'), col('pays', 'Pays', 'dimension')]
    },
    {
      id: 'd', technicalName: 'public.dim_calendrier', businessName: 'Calendrier', description: '', tableType: 'dimension',
      columns: [col('date_id', 'Date Id', 'identifier', 'integer'), col('jour', 'Jour', 'date', 'date'), col('annee', 'Année', 'date', 'integer')]
    },
    { id: 'p', technicalName: 'public.pg_stat_statements', businessName: 'Statistiques des requêtes', description: '', tableType: 'fact', columns: [col('calls', 'Total buts', 'measure', 'bigint')] }
  ],
  kpis: [],
  synonyms: [],
  relationships: [rel('public.dim_equipe', 'equipe_id'), rel('public.dim_calendrier', 'date_id')]
};

describe('AskMe ne dépend pas d’un métier', () => {
  const guard = new SqlSecurityGuardService();
  const semanticVector = Object.create(SemanticVectorService.prototype);
  const semanticModeling = Object.assign(Object.create(SemanticModelingService.prototype), { semanticVector });
  const generator = new TextToSqlGeneratorService(
    {} as any, {} as any, semanticModeling, semanticVector, guard, {} as any, {} as any, {} as any, new StatisticalForecastService()
  ) as any;
  const scope = (question: string) => generator.validateQuestionScope(question, football, [], generator.classifyBeforeLayer(question));

  it('accepte une question du domaine de la source et refuse le hors sujet', () => {
    expect(scope('Quelle équipe de football a le plus de spectateurs ?').ok).toBe(true);
    expect(scope('Raconte-moi une blague').ok).toBe(false);
    expect(scope('Quelle est la météo à Paris ?').ok).toBe(false);
    expect(scope('supprime les matchs').category).toBe('DESTRUCTIVE_REQUEST');
  });

  it('les exemples proposés viennent de la source', () => {
    expect(scope('Quelle est la météo à Paris ?').reformulation).toContain('Buts marqués par Nom équipe');
  });

  it('le contexte du LLM contient les faits, les dimensions citées et le calendrier, sans vue système', () => {
    const names = (question: string) => generator.buildTextToSqlPromptContext(question, football, []).tables.map((table: any) => table.technicalName);
    expect(names('total buts par ligue')).toEqual(expect.arrayContaining(['public.matchs', 'public.dim_equipe']));
    expect(names('évolution des spectateurs par ligue et par année')).toEqual(
      expect.arrayContaining(['public.matchs', 'public.dim_equipe', 'public.dim_calendrier'])
    );
    expect(names('total buts')).not.toContain('public.pg_stat_statements');
  });

  it('valide le SQL d’un LLM et explique précisément un refus', () => {
    const sql =
      'SELECT "public"."dim_equipe"."pays" AS "pays", "public"."dim_equipe"."ligue" AS "ligue", SUM("public"."matchs"."buts") AS "total_buts" FROM "public"."matchs" JOIN "public"."dim_equipe" ON "public"."matchs"."equipe_id" = "public"."dim_equipe"."equipe_id" GROUP BY "public"."dim_equipe"."pays", "public"."dim_equipe"."ligue" LIMIT 500';
    expect(generator.sqlMismatch('buts marqués par pays empilé par ligue', sql, football)).toBeUndefined();
    const partial = sql.replace('"public"."dim_equipe"."ligue" AS "ligue", ', '').replace(', "public"."dim_equipe"."ligue" LIMIT', ' LIMIT');
    expect(generator.sqlMismatch('buts marqués par pays empilé par ligue', partial, football)).toContain('découpage par ligue');
    expect(generator.sqlMismatch('spectateurs par pays', sql, football)).toContain('Spectateurs');
  });

  it('« discount_amount » est un montant : « count » n’y est pas un mot', () => {
    const column = (technicalName: string, businessName: string) => ({ technicalName, businessName, semanticType: 'measure', dataType: 'numeric' });
    const sales: any = {
      tables: [{ technicalName: 'public.ventes', businessName: 'Ventes', tableType: 'fact', columns: [column('discount_amount', 'Remise'), column('item_count', 'Articles')] }],
      kpis: [], synonyms: [], relationships: []
    };
    const sum = (name: string) => `SELECT SUM(public.ventes.${name}) AS total FROM public.ventes LIMIT 1`;
    expect(generator.sqlMismatch('montant total', sum('discount_amount'), sales)).toBeUndefined();
    expect(generator.sqlMismatch('montant total', sum('item_count'), sales)).toContain('additionne une quantité');
  });
});
