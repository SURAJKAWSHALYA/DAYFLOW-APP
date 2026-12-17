import { HabitFrequency, HabitLogStatus } from '../shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateHabitDto {
  @ApiProperty({ example: 'Study daily' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: HabitFrequency, default: HabitFrequency.DAILY })
  @IsOptional()
  @IsEnum(HabitFrequency)
  frequency?: HabitFrequency;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  targetValue?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  unit?: string;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  reminderTime?: string;
}

export class UpdateHabitDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsEnum(HabitFrequency)
  frequency?: HabitFrequency;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  targetValue?: number;

  @IsOptional()
  @IsString()
  unit?: string | null;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  reminderTime?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListHabitsQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  })
  @IsBoolean()
  includeArchived?: boolean;
}

export class CheckInHabitDto {
  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  logDate?: string;

  @ApiPropertyOptional({ enum: HabitLogStatus, default: HabitLogStatus.COMPLETED })
  @IsOptional()
  @IsEnum(HabitLogStatus)
  status?: HabitLogStatus;

  @IsOptional()
  @IsNumber()
  @Min(0)
  value?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ApplyHabitIntelligenceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  dedupeKey!: string;

  @IsEnum(['HABIT_SUGGESTION', 'HABIT_ADJUSTMENT', 'INCONSISTENT_PROGRESS'] as const)
  kind!: 'HABIT_SUGGESTION' | 'HABIT_ADJUSTMENT' | 'INCONSISTENT_PROGRESS';

  @IsOptional()
  @IsString()
  habitId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(HabitFrequency)
  frequency?: HabitFrequency;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  targetValue?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  unit?: string;
}

export class RejectRecommendationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  dedupeKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}
