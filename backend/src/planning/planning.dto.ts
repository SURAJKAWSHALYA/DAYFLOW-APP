import { PlanningTier } from '../shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export enum UnfinishedTaskAction {
  CARRY_TO_TOMORROW = 'CARRY_TO_TOMORROW',
  RESCHEDULE_DATE = 'RESCHEDULE_DATE',
  MOVE_TO_BACKLOG = 'MOVE_TO_BACKLOG',
  CANCEL = 'CANCEL',
  SPLIT = 'SPLIT',
}

export class UnfinishedActionItemDto {
  @IsUUID()
  taskId!: string;

  @IsEnum(UnfinishedTaskAction)
  action!: UnfinishedTaskAction;

  @IsOptional()
  @IsDateString()
  newDueAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  subtaskTitles?: string[];
}

export class HandleUnfinishedDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UnfinishedActionItemDto)
  items!: UnfinishedActionItemDto[];
}

export class SuggestCandidateDto {
  @IsUUID()
  taskId!: string;

  @IsEnum(PlanningTier)
  planningTier!: PlanningTier;
}

export class SuggestScheduleDto {
  @ApiProperty({ example: '2026-12-06' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SuggestCandidateDto)
  candidates!: SuggestCandidateDto[];
}

export class ConfirmScheduleBlockDto {
  @IsUUID()
  taskId!: string;

  @IsDateString()
  startAt!: string;

  @IsDateString()
  endAt!: string;

  @IsOptional()
  @IsEnum(PlanningTier)
  planningTier?: PlanningTier;

  @IsOptional()
  @IsDateString()
  remindAt?: string;
}

export class ConfirmPlanDto {
  @ApiProperty({ example: '2026-12-05' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  reviewDate!: string;

  @ApiProperty({ example: '2026-12-06' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate!: string;

  @IsOptional()
  @IsString()
  reflection?: string;

  @IsOptional()
  @IsString()
  achievements?: string;

  @IsOptional()
  @IsString()
  challenges?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  energyLevel?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmScheduleBlockDto)
  blocks!: ConfirmScheduleBlockDto[];
}
