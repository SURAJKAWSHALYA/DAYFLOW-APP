import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AttendanceStatus, PersonaMode } from '../shared';

export class UpdatePersonaModeDto {
  @ApiProperty({ enum: PersonaMode })
  @IsEnum(PersonaMode)
  activePersona!: PersonaMode;

  @ApiPropertyOptional({ enum: PersonaMode, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(PersonaMode, { each: true })
  enabledPersonas?: PersonaMode[];

  @ApiPropertyOptional({ example: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'PERSONAL', 'PROFESSIONAL'])
  workflowSpaceFilter?: 'ALL' | 'PERSONAL' | 'PROFESSIONAL';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  seedStarterCategories?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  personaSettings?: Record<string, unknown>;
}

export class CreateAttendanceDto {
  @ApiProperty({ example: 'Software Engineering (CS301)' })
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  courseTitle!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  subjectProjectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  scheduleId?: string;

  @ApiProperty({ example: '2026-12-17' })
  @IsDateString()
  sessionDate!: string;

  @ApiPropertyOptional({ enum: AttendanceStatus, default: AttendanceStatus.PRESENT })
  @IsOptional()
  @IsEnum(AttendanceStatus)
  status?: AttendanceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
