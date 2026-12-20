import { ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';
import { LLM_PURPOSES, type LlmPurpose } from './llm-registry.service';

export class LlmProviderDto {
  @ApiPropertyOptional({ example: 'mistral', description: 'Identifiant (création uniquement)' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({ example: 'Mistral AI' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: ['openai', 'ollama'], description: 'openai = API compatible OpenAI ; ollama = API native Ollama (local ou cloud)' })
  @IsOptional()
  @IsIn(['openai', 'ollama'])
  kind?: 'openai' | 'ollama';

  @ApiPropertyOptional({ example: 'https://api.mistral.ai/v1' })
  @IsOptional()
  @IsString()
  baseUrl?: string;

  @ApiPropertyOptional({ description: 'Absent = inchangée ; chaîne vide = supprimée. Jamais renvoyée par l’API.' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  apiKey?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ description: 'Plus petit = essayé en premier' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  priority?: number;

  @ApiPropertyOptional({ example: 15000 })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(300000)
  timeoutMs?: number;
}

export class LlmModelDto {
  @ApiPropertyOptional({ example: 'groq' })
  @IsOptional()
  @IsString()
  providerId?: string;

  @ApiPropertyOptional({ example: 'llama-3.3-70b-versatile' })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiPropertyOptional({ example: 'Llama 3.3 70B' })
  @IsOptional()
  @IsString()
  label?: string;

  @ApiPropertyOptional({ enum: LLM_PURPOSES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(LLM_PURPOSES, { each: true })
  purposes?: LlmPurpose[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ description: '$ par million de tokens en entrée' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber()
  @Min(0)
  inputPricePerMillion?: number | null;

  @ApiPropertyOptional({ description: '$ par million de tokens en sortie' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber()
  @Min(0)
  outputPricePerMillion?: number | null;
}

export class SetDefaultModelDto {
  @ApiPropertyOptional({ enum: LLM_PURPOSES })
  @IsIn(LLM_PURPOSES)
  purpose!: LlmPurpose;
}
