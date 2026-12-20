import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';

const INTERNAL_HOSTS = new Set([
  'postgres',
  'mongodb',
  'redis',
  'api-gateway',
  'metadata-service',
  'dashboard-service',
  'datasource-service',
  'askme_redis'
]);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Vérifie une config de source (ignore les sources sans hôte : URI Mongo).
 * `credentials` sert à reconnaître le compte de la plateforme.
 */
export async function assertAllowedDatasourceConfig(
  connectionConfig: Record<string, unknown> | undefined,
  credentials?: Record<string, unknown>,
  defaultPort = 5432
): Promise<void> {
  const host = String(connectionConfig?.host || '').trim();
  if (!host) return;
  await assertAllowedDatasourceHost(host, Number(connectionConfig?.port || defaultPort), {
    database: String(connectionConfig?.database || '').trim(),
    username: String(credentials?.username || '').trim()
  });
}

export async function assertAllowedDatasourceHost(
  host: string,
  port: number,
  target: { database?: string; username?: string } = {}
): Promise<void> {
  const h = String(host || '').trim().toLowerCase();
  // Les services de la plateforme ne sont jamais des sources légitimes ; le loopback n'est toléré qu'en dev.
  if (INTERNAL_HOSTS.has(h) || (LOOPBACK_HOSTS.has(h) && process.env.NODE_ENV === 'production')) {
    throw new BadRequestException('Cet hôte est interne à la plateforme et interdit comme source de données externe.');
  }

  const platformUrl = process.env.POSTGRES_URL;
  if (platformUrl) {
    let platform: URL | undefined;
    try {
      platform = new URL(platformUrl.includes('://') ? platformUrl : `postgresql://${platformUrl}`);
    } catch {
      platform = undefined;
    }
    if (platform?.hostname) {
      const platformDb = decodeURIComponent(platform.pathname.replace(/^\//, ''));
      const platformUser = decodeURIComponent(platform.username);
      const sameDatabase = Boolean(target.database) && target.database === platformDb;
      const sameAccount = Boolean(target.username) && target.username === platformUser;
      const refuse = () => {
        throw new BadRequestException('La base de données de la plateforme ne peut pas être configurée comme source de données.');
      };
      // Base + compte de la plateforme : refusé quel que soit l'hôte (un port publié la rend joignable autrement).
      if (sameDatabase && sameAccount) refuse();
      // Même serveur PostgreSQL : seules d'autres bases, avec un autre compte, sont acceptées.
      const [targetAddr, platformAddr] = await Promise.all([
        lookup(h).catch(() => ({ address: h })),
        lookup(platform.hostname).catch(() => ({ address: platform!.hostname }))
      ]);
      const sameServer = targetAddr.address === platformAddr.address && port === Number(platform.port || 5432);
      if (sameServer && (sameDatabase || sameAccount || !target.database)) refuse();
    }
  }

  const allowed = (process.env.ALLOWED_DATASOURCE_HOSTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(h) && h !== 'host.docker.internal') {
    throw new BadRequestException('Hôte de source de données non autorisé par la politique de sécurité.');
  }
}

/**
 * Hôte réellement contacté : dans Docker, `localhost` désigne le conteneur de la gateway,
 * on le redirige donc vers la machine hôte. Hors Docker, l'hôte est inchangé.
 * (Logique unique, partagée par le test de connexion et l'exécution.)
 */
export function resolveDatasourceRuntimeHost(host: string): string {
  if (!LOOPBACK_HOSTS.has(host.toLowerCase())) return host;
  if (!String(process.env.POSTGRES_URL || '').includes('@postgres:')) return host;
  return process.env.DATASOURCE_LOCALHOST_ALIAS || process.env.HOST_DOCKER_INTERNAL || 'host.docker.internal';
}

/**
 * Options TLS d'une source PostgreSQL : certificat vérifié par défaut.
 * `sslCa` (PEM) pour une autorité interne ; `sslRejectUnauthorized: false` reste possible mais explicite.
 */
export function buildPgSslOptions(connectionConfig: Record<string, unknown> | undefined) {
  if (!connectionConfig?.ssl) return undefined;
  return {
    rejectUnauthorized: connectionConfig.sslRejectUnauthorized !== false,
    ...(connectionConfig.sslCa ? { ca: String(connectionConfig.sslCa) } : {})
  };
}
