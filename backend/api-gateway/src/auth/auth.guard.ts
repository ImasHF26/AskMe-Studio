import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService, type AuthUser, type UserRole } from './auth.service';

const IS_PUBLIC = 'askme:isPublic';
const ROLES = 'askme:roles';

/** Route accessible sans jeton (login, register, refresh, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restreint une route (ou un contrôleur) à certains rôles. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/**
 * Guard global : toute route est protégée par défaut, y compris celles qu'on
 * oublierait de protéger à la main. Le compte authentifié est posé sur `req.user`.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; user?: AuthUser }>();
    const [scheme, token] = String(request.headers.authorization || '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException('Missing token.');
    }
    request.user = this.authService.requireAuthUser(token);

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, targets);
    if (roles?.length && !roles.includes(request.user.role)) {
      throw new ForbiddenException('Accès réservé aux rôles : ' + roles.join(', ') + '.');
    }
    return true;
  }
}

/**
 * Limiteur de tentatives de connexion en mémoire (par IP + email).
 * shortcut: compteur local au processus ; passer à Redis si plusieurs instances de la gateway tournent.
 */
@Injectable()
export class LoginRateLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();
  private readonly maxAttempts = Number(process.env.LOGIN_MAX_ATTEMPTS || 5);
  private readonly windowMs = Number(process.env.LOGIN_WINDOW_MS || 15 * 60 * 1000);

  /** Renvoie le nombre de secondes à attendre si la clé est bloquée, sinon 0. */
  blockedFor(key: string): number {
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= Date.now()) return 0;
    return entry.count >= this.maxAttempts ? Math.ceil((entry.resetAt - Date.now()) / 1000) : 0;
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    entry.count += 1;
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
