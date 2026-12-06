import { ApiPropertyOptional } from '@nestjs/swagger';
import { ThemePreference } from '@dayflow/shared';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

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
  timezone?: string;

  @ApiPropertyOptional({ enum: ThemePreference })
  @IsOptional()
  @IsEnum(ThemePreference)
  theme?: ThemePreference;

  @ApiPropertyOptional({ example: 'MONDAY' })
  @IsOptional()
  @IsString()
  weekStartsOn?: string;

  @ApiPropertyOptional({ example: 'YYYY-MM-DD' })
  @IsOptional()
  @IsString()
  dateFormat?: string;

  @ApiPropertyOptional({ example: '24H' })
  @IsOptional()
  @IsString()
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
