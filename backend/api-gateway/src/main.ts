import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/env.validator';

const envFilePath = resolve(__dirname, '../../../.env');
if (existsSync(envFilePath)) {
  process.loadEnvFile(envFilePath);
}

async function bootstrap() {
  // 1. Validation stricte des variables d'environnement critiques
  validateEnvironment();

  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks(); // ferme proprement les pools PostgreSQL à l'arrêt

  // 2. Validation globale des DTOs (Pipes NestJS)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false
    })
  );

  // 3. Documentation interactive OpenAPI / Swagger (/api/docs)
  const swaggerConfig = new DocumentBuilder()
    .setTitle('AskMe Studio API Gateway')
    .setDescription('Plateforme BI conversationnelle, RAG sémantique, Text-to-SQL et gouvernance de données')
    .setVersion('1.0.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Entrez votre token JWT généré par /api/v1/auth/login'
    })
    .build();

  if (process.env.NODE_ENV !== 'production') {
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('/api/docs', app, document);
  }

  // 4. En-têtes HTTP de sécurité de base
  app.use((_req: any, res: any, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 3. Politique CORS explicite
  const envCors = process.env.CORS_ORIGINS || process.env.FRONTEND_URL || '';
  const allowedOrigins = envCors
    ? envCors.split(',').map((s) => s.trim()).filter(Boolean)
    : [
        'http://localhost:5173',
        'http://localhost:15173',
        'http://127.0.0.2:5173',
        'http://127.0.0.2:15173'
      ];

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Les appels sans Origin (p. ex. curl ou appels serveur-à-serveur) ne
      // sont pas soumis au contrôle CORS du navigateur.
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by CORS policy.'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-session-id', 'x-requested-with']
  });

  const port = process.env.PORT || 8080;
  await app.listen(port, '0.0.0.0');
  console.log(`🚀 AskMe API Gateway is running on http://0.0.0.0:${port}`);
}

bootstrap();
