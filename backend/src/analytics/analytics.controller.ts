import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AnalyticsSummaryQueryDto, AnalyticsTrendsQueryDto } from './analytics.dto';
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
    @Query() query: AnalyticsSummaryQueryDto,
  ) {
    return this.analyticsService.getSummary(
      user.userId,
      user.timezone,
      query.period ?? 'weekly',
      query.date,
    );
  }

  @Get('trends')
  @ApiOperation({ summary: 'Get multi-day productivity trends for charts' })
  getTrends(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AnalyticsTrendsQueryDto,
  ) {
    return this.analyticsService.getTrends(
      user.userId,
      user.timezone,
      query.days ?? 14,
    );
  }

  @Get('life-balance')
  @ApiOperation({ summary: 'Get Life Balance Wheel and Eisenhower Matrix' })
  getLifeBalance(@CurrentUser() user: AuthenticatedUser) {
    return this.analyticsService.getLifeBalance(user.userId, user.timezone);
  }
}
