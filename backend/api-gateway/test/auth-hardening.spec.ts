import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard, LoginRateLimiter, Public, Roles } from '../src/auth/auth.guard';
import { DatabaseService } from '../src/common/database/database.service';

const memoryDb = { pool: undefined, dbReady: false } as unknown as DatabaseService;

describe('Durcissement de l’authentification', () => {
  let auth: AuthService;
  beforeEach(() => {
    auth = new AuthService(memoryDb);
  });

  it('refuse un email déjà utilisé avec 409', async () => {
    await auth.register('a@example.com', 'Password123', 'A');
    await expect(auth.register('a@example.com', 'Password123', 'A')).rejects.toThrow(ConflictException);
  });

  it('un refresh token ne sert qu’une fois (rotation)', async () => {
    const { refreshToken } = await auth.register('b@example.com', 'Password123', 'B');
    const next = await auth.refresh(refreshToken);
    expect(next.refreshToken).not.toBe(refreshToken);
    await expect(auth.refresh(refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(auth.refresh(next.refreshToken)).resolves.toBeDefined();
  });

  it('logout révoque le refresh token', async () => {
    const { refreshToken } = await auth.register('c@example.com', 'Password123', 'C');
    await auth.logout(refreshToken);
    await expect(auth.refresh(refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  it('un access token n’est pas accepté comme refresh token', async () => {
    const { accessToken } = await auth.register('d@example.com', 'Password123', 'D');
    await expect(auth.refresh(accessToken)).rejects.toThrow(UnauthorizedException);
  });

  it('ADMIN_EMAILS donne le rôle Admin à l’inscription', async () => {
    process.env.ADMIN_EMAILS = 'boss@example.com';
    try {
      const { user } = await auth.register('Boss@example.com', 'Password123', 'Boss');
      expect(user.role).toBe('Admin');
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
  });

  it('le limiteur bloque après 5 échecs puis se réinitialise', () => {
    const limiter = new LoginRateLimiter();
    for (let i = 0; i < 5; i += 1) limiter.recordFailure('ip|x');
    expect(limiter.blockedFor('ip|x')).toBeGreaterThan(0);
    limiter.reset('ip|x');
    expect(limiter.blockedFor('ip|x')).toBe(0);
  });

  it('invalidateUserSessions refuse les jetons déjà émis et révoque le refresh token', async () => {
    const { accessToken, refreshToken, user } = await auth.register('f@example.com', 'Password123', 'F');
    const realNow = Date.now;
    Date.now = () => realNow() + 2000; // le changement intervient 2 s après l'émission
    try {
      await auth.invalidateUserSessions(user.id);
    } finally {
      Date.now = realNow;
    }
    expect(() => auth.requireAuthUser(accessToken)).toThrow(UnauthorizedException);
    await expect(auth.refresh(refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  describe('JwtAuthGuard', () => {
    class Routes {
      @Public() open() {}
      closed() {}
      @Roles('Admin') admin() {}
    }
    const ctx = (handler: () => void, authorization?: string) =>
      ({
        getHandler: () => handler,
        getClass: () => Routes,
        switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) })
      }) as any;

    it('laisse passer @Public, exige un jeton ailleurs et applique @Roles', async () => {
      const guard = new JwtAuthGuard(auth, new Reflector());
      const { accessToken } = await auth.register('e@example.com', 'Password123', 'E');

      expect(guard.canActivate(ctx(Routes.prototype.open))).toBe(true);
      expect(() => guard.canActivate(ctx(Routes.prototype.closed))).toThrow(UnauthorizedException);
      expect(guard.canActivate(ctx(Routes.prototype.closed, `Bearer ${accessToken}`))).toBe(true);
      expect(() => guard.canActivate(ctx(Routes.prototype.admin, `Bearer ${accessToken}`))).toThrow(ForbiddenException);
    });
  });
});
