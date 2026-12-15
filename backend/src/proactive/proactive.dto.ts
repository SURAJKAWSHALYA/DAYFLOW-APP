import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class ProactiveFeedbackDto {
  @ApiProperty({ enum: ['HELPFUL', 'NOT_HELPFUL', 'DISMISSED'] })
  @IsEnum(['HELPFUL', 'NOT_HELPFUL', 'DISMISSED'])
  feedback!: 'HELPFUL' | 'NOT_HELPFUL' | 'DISMISSED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateProactivePrefsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  notifyHighPriorityOnly?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoBookFocusSlots?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mutedTypes?: string[];
}
