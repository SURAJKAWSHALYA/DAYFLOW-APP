import { ApiPropertyOptional } from '@nestjs/swagger';
import { PersonaMode, ThemePreference } from '../shared';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsIanaTimeZone } from '../common/validators/is-iana-timezone.validator';

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName?: string;

  @ApiPropertyOptional({ example: 'Asia/Colombo' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @IsIanaTimeZone()
  timezone?: string;

  @ApiPropertyOptional({ enum: ThemePreference })
  @IsOptional()
  @IsEnum(ThemePreference)
  theme?: ThemePreference;

  @ApiPropertyOptional({ example: 'MONDAY' })
  @IsOptional()
  @IsIn(['MONDAY', 'SUNDAY'])
  weekStartsOn?: string;

  @ApiPropertyOptional({ example: 'YYYY-MM-DD' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  dateFormat?: string;

  @ApiPropertyOptional({ example: '24H' })
  @IsOptional()
  @IsIn(['12H', '24H'])
  timeFormat?: string;

  @ApiPropertyOptional({ minimum: 15, maximum: 720 })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(720)
  dailyFocusTarget?: number;

  @ApiPropertyOptional({ example: '08:00' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  workDayStart?: string;

  @ApiPropertyOptional({ example: '22:00' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  workDayEnd?: string;

  @ApiPropertyOptional({ enum: PersonaMode })
  @IsOptional()
  @IsEnum(PersonaMode)
  activePersona?: PersonaMode;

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
  @IsObject()
  personaSettings?: Record<string, unknown>;
}

export class UpdateNotificationPreferencesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  dailyPlanningEnabled?: boolean;

  @ApiPropertyOptional({ example: '21:00' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  planningTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  morningSummaryEnabled?: boolean;

  @ApiPropertyOptional({ example: '07:30' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  morningSummaryTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  habitRemindersEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  overdueAlertsEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  weeklyReviewEnabled?: boolean;

  @ApiPropertyOptional({ example: '22:30' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  quietHoursStart?: string | null;

  @ApiPropertyOptional({ example: '06:30' })
  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  quietHoursEnd?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  soundEnabled?: boolean;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}
