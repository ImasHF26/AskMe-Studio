import { Controller, INestApplication, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { corsOptions } from '../src/config/cors';

@Controller()
class PingController {
  @Post('ping')
  ping() {
    return { ok: true };
  }
}

@Module({ controllers: [PingController] })
class PingModule {}

describe('politique CORS', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    app = await NestFactory.create(PingModule, { logger: false });
    app.enableCors(corsOptions(['http://127.0.0.2:15173']));
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  });
  afterAll(() => app.close());

  const post = (origin?: string) =>
    fetch(`${url}/ping`, { method: 'POST', headers: origin ? { Origin: origin } : {} });

  it('accepte Swagger, servi par la passerelle elle-même', async () => {
    expect((await post(url)).status).toBe(201);
  });

  it('accepte le frontend déclaré et les appels sans Origin', async () => {
    const res = await post('http://127.0.0.2:15173');
    expect(res.status).toBe(201);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://127.0.0.2:15173');
    expect((await post()).status).toBe(201);
  });

  it.each(['http://pirate.example', 'http://127.0.0.1:1', 'null'])('refuse %s en 403, sans en-tête CORS', async (origin) => {
    const res = await post(origin);
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
