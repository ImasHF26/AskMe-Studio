import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';
import type { UserRole } from '../../auth/auth.service';

export const USER_ROLES: UserRole[] = ['Admin', 'Analyst', 'Viewer'];

export class CreateUserDto {
  @ApiProperty({ example: 'analyste@entreprise.ma' })
  @IsEmail({}, { message: 'Format d’email invalide' })
  email!: string;

  @ApiProperty({ example: 'Sara Analyste' })
  @IsString()
  @IsNotEmpty({ message: 'Le nom complet est requis' })
  fullName!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'Le mot de passe doit contenir au moins 8 caractères' })
  password!: string;

  @ApiProperty({ enum: USER_ROLES })
  @IsIn(USER_ROLES, { message: 'Rôle inconnu' })
  role!: UserRole;
}

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Sara Analyste' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  fullName?: string;

  @ApiPropertyOptional({ enum: USER_ROLES })
  @IsOptional()
  @IsIn(USER_ROLES, { message: 'Rôle inconnu' })
  role?: UserRole;

  @ApiPropertyOptional({ description: 'false = compte désactivé (connexion refusée, sessions coupées)' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ResetPasswordDto {
  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'Le mot de passe doit contenir au moins 8 caractères' })
  password!: string;
}
