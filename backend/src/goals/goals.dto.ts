import { GoalStatus, GoalType, MilestoneStatus, TaskPriority, WorkflowSpace } from '../shared';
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
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateGoalDto {
  @ApiProperty({ example: 'Complete BSc Final Year Project' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: GoalType, default: GoalType.SHORT_TERM })
  @IsOptional()
  @IsEnum(GoalType)
  goalType?: GoalType;

  @ApiPropertyOptional({ enum: WorkflowSpace, default: WorkflowSpace.PERSONAL })
  @IsOptional()
  @IsEnum(WorkflowSpace)
  workflowSpace?: WorkflowSpace;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  targetDate?: string;
}

export class UpdateGoalDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsEnum(GoalType)
  goalType?: GoalType;

  @IsOptional()
  @IsEnum(GoalStatus)
  status?: GoalStatus;

  @IsOptional()
  @IsEnum(WorkflowSpace)
  workflowSpace?: WorkflowSpace;

  @IsOptional()
  @IsDateString()
  targetDate?: string | null;
}

export class CreateMilestoneDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsDateString()
  targetDate?: string;
}

export class UpdateMilestoneDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsEnum(MilestoneStatus)
  status?: MilestoneStatus;

  @IsOptional()
  @IsDateString()
  targetDate?: string | null;
}

export class EditableMilestoneDraftDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsDateString()
  targetDate?: string;
}

export class EditableGoalTaskDraftDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(480)
  estimatedMinutes?: number;

  @IsOptional()
  @IsDateString()
  dueAt?: string;
}

export class ApplyGoalIntelligenceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  dedupeKey!: string;

  @IsEnum(['GOAL_MILESTONES', 'GOAL_TASKS', 'GOAL_ADJUSTMENT'] as const)
  kind!: 'GOAL_MILESTONES' | 'GOAL_TASKS' | 'GOAL_ADJUSTMENT';

  @IsUUID()
  goalId!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EditableMilestoneDraftDto)
  milestones?: EditableMilestoneDraftDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EditableGoalTaskDraftDto)
  tasks?: EditableGoalTaskDraftDto[];

  @IsOptional()
  @IsDateString()
  targetDate?: string;
}

export class RejectGoalRecommendationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  dedupeKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}
