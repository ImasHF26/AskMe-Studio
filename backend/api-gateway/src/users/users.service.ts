import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AuthService, type AuthUser, type UserRole } from '../auth/auth.service';
import { DatabaseService } from '../common/database/database.service';
import { newId } from '../common/utils/id.utils';
import type { CreateUserDto, UpdateUserDto } from './dto/users.dto';

export interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

const USER_COLUMNS = 'id, email, full_name, role, is_active, created_at';

/** Gestion des comptes par un Admin. Toute modification sensible coupe les sessions du compte visé. */
@Injectable()
export class UsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authService: AuthService
  ) {}

  async list(): Promise<ManagedUser[]> {
    const result = await this.pool.query(`SELECT ${USER_COLUMNS} FROM app_users ORDER BY created_at ASC`);
    return result.rows.map(toManagedUser);
  }

  async create(payload: CreateUserDto): Promise<ManagedUser> {
    const email = payload.email.trim().toLowerCase();
    const existing = await this.pool.query('SELECT 1 FROM app_users WHERE email = $1', [email]);
    if (existing.rowCount) throw new ConflictException('Un compte existe déjà avec cet email.');

    const result = await this.pool.query(
      `INSERT INTO app_users (id, email, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLUMNS}`,
      [newId('usr'), email, payload.fullName.trim(), await bcrypt.hash(payload.password, 12), payload.role]
    );
    return toManagedUser(result.rows[0]);
  }

  async update(actor: AuthUser, userId: string, payload: UpdateUserDto): Promise<ManagedUser> {
    const current = await this.get(userId);
    const losesAdmin =
      current.role === 'Admin' &&
      current.isActive &&
      ((payload.role !== undefined && payload.role !== 'Admin') || payload.isActive === false);

    if (losesAdmin && userId === actor.id) {
      throw new BadRequestException('Vous ne pouvez pas retirer vos propres droits Admin ni désactiver votre compte.');
    }
    if (losesAdmin) await this.assertAnotherActiveAdmin(userId);

    const result = await this.pool.query(
      `UPDATE app_users
       SET full_name = COALESCE($2, full_name), role = COALESCE($3, role), is_active = COALESCE($4, is_active)
       WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [userId, payload.fullName?.trim() ?? null, payload.role ?? null, payload.isActive ?? null]
    );
    const updated = toManagedUser(result.rows[0]);
    if (updated.role !== current.role || updated.isActive !== current.isActive) {
      await this.authService.invalidateUserSessions(userId);
    }
    return updated;
  }

  async resetPassword(userId: string, password: string): Promise<{ success: true }> {
    await this.get(userId);
    await this.pool.query('UPDATE app_users SET password_hash = $2 WHERE id = $1', [userId, await bcrypt.hash(password, 12)]);
    await this.authService.invalidateUserSessions(userId);
    return { success: true };
  }

  async remove(actor: AuthUser, userId: string): Promise<{ success: true }> {
    if (userId === actor.id) throw new BadRequestException('Vous ne pouvez pas supprimer votre propre compte.');
    const current = await this.get(userId);
    if (current.role === 'Admin' && current.isActive) await this.assertAnotherActiveAdmin(userId);

    await this.authService.invalidateUserSessions(userId);
    // Les données liées (sources, sessions, jetons…) suivent par ON DELETE CASCADE.
    await this.pool.query('DELETE FROM app_users WHERE id = $1', [userId]);
    return { success: true };
  }

  private async get(userId: string): Promise<ManagedUser> {
    const result = await this.pool.query(`SELECT ${USER_COLUMNS} FROM app_users WHERE id = $1`, [userId]);
    if (!result.rowCount) throw new NotFoundException('Utilisateur introuvable.');
    return toManagedUser(result.rows[0]);
  }

  /** Il doit toujours rester au moins un Admin actif, sinon plus personne ne peut administrer. */
  // shortcut: contrôle hors transaction, deux Admin modifiés au même instant pourraient passer ; verrouiller (SELECT … FOR UPDATE) si plusieurs admins gèrent les comptes en parallèle.
  private async assertAnotherActiveAdmin(excludedUserId: string) {
    const result = await this.pool.query(
      "SELECT COUNT(*)::int AS n FROM app_users WHERE role = 'Admin' AND is_active = true AND id <> $1",
      [excludedUserId]
    );
    if (!result.rows[0].n) throw new BadRequestException('Impossible : ce compte est le dernier Admin actif.');
  }

  private get pool() {
    if (!this.database.dbReady || !this.database.pool) {
      throw new BadRequestException('Base de données indisponible.');
    }
    return this.database.pool;
  }
}

function toManagedUser(row: Record<string, unknown>): ManagedUser {
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    role: row.role as UserRole,
    isActive: row.is_active !== false,
    createdAt: new Date(String(row.created_at)).toISOString()
  };
}
