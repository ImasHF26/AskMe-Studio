import { ForbiddenException, Logger } from '@nestjs/common';
import type { AppService } from '../src/app.service';
import { TextToSqlController } from '../src/text-to-sql/text-to-sql.controller';

const run = async (error: Error) => {
  const chunks: string[] = [];
  const res = { status: jest.fn(), setHeader: jest.fn(), write: (chunk: string) => chunks.push(chunk), end: jest.fn() };
  const app = { requireAuthUser: () => ({ id: 'u' }), generateQuery: () => Promise.reject(error) } as unknown as AppService;
  await new TextToSqlController(app).generateStream('Bearer x', undefined, { question: 'q' } as never, res);
  return { body: chunks.join(''), res };
};

describe('erreurs des routes en flux', () => {
  let log: jest.SpyInstance;
  beforeEach(() => (log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)));
  afterEach(() => log.mockRestore());

  it('journalise une erreur inattendue sans la révéler au navigateur', async () => {
    const { body, res } = await run(new Error('connexion refusée à 10.0.0.4'));
    expect(body).toContain('"status":500');
    expect(body).not.toContain('10.0.0.4');
    expect(res.end).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).toContain('10.0.0.4');
  });

  it('transmet une erreur HTTP sans la journaliser', async () => {
    const { body } = await run(new ForbiddenException('Accès refusé'));
    expect(body).toContain('"status":403');
    expect(log).not.toHaveBeenCalled();
  });
});
