import { DatabaseService } from '../src/common/database/database.service';

describe('DatabaseService PostgreSQL requirement', () => {
  const originalPostgresUrl = process.env.POSTGRES_URL;

  afterEach(() => {
    if (originalPostgresUrl === undefined) {
      delete process.env.POSTGRES_URL;
    } else {
      process.env.POSTGRES_URL = originalPostgresUrl;
    }
  });

  it('aborts startup when PostgreSQL is not configured', async () => {
    delete process.env.POSTGRES_URL;
    const service = new DatabaseService();

    await expect(service.onModuleInit()).rejects.toThrow(
      'POSTGRES_URL is required. Start PostgreSQL and configure the connection before starting the API Gateway.'
    );
  });
});
