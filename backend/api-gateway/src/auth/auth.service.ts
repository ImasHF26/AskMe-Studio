import { ConflictException, Injectable, OnApplicationBootstrap, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { SignOptions } from 'jsonwebtoken';
import { DatabaseService } from '../common/database/database.service';
import { newId } from '../common/utils/id.utils';

export type UserRole = 'Admin' | 'Analyst' | 'Viewer';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  type?: 'access' | 'refresh';
  jti?: string;
  exp?: number;
  iat?: number;
}

interface UserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

/**
 * AuthService — responsabilité unique : gestion des comptes utilisateurs et des tokens JWT.
 *
 * Supporte deux modes de persistance :
 *  - **PostgreSQL** (production) : accès via DatabaseService.pool.
 *  - **In-memory** (dev / tests) : tableau `inMemoryUsers` alloué localement.
 *
 * Le secret JWT est lu depuis la variable d'environnement JWT_SECRET.
 * En développement, un warning est émis si la valeur est 'change-me'.
 */
@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly jwtSecret = process.env.JWT_SECRET || 'change-me';

  /** Stockage utilisateurs in-memory (utilisé quand PostgreSQL n'est pas disponible). */
  readonly inMemoryUsers: UserRecord[] = [];
  private readonly inMemoryRefreshTokens = new Map<string, string>();
  /** userId → date (s) avant laquelle les access tokens sont refusés ; chargé au démarrage, mis à jour par l'admin. */
  private readonly tokensValidAfter = new Map<string, number>();

  constructor(private readonly database: DatabaseService) {}

  // ─── Inscription ────────────────────────────────────────────────────────────

  async register(email: string, password: string, fullName: string): Promise<AuthResponse> {
    const normalizedEmail = email.trim().toLowerCase();
    const safeName = fullName.trim();
    const passwordHash = await bcrypt.hash(password, 12);
    const role: UserRole = this.isConfiguredAdmin(normalizedEmail) ? 'Admin' : 'Analyst';

    if (this.database.dbReady && this.database.pool) {
      const existing = await this.database.pool.query(
        'SELECT id FROM app_users WHERE email = $1 LIMIT 1',
        [normalizedEmail]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        throw new ConflictException('Email already exists.');
      }

      const id = newId('usr');
      await this.database.pool.query(
        `INSERT INTO app_users (id, email, full_name, password_hash, role) VALUES ($1, $2, $3, $4, $5)`,
        [id, normalizedEmail, safeName, passwordHash, role]
      );

      const user: AuthUser = { id, email: normalizedEmail, fullName: safeName, role };
      return this.issueTokens(user);
    }

    // ── Fallback in-memory ──────────────────────────────────────────────────
    const exists = this.inMemoryUsers.find((u) => u.email === normalizedEmail);
    if (exists) {
      throw new ConflictException('Email already exists.');
    }

    const id = newId('usr');
    this.inMemoryUsers.push({
      id,
      email: normalizedEmail,
      fullName: safeName,
      role,
      passwordHash,
      createdAt: new Date().toISOString()
    });

    const user: AuthUser = { id, email: normalizedEmail, fullName: safeName, role };
    return this.issueTokens(user);
  }

  // ─── Connexion ───────────────────────────────────────────────────────────────

  async login(email: string, password: string): Promise<AuthResponse> {
    const normalizedEmail = email.trim().toLowerCase();

    if (this.database.dbReady && this.database.pool) {
      const result = await this.database.pool.query(
        'SELECT id, email, full_name, password_hash, role, is_active FROM app_users WHERE email = $1 LIMIT 1',
        [normalizedEmail]
      );

      if (!result.rowCount) {
        throw new UnauthorizedException('Invalid credentials.');
      }

      const row = result.rows[0];
      if (!(await bcrypt.compare(password, row.password_hash))) {
        throw new UnauthorizedException('Invalid credentials.');
      }
      if (row.is_active === false) {
        throw new UnauthorizedException('Ce compte est désactivé.');
      }

      const user: AuthUser = {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role as UserRole
      };

      return this.issueTokens(user);
    }

    // ── Fallback in-memory ──────────────────────────────────────────────────
    const found = this.inMemoryUsers.find((u) => u.email === normalizedEmail);
    if (!found) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    if (!(await bcrypt.compare(password, found.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    const user: AuthUser = {
      id: found.id,
      email: found.email,
      fullName: found.fullName,
      role: found.role
    };

    return this.issueTokens(user);
  }

  // ─── Refresh Token ──────────────────────────────────────────────────────────

  async refresh(refreshToken: string): Promise<AuthResponse> {
    if (!refreshToken) {
      throw new UnauthorizedException('Missing refresh token.');
    }

    let payload: JwtPayload;
    try {
      payload = jwt.verify(refreshToken, this.jwtSecret, { algorithms: ['HS256'] }) as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    if (payload.type !== 'refresh' || !payload.jti) {
      throw new UnauthorizedException('Token is not a valid refresh token.');
    }
    // Rotation : un refresh token ne sert qu'une fois ; réutilisé ou révoqué, il est refusé.
    if (!(await this.consumeRefreshToken(payload.jti, payload.sub))) {
      throw new UnauthorizedException('Refresh token revoked or already used.');
    }

    const user = await this.findUserById(payload.sub);
    return this.issueTokens(user);
  }

  // ─── Utilisateur courant ─────────────────────────────────────────────────────

  async getCurrentUser(token: string): Promise<AuthUser> {
    const payload = this.verifyToken(token);
    if (payload.type !== 'access') {
      throw new UnauthorizedException('Invalid access token type.');
    }
    return this.findUserById(payload.sub);
  }

  private async findUserById(userId: string): Promise<AuthUser> {
    if (this.database.dbReady && this.database.pool) {
      const result = await this.database.pool.query(
        'SELECT id, email, full_name, role FROM app_users WHERE id = $1 AND is_active = true LIMIT 1',
        [userId]
      );

      if (result.rowCount && result.rowCount > 0) {
        const row = result.rows[0];
        return {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role as UserRole
        };
      }
    }

    // Mode sans base (tests) : seuls les comptes réellement enregistrés en mémoire sont acceptés.
    const stored = this.inMemoryUsers.find((item) => item.id === userId);
    if (!this.database.dbReady && stored) {
      return { id: stored.id, email: stored.email, fullName: stored.fullName, role: stored.role };
    }

    throw new UnauthorizedException('User no longer exists or database unavailable.');
  }

  /**
   * Vérifie le token Bearer et retourne l'AuthUser sans requête base.
   * Utilisé dans les middlewares rapides (pas besoin de vérification base).
   */
  requireAuthUser(rawToken?: string): AuthUser {
    if (!rawToken) {
      throw new UnauthorizedException('Missing token.');
    }

    const payload = this.verifyToken(rawToken);
    if (payload.type !== 'access') {
      throw new UnauthorizedException('Token is not a valid access token.');
    }
    const validAfter = this.tokensValidAfter.get(payload.sub);
    if (validAfter !== undefined && (payload.iat || 0) < validAfter) {
      // Rôle changé, compte désactivé ou mot de passe réinitialisé : le client doit rafraîchir sa session.
      throw new UnauthorizedException('Session expirée, reconnectez-vous.');
    }
    return {
      id: payload.sub,
      email: payload.email,
      fullName: payload.email,
      role: payload.role
    };
  }

  // ─── JWT privé ───────────────────────────────────────────────────────────────

  signToken(user: AuthUser): string {
    const expiresIn = (process.env.JWT_EXPIRES_IN || '1d') as SignOptions['expiresIn'];
    return jwt.sign(
      { sub: user.id, email: user.email, role: user.role, type: 'access' },
      this.jwtSecret,
      { expiresIn, algorithm: 'HS256' }
    );
  }

  async signRefreshToken(user: AuthUser): Promise<string> {
    const expiresIn = (process.env.JWT_REFRESH_EXPIRES_IN || '7d') as SignOptions['expiresIn'];
    const jti = randomUUID();
    const token = jwt.sign(
      { sub: user.id, email: user.email, role: user.role, type: 'refresh', jti },
      this.jwtSecret,
      { expiresIn, algorithm: 'HS256' }
    );
    const expiresAt = new Date(((jwt.decode(token) as JwtPayload).exp || 0) * 1000);
    if (this.database.dbReady && this.database.pool) {
      await this.database.pool.query(
        'INSERT INTO app_refresh_tokens (jti, user_id, expires_at) VALUES ($1, $2, $3)',
        [jti, user.id, expiresAt.toISOString()]
      );
    } else {
      this.inMemoryRefreshTokens.set(jti, user.id);
    }
    return token;
  }

  /** Révoque un refresh token (déconnexion). Ne lève pas d'erreur si le token est déjà invalide. */
  async logout(refreshToken: string): Promise<{ success: true }> {
    try {
      const payload = jwt.verify(refreshToken, this.jwtSecret, { algorithms: ['HS256'] }) as JwtPayload;
      if (payload.type === 'refresh' && payload.jti) await this.consumeRefreshToken(payload.jti, payload.sub);
    } catch {
      // token expiré ou falsifié : rien à révoquer
    }
    return { success: true };
  }

  verifyToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] }) as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid token.');
    }
  }

  async onApplicationBootstrap() {
    if (!this.database.dbReady || !this.database.pool) return;
    const result = await this.database.pool.query(
      'SELECT id, EXTRACT(EPOCH FROM tokens_valid_after)::bigint AS after FROM app_users WHERE tokens_valid_after IS NOT NULL'
    );
    for (const row of result.rows) this.tokensValidAfter.set(row.id, Number(row.after));
  }

  /**
   * Coupe toutes les sessions d'un utilisateur : refresh tokens révoqués, access tokens déjà émis refusés.
   * Le prochain refresh relit le rôle et le statut en base.
   */
  async invalidateUserSessions(userId: string): Promise<void> {
    // Précision JWT = la seconde : seuls les jetons émis dans la seconde même du changement passent encore.
    const after = Math.floor(Date.now() / 1000);
    this.tokensValidAfter.set(userId, after);
    if (this.database.dbReady && this.database.pool) {
      await this.database.pool.query('UPDATE app_users SET tokens_valid_after = to_timestamp($2) WHERE id = $1', [userId, after]);
      await this.database.pool.query(
        'UPDATE app_refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [userId]
      );
    } else {
      for (const [jti, owner] of this.inMemoryRefreshTokens) if (owner === userId) this.inMemoryRefreshTokens.delete(jti);
    }
  }

  private isConfiguredAdmin(email: string): boolean {
    return String(process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .includes(email);
  }

  private async issueTokens(user: AuthUser): Promise<AuthResponse> {
    return { accessToken: this.signToken(user), refreshToken: await this.signRefreshToken(user), user };
  }

  /** Marque le refresh token comme utilisé ; renvoie false s'il était inconnu, révoqué ou expiré. */
  private async consumeRefreshToken(jti: string, userId: string): Promise<boolean> {
    if (this.database.dbReady && this.database.pool) {
      const result = await this.database.pool.query(
        `UPDATE app_refresh_tokens SET revoked_at = now()
         WHERE jti = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
        [jti, userId]
      );
      return Boolean(result.rowCount);
    }
    const owner = this.inMemoryRefreshTokens.get(jti);
    this.inMemoryRefreshTokens.delete(jti);
    return owner === userId;
  }
}
