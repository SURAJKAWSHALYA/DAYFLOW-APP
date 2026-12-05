import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  ConfirmPlanDto,
  HandleUnfinishedDto,
  SuggestScheduleDto,
} from './planning.dto';
import { PlanningService } from './planning.service';

@ApiTags('Daily Planning')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('planning')
export class PlanningController {
  constructor(private readonly planningService: PlanningService) {}

  @Get('today')
  @ApiOperation({ summary: 'Stage 1 & 2: Get today review metrics, unfinished & overdue tasks' })
  getTodayOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.planningService.getTodayOverview(user.userId, user.timezone);
  }

  @Post('unfinished')
  @ApiOperation({ summary: 'Stage 2: Process unfinished tasks (carry forward, reschedule, split, backlog)' })
  handleUnfinished(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: HandleUnfinishedDto,
  ) {
    return this.planningService.handleUnfinished(user.userId, user.timezone, dto);
  }

  @Post('suggest')
  @ApiOperation({ summary: 'Stage 4: Generate realistic schedule suggestions for tomorrow' })
  suggestSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SuggestScheduleDto,
  ) {
    return this.planningService.suggestSchedule(user.userId, user.timezone, dto);
  }

  @Post('confirm')
  @ApiOperation({ summary: 'Stage 5: Confirm and save tomorrow schedule and daily review' })
  confirmPlan(@CurrentUser() user: AuthenticatedUser, @Body() dto: ConfirmPlanDto) {
    return this.planningService.confirmPlan(user.userId, user.timezone, dto);
  }

  @Get('reviews')
  @ApiOperation({ summary: 'List past daily reviews' })
  getReviews(@CurrentUser() user: AuthenticatedUser) {
    return this.planningService.getReviews(user.userId);
  }
}
