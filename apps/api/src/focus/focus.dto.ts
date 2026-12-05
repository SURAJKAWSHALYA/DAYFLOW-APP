import { FocusSessionType } from '@dayflow/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class StartFocusSessionDto {
  @ApiPropertyOptional({ enum: FocusSessionType, default: FocusSessionType.POMODORO_25 })
  @IsOptional()
  @IsEnum(FocusSessionType)
  sessionType?: FocusSessionType;

  @ApiPropertyOptional({ example: 25 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(240)
  plannedMinutes?: number;

  @IsOptional()
  @IsUUID()
  taskId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;
}

export class CompleteFocusSessionDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(480)
  durationMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  distractionCount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateManualTimeLogDto {
  @ApiProperty()
  @IsUUID()
  taskId!: string;

  @ApiProperty()
  @IsDateString()
  startedAt!: string;

  @ApiProperty()
  @IsDateString()
  endedAt!: string;
}
