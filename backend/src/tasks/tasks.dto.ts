import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PlanningTier,
  RecurrenceFrequency,
  TaskPriority,
  TaskStatus,
  WorkflowSpace,
} from '../shared';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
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

export class RecurringRuleInputDto {
  @IsEnum(RecurrenceFrequency)
  frequency!: RecurrenceFrequency;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  interval?: number;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

export class CreateTaskDto {
  @ApiProperty({ example: 'Finish Algorithms Assignment' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ enum: TaskPriority, default: TaskPriority.MEDIUM })
  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @ApiPropertyOptional({ enum: TaskStatus, default: TaskStatus.PENDING })
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @ApiPropertyOptional({ enum: PlanningTier })
  @IsOptional()
  @IsEnum(PlanningTier)
  planningTier?: PlanningTier;

  @ApiPropertyOptional({ enum: WorkflowSpace, default: WorkflowSpace.PERSONAL })
  @IsOptional()
  @IsEnum(WorkflowSpace)
  workflowSpace?: WorkflowSpace;

  @ApiPropertyOptional({ example: 'ASSIGNMENT' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  personaTag?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  goalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentTaskId?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 1440 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  estimatedMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  remindAt?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  dependsOnTaskIds?: string[];

  @ApiPropertyOptional({ type: RecurringRuleInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurringRuleInputDto)
  recurringRule?: RecurringRuleInputDto;
}

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsEnum(PlanningTier)
  planningTier?: PlanningTier | null;

  @IsOptional()
  @IsEnum(WorkflowSpace)
  workflowSpace?: WorkflowSpace;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  personaTag?: string | null;

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @IsOptional()
  @IsUUID()
  goalId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  estimatedMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  actualMinutes?: number | null;

  @IsOptional()
  @IsDateString()
  dueAt?: string | null;
}

export class CompleteTaskDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  actualMinutes?: number;
}

export class PostponeTaskDto {
  @IsOptional()
  @IsDateString()
  newDueAt?: string;

  @IsOptional()
  @IsBoolean()
  markDeferred?: boolean;
}

function parseBooleanQuery(value: unknown): unknown {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
}

export class ListTasksQueryDto {
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  goalId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => parseBooleanQuery(value))
  @IsBoolean()
  overdueOnly?: boolean;

  @IsOptional()
  @Transform(({ value }) => parseBooleanQuery(value))
  @IsBoolean()
  includeSubtasks?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  @IsOptional()
  @IsEnum(PlanningTier)
  planningTier?: PlanningTier;

  @IsOptional()
  @IsEnum(WorkflowSpace)
  workflowSpace?: WorkflowSpace;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  personaTag?: string;

  @IsOptional()
  @IsIn(['dueAt', 'priority', 'createdAt', 'title'])
  sortBy?: 'dueAt' | 'priority' | 'createdAt' | 'title';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}
