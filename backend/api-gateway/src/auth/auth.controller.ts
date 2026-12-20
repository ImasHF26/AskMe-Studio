import { Body, Controller, Get, Headers, HttpException, HttpStatus, Ip, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginRateLimiter, Public } from './auth.guard';
import { LoginDto, RefreshTokenDto, RegisterDto } from './dto/auth.dto';

@ApiTags('Authentification & Profil')
@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly loginLimiter: LoginRateLimiter
  ) {}

  @Public()
  @Post('/api/v1/auth/register')
  @ApiOperation({ summary: 'Créer un nouveau compte utilisateur' })
  @ApiResponse({ status: 201, description: 'Compte créé avec succès, tokens JWT d’accès et de rafraîchissement générés' })
  @ApiResponse({ status: 400, description: 'Données invalides ou mot de passe trop court' })
  @ApiResponse({ status: 409, description: 'Email déjà utilisé' })
  register(@Body() body: RegisterDto) {
    return this.authService.register(body.email, body.password, body.fullName);
  }

  @Public()
  @Post('/api/v1/auth/login')
  @ApiOperation({ summary: 'Connexion utilisateur et émission des jetons d’accès et rafraîchissement' })
  @ApiResponse({ status: 200, description: 'Authentification réussie' })
  @ApiResponse({ status: 401, description: 'Identifiants invalides' })
  @ApiResponse({ status: 429, description: 'Trop de tentatives, réessayer plus tard' })
  async login(@Body() body: LoginDto, @Ip() ip: string) {
    const key = `${ip}|${body.email.trim().toLowerCase()}`;
    const wait = this.loginLimiter.blockedFor(key);
    if (wait > 0) {
      throw new HttpException(`Trop de tentatives. Réessayez dans ${wait} s.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    try {
      const response = await this.authService.login(body.email, body.password);
      this.loginLimiter.reset(key);
      return response;
    } catch (error) {
      this.loginLimiter.recordFailure(key);
      throw error;
    }
  }

  @Public()
  @Post('/api/v1/auth/refresh')
  @ApiOperation({ summary: 'Renouvellement du jeton d’accès via Refresh Token (rotation : usage unique)' })
  @ApiResponse({ status: 200, description: 'Nouveaux jetons émis avec succès' })
  @ApiResponse({ status: 401, description: 'Refresh token invalide, manquant, expiré ou déjà utilisé' })
  refresh(@Body() body: RefreshTokenDto) {
    return this.authService.refresh(body.refreshToken);
  }

  @Public()
  @Post('/api/v1/auth/logout')
  @ApiOperation({ summary: 'Révoquer le refresh token (déconnexion)' })
  logout(@Body() body: RefreshTokenDto) {
    return this.authService.logout(body.refreshToken);
  }

  @Get('/api/v1/auth/me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Récupérer le profil de l’utilisateur authentifié' })
  @ApiResponse({ status: 200, description: 'Profil utilisateur courant' })
  @ApiResponse({ status: 401, description: 'Jeton JWT manquant, invalide ou expiré' })
  async me(@Headers('authorization') authorization?: string) {
    const [scheme, token] = String(authorization || '').split(' ');
    return this.authService.getCurrentUser(scheme?.toLowerCase() === 'bearer' ? token || '' : '');
  }
}
