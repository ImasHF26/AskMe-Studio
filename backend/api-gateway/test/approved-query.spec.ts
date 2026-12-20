import { ApprovedQueryService } from '../src/copilot/approved-query.service';
import { DatabaseService } from '../src/common/database/database.service';
import { PostgresConnector } from '../src/connectors/engines/postgres.connector';

describe('Registre des requêtes approuvées', () => {
  const registry = new ApprovedQueryService({ dbReady: false } as unknown as DatabaseService);

  it('n’accepte que le SQL généré pour le même utilisateur et la même source', async () => {
    const sql = 'SELECT SUM(amount) AS total FROM public.orders LIMIT 1';
    await registry.approve('usr_a', 'ds_1', sql);

    await expect(registry.isApproved('usr_a', 'ds_1', `  ${sql}\n`)).resolves.toBe(true);
    await expect(registry.isApproved('usr_b', 'ds_1', sql)).resolves.toBe(false);
    await expect(registry.isApproved('usr_a', 'ds_2', sql)).resolves.toBe(false);
    await expect(registry.isApproved('usr_a', 'ds_1', `${sql} OFFSET 1`)).resolves.toBe(false);
  });
});

describe('Cache des pools PostgreSQL (connecteur)', () => {
  it('ferme les pools inutilisés depuis plus de 10 minutes', async () => {
    const connector = new PostgresConnector();
    const end = jest.fn().mockResolvedValue(undefined);
    (connector as any).poolCache.set('old', { pool: { end }, lastUsed: 0 });
    (connector as any).poolCache.set('recent', { pool: { end: jest.fn().mockResolvedValue(undefined) }, lastUsed: Date.now() });

    connector.closeIdle();

    expect(end).toHaveBeenCalled();
    expect((connector as any).poolCache.has('old')).toBe(false);
    expect((connector as any).poolCache.has('recent')).toBe(true);
    await connector.closeAll();
  });
});
