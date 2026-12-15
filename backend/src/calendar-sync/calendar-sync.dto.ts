import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class CalendarSyncRangeQueryDto {
  @ApiProperty()
  @IsDateString()
  start!: string;

  @ApiProperty()
  @IsDateString()
  end!: string;
}

export class CreateExternalEventDto {
  @ApiProperty({ enum: ['GOOGLE_CALENDAR', 'MICROSOFT_CALENDAR'] })
  @IsEnum(['GOOGLE_CALENDAR', 'MICROSOFT_CALENDAR'])
  provider!: 'GOOGLE_CALENDAR' | 'MICROSOFT_CALENDAR';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalCalendarId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string;

  @ApiProperty()
  @IsDateString()
  startAt!: string;

  @ApiProperty()
  @IsDateString()
  endAt!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  autoExecuteIfPermitted?: boolean;
}

export class UpdateExternalEventDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endAt?: string;
}

export class ToggleCalendarSyncDto {
  @ApiProperty()
  @IsBoolean()
  syncEnabled!: boolean;
}

export class ResolveCalendarConflictDto {
  @ApiProperty({ enum: ['KEEP_EXTERNAL', 'KEEP_DAYFLOW', 'ALLOW_BOTH'] })
  @IsEnum(['KEEP_EXTERNAL', 'KEEP_DAYFLOW', 'ALLOW_BOTH'])
  resolution!: 'KEEP_EXTERNAL' | 'KEEP_DAYFLOW' | 'ALLOW_BOTH';
}
