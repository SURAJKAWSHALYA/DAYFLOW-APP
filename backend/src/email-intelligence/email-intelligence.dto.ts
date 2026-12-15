import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class ListEmailsQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'important', 'pending', 'clarification', 'duplicates'] })
  @IsOptional()
  @IsEnum(['all', 'important', 'pending', 'clarification', 'duplicates'])
  view?: 'all' | 'important' | 'pending' | 'clarification' | 'duplicates';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ApproveEmailCommitmentDto {
  @ApiPropertyOptional({ example: '2026-12-18' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'localDate must be YYYY-MM-DD' })
  localDate?: string;

  @ApiPropertyOptional({ example: '14:00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'startTime must be HH:mm' })
  startTime?: string;

  @ApiPropertyOptional({ example: '15:00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'endTime must be HH:mm' })
  endTime?: string;

  @ApiPropertyOptional({ minimum: 15, maximum: 480 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  @ApiPropertyOptional({ enum: ['CALENDAR_EVENT', 'TASK_ONLY'] })
  @IsOptional()
  @IsEnum(['CALENDAR_EVENT', 'TASK_ONLY'])
  mode?: 'CALENDAR_EVENT' | 'TASK_ONLY';
}

export class TrustedRuleDto {
  @IsString()
  @MaxLength(40)
  category!: string;

  @IsBoolean()
  enabled!: boolean;

  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(1)
  minConfidence!: number;
}

export class UpdateEmailAutomationPrefsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoCategorize?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoSummarize?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoDraftTasks?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoCreateTrustedEvents?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  askOnAmbiguous?: boolean;

  @ApiPropertyOptional({ type: [TrustedRuleDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TrustedRuleDto)
  trustedAutoScheduleRules?: TrustedRuleDto[];
}
