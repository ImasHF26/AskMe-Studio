import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.guard';
import type { AuthUser } from '../auth/auth.service';
import { CreateUserDto, ResetPasswordDto, UpdateUserDto } from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Utilisateurs & rôles (Admin)')
@ApiBearerAuth()
@Roles('Admin')
@Controller('/api/v1/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Lister les comptes' })
  list() {
    return this.usersService.list();
  }

  @Post()
  @ApiOperation({ summary: 'Créer un compte avec son rôle' })
  create(@Body() body: CreateUserDto) {
    return this.usersService.create(body);
  }

  @Patch('/:id')
  @ApiOperation({ summary: 'Modifier le nom, le rôle ou le statut actif (coupe les sessions si rôle/statut changent)' })
  update(@Req() req: { user: AuthUser }, @Param('id') id: string, @Body() body: UpdateUserDto) {
    return this.usersService.update(req.user, id, body);
  }

  @Post('/:id/reset-password')
  @ApiOperation({ summary: 'Définir un nouveau mot de passe (coupe les sessions)' })
  resetPassword(@Param('id') id: string, @Body() body: ResetPasswordDto) {
    return this.usersService.resetPassword(id, body.password);
  }

  @Delete('/:id')
  @ApiOperation({ summary: 'Supprimer un compte et ses données' })
  remove(@Req() req: { user: AuthUser }, @Param('id') id: string) {
    return this.usersService.remove(req.user, id);
  }
}
