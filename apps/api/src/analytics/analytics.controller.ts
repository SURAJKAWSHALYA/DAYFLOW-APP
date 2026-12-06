import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AnalyticsService } from './analytics.service';

@ApiTags('Analytics & Life Balance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get daily, weekly, or monthly productivity analytics' })
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period: 'daily' | 'weekly' | 'monthly' = 'weekly',
    @Query('date') date?: string,
  ) {
    return this.analyticsService.getSummary(user.userId, user.timezone, period, date);
  }

  @Get('trends')
  @ApiOperation({ summary: 'Get multi-day productivity trends for charts' })
  getTrends(
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
  ) {
    const parsedDays = Math.min(90, Math.max(3, Number(days) || 14));
    return this.analyticsService.getTrends(user.userId, user.timezone, parsedDays);
  }

  @Get('life-balance')
  @ApiOperation({ summary: 'Get Life Balance Wheel and Eisenhower Matrix' })
  getLifeBalance(@CurrentUser() user: AuthenticatedUser) {
    return this.analyticsService.getLifeBalance(user.userId, user.timezone);
  }
}
