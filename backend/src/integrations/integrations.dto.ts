import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AuthorizeIntegrationDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  scopes?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  redirectUri?: string;
}

export class CompleteOAuthCallbackDto {
  @ApiProperty()
  @IsString()
  @MaxLength(1000)
  code!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(256)
  state!: string;
}

export class UpdateIntegrationSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  syncEnabled?: boolean;

  @ApiPropertyOptional({ minimum: 5, maximum: 1440 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(1440)
  syncIntervalMinutes?: number;

  @ApiPropertyOptional({ enum: ['READ_ONLY', 'TWO_WAY'] })
  @IsOptional()
  @IsEnum(['READ_ONLY', 'TWO_WAY'])
  syncDirection?: 'READ_ONLY' | 'TWO_WAY';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoCreateTasksFromEmails?: boolean;

  @ApiPropertyOptional({ enum: ['PREFER_EXTERNAL', 'PREFER_DAYFLOW', 'ASK'] })
  @IsOptional()
  @IsEnum(['PREFER_EXTERNAL', 'PREFER_DAYFLOW', 'ASK'])
  conflictPolicy?: 'PREFER_EXTERNAL' | 'PREFER_DAYFLOW' | 'ASK';
}

export class UpdateIntegrationPermissionsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  scopes!: string[];
}
