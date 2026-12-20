import { BadRequestException } from '@nestjs/common';
import { SqlSecurityGuardService } from '../src/copilot/sql-security-guard.service';
import { assertAllowedDatasourceHost } from '../src/datasources/datasource-host.policy';

describe('Régressions de sécurité (audit n°2)', () => {
  const guard = new SqlSecurityGuardService();
  const layer: any = {
    tables: [{ technicalName: 'public.orders', businessName: 'Orders', columns: [
      { technicalName: 'amount', businessName: 'Montant Vente' },
      { technicalName: 'country', businessName: 'Pays' }
    ] }],
    kpis: []
  };

  it.each([
    'SELECT "pg_sleep"(5) AS pg_sleep FROM public.orders LIMIT 1',
    'SELECT "pg_read_file"(\'/etc/passwd\') AS pg_read_file FROM public.orders LIMIT 1'
  ])('rejette les fonctions entre guillemets : %s', (sql) => {
    expect(guard.validateSemanticSql(sql, layer).ok).toBe(false);
  });

  it('accepte les alias métier à plusieurs mots générés par AskMe', () => {
    const alias = guard.toSqlAlias('Total Montant Vente');
    expect(alias).toBe('total_montant_vente');
    const sql = `SELECT "country" AS "pays", SUM("amount") AS "${alias}" FROM "public"."orders" GROUP BY "country" LIMIT 20`;
    expect(guard.validateSemanticSql(sql, layer).ok).toBe(true);
  });

  it('refuse les services internes de la plateforme comme hôte de source', async () => {
    await expect(assertAllowedDatasourceHost('postgres', 5432)).rejects.toThrow(BadRequestException);
    await expect(assertAllowedDatasourceHost('redis', 6379)).rejects.toThrow(BadRequestException);
  });

  describe('base de la plateforme', () => {
    const previous = process.env.POSTGRES_URL;
    beforeAll(() => {
      process.env.POSTGRES_URL = 'postgresql://askme:secret@127.0.0.1:5432/askme';
    });
    afterAll(() => {
      process.env.POSTGRES_URL = previous;
    });

    it('refuse la base et le compte de la plateforme, même via un autre hôte ou port', async () => {
      await expect(
        assertAllowedDatasourceHost('host.docker.internal', 15432, { database: 'askme', username: 'askme' })
      ).rejects.toThrow(BadRequestException);
    });

    it('refuse la base de la plateforme sur le même serveur', async () => {
      await expect(assertAllowedDatasourceHost('127.0.0.1', 5432, { database: 'askme', username: 'autre' })).rejects.toThrow(
        BadRequestException
      );
    });

    it('accepte une autre base avec un autre compte sur le même serveur', async () => {
      await expect(assertAllowedDatasourceHost('127.0.0.1', 5432, { database: 'ventes', username: 'lecteur' })).resolves.toBeUndefined();
    });
  });
});
