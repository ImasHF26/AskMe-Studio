import { ForbiddenException } from '@nestjs/common';
import type { CorsOptions, CorsOptionsDelegate } from '@nestjs/common/interfaces/external/cors-options.interface';

type CorsRequest = { headers: { origin?: string; host?: string } };

/** Accepte les origines déclarées, les appels sans Origin et la passerelle elle-même (Swagger). */
export function corsOptions(allowedOrigins: string[]): CorsOptionsDelegate<CorsRequest> {
  return (req, callback) => {
    const { origin, host } = req.headers;
    // Les navigateurs envoient aussi Origin sur un POST de même origine : Swagger sur http://<passerelle>/api/docs.
    const sameOrigin = !!host && (origin === `http://${host}` || origin === `https://${host}`);
    const options: CorsOptions = {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-session-id', 'x-requested-with']
    };
    if (!origin || sameOrigin || allowedOrigins.includes(origin)) callback(null as unknown as Error, options);
    else callback(new ForbiddenException('Origine non autorisée par la politique CORS.'), options);
  };
}
